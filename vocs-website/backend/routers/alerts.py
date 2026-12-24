"""
routers/alerts.py
-----------------
Alert Lifecycle (5-stage workflow), Manual Alerts & Kiosk PIN-verified Emergency Alarms:
- GET /api/alerts, GET /api/alerts/summary, GET /api/alerts/resolve-all/count
- PATCH /api/alerts/{alert_id}/acknowledge
- PATCH /api/alerts/{alert_id}/in-progress
- PATCH /api/alerts/{alert_id}/resolve
- PATCH /api/alerts/{alert_id}/verify
- POST /api/alerts/manual
- POST /api/alerts (Kiosk Emergency with PIN verification + rate limit)
"""
from collections import defaultdict
from datetime import datetime, timedelta, timezone
import hmac
import os
import re
import sys
import time
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel

from core.config import IS_PRODUCTION
from core.db_errors import database_unavailable
from line_adapter import send_escalation_alert


_OPEN_ALERT_STATUSES = ("Active", "Acknowledged", "In progress")
_OFFLINE_SEC_RE = re.compile(r"Offline\s+นาน\s+(\d+)\s*s\b", re.IGNORECASE)


def _infer_alert_rule(message: Optional[str], source_screen: Optional[str] = None) -> str:
    """Infer a stable rule identifier from alert message/source."""
    msg = (message or "").strip()
    upper = msg.upper()
    if "OFFLINE" in upper or "ขาดการเชื่อมต่อ" in msg:
        return "DEVICE_OFFLINE"
    for sensor_key in ("TVOC", "PM25", "PM2.5", "ECO2", "MQ3", "MQ135", "MQ2", "MQ8", "MICS"):
        if sensor_key in upper:
            return f"THRESHOLD_{sensor_key.replace('.', '')}"
    if upper.startswith("AI") or "AI ตรวจพบ" in msg:
        return "AI_DETECTION"
    if source_screen and source_screen.lower() == "kiosk":
        return "KIOSK_EMERGENCY"
    if source_screen and source_screen.lower() == "manual":
        return "MANUAL_ALERT"
    return "SYSTEM_ALERT"


def format_offline_duration(seconds: int) -> str:
    """Format offline duration cleanly in Thai without ever freezing or showing 0 นาที."""
    sec = max(0, int(seconds))
    if sec < 60:
        return f"{sec}s"
    if sec < 3600:
        mins, rem = divmod(sec, 60)
        return f"{mins} นาที {rem} วินาที" if rem else f"{mins} นาที"
    if sec < 86400:
        hrs, rem = divmod(sec, 3600)
        mins = rem // 60
        return f"{hrs} ชม. {mins} นาที" if mins else f"{hrs} ชม."
    days, rem = divmod(sec, 86400)
    hrs = rem // 3600
    return f"{days} วัน {hrs} ชม." if hrs else f"{days} วัน"


def build_offline_alert_message(box_id: str, seconds_offline: int) -> str:
    return f"⚠️ กล่องตรวจจับ {box_id} ขาดการเชื่อมต่อ (Offline นาน {format_offline_duration(seconds_offline)})"


def is_offline_alert_message(message: Optional[str]) -> bool:
    if not message:
        return False
    return "ขาดการเชื่อมต่อ (Offline" in message


def _to_utc_datetime(val) -> Optional[datetime]:
    if val is None:
        return None
    if isinstance(val, datetime):
        return val.replace(tzinfo=timezone.utc) if val.tzinfo is None else val.astimezone(timezone.utc)
    if isinstance(val, str):
        try:
            dt = datetime.fromisoformat(val.replace("Z", "+00:00"))
            return dt.replace(tzinfo=timezone.utc) if dt.tzinfo is None else dt.astimezone(timezone.utc)
        except ValueError:
            return None
    return None


def apply_live_offline_duration(
    alert_dict: dict,
    *,
    device_last_seen=None,
    now_utc: Optional[datetime] = None,
) -> dict:
    """Dynamically compute up-to-the-second offline duration for unresolved offline alerts."""
    raw_last_seen = alert_dict.pop("device_last_seen", None)
    if device_last_seen is None:
        device_last_seen = raw_last_seen

    msg = alert_dict.get("message") or ""
    status = alert_dict.get("status")
    if status not in _OPEN_ALERT_STATUSES or not is_offline_alert_message(msg):
        return alert_dict

    now = now_utc or datetime.now(timezone.utc)
    ref_dt = _to_utc_datetime(device_last_seen)
    if ref_dt is None:
        created_dt = _to_utc_datetime(alert_dict.get("created_at"))
        if created_dt is not None:
            m = _OFFLINE_SEC_RE.search(msg)
            initial_sec = int(m.group(1)) if m else 0
            ref_dt = created_dt - timedelta(seconds=initial_sec)

    if ref_dt is not None:
        sec_off = max(0, int((now - ref_dt).total_seconds()))
        box_id = alert_dict.get("box_id") or "BOX-001"
        alert_dict["offline_since"] = ref_dt.isoformat()
        alert_dict["offline_seconds"] = sec_off
        alert_dict["message"] = build_offline_alert_message(box_id, sec_off)

    return alert_dict


_STATUS_ORDER = {
    "Active": 1,
    "Acknowledged": 2,
    "In progress": 3,
    "Resolved": 4,
    "Verified": 5,
}

_VALID_TRANSITIONS = {
    "Acknowledged": {"Active"},
    "In progress": {"Active", "Acknowledged"},
    "Resolved": {"Active", "Acknowledged", "In progress"},
    "Verified": {"Resolved"},
}


def _get_main_attr(name: str, default=None):
    for mod_name in ("main", "__main__"):
        mod = sys.modules.get(mod_name)
        if mod is not None and hasattr(mod, name):
            return getattr(mod, name)
    return default


def _validate_transition(current_status: str, target_status: str) -> None:
    allowed = _VALID_TRANSITIONS.get(target_status, set())
    if current_status not in allowed:
        raise HTTPException(
            status_code=409,
            detail=f"Invalid alert state transition: cannot move from '{current_status}' to '{target_status}'.",
        )


class AlertActionBody(BaseModel):
    note: Optional[str] = ""
    evidence: Optional[str] = ""
    source_screen: Optional[str] = "Web Dashboard"


class ManualAlertRequest(BaseModel):
    box_id: str = "BOX-001"
    level: str = "High"  # Warning, High, Critical
    message: str
    source_screen: Optional[str] = "Kiosk"


class KioskEmergencyAlertBody(BaseModel):
    box_id: str = "BOX-001"
    level: str = "Critical"
    message: str
    source_screen: Optional[str] = "Kiosk"
    pin: Optional[str] = None


def create_alerts_router(
    *,
    get_pool,
    require_roles,
    require_box_access,
    record_audit_event,
    in_memory_alerts: list,
    kiosk_emergency_pin: str,
    kiosk_pin_failures: dict,
    kiosk_pin_max_attempts: int,
    kiosk_pin_window_sec: float,
    get_current_user_optional=None,
    system_config_state: Optional[dict] = None,
) -> APIRouter:
    router = APIRouter(tags=["Alerts"])

    def _get_sla_minutes(level: str) -> int:
        cfg = system_config_state if system_config_state is not None else (_get_main_attr("_SYSTEM_CONFIG_STATE") or {})
        sla_cfg = cfg.get("sla") if isinstance(cfg, dict) else {}
        if not isinstance(sla_cfg, dict):
            sla_cfg = {}
        try:
            warn_min = max(1, int(sla_cfg.get("warningMinutes", 10)))
        except (TypeError, ValueError):
            warn_min = 10
        try:
            crit_min = max(1, int(sla_cfg.get("criticalMinutes", 5)))
        except (TypeError, ValueError):
            crit_min = 5
        return warn_min if level == "Warning" else crit_min

    async def _get_sla_minutes_from_db(pool, level: str) -> int:
        if pool:
            try:
                row = await pool.fetchrow("SELECT state FROM maintenance_state WHERE key = 'system_config'")
                if row and isinstance(row, dict) and row.get("state"):
                    import json as _json
                    raw = row["state"]
                    cfg_dict = _json.loads(raw) if isinstance(raw, str) else dict(raw)
                    target_cfg = system_config_state if system_config_state is not None else _get_main_attr("_SYSTEM_CONFIG_STATE")
                    if isinstance(target_cfg, dict):
                        target_cfg.update(cfg_dict)
                elif row and not hasattr(row, "_mock_return_value"):
                    import json as _json
                    raw = dict(row).get("state")
                    if raw:
                        cfg_dict = _json.loads(raw) if isinstance(raw, str) else dict(raw)
                        target_cfg = system_config_state if system_config_state is not None else _get_main_attr("_SYSTEM_CONFIG_STATE")
                        if isinstance(target_cfg, dict):
                            target_cfg.update(cfg_dict)
            except Exception:
                pass
        return _get_sla_minutes(level)

    def _ensure_actor_fields(d: dict) -> None:
        for field in ("acknowledged_by", "in_progress_by", "resolved_by", "verified_by"):
            d.setdefault(field, None)

    @router.get("/api/alerts")
    async def get_alerts(
        box_id: Optional[str] = None,
        status: Optional[str] = None,
        level: Optional[str] = None,
        search: Optional[str] = None,
        date: Optional[str] = None,
        page: int = 1,
        limit: int = 50,
        include_summary: bool = False,
    ):
        """ดึงรายการ Alerts พร้อมข้อมูล SLA Countdown, Rule, 5-stage actors และ pagination"""
        safe_page = max(1, page)
        safe_limit = max(1, min(limit, 500))
        offset = (safe_page - 1) * safe_limit

        pool = await get_pool()
        if pool:
            try:
                where_clauses = []
                vals = []
                if box_id:
                    vals.append(box_id)
                    where_clauses.append(f"a.box_id = ${len(vals)}")
                if status and status.lower() != "all":
                    vals.append(status)
                    where_clauses.append(f"a.status = ${len(vals)}")
                if level and level.lower() != "all":
                    vals.append(level)
                    where_clauses.append(f"a.level = ${len(vals)}")
                if search and search.strip():
                    vals.append(f"%{search.strip()}%")
                    p_idx = len(vals)
                    where_clauses.append(
                        f"(a.message ILIKE ${p_idx} OR a.box_id ILIKE ${p_idx} "
                        f"OR COALESCE(a.acknowledged_by, '') ILIKE ${p_idx} "
                        f"OR COALESCE(a.in_progress_by, '') ILIKE ${p_idx} "
                        f"OR COALESCE(a.resolved_by, '') ILIKE ${p_idx} "
                        f"OR COALESCE(a.verified_by, '') ILIKE ${p_idx})"
                    )
                if date and date.strip():
                    vals.append(date.strip())
                    where_clauses.append(f"(a.created_at AT TIME ZONE 'Asia/Bangkok')::date = ${len(vals)}::date")

                where_str = f"WHERE {' AND '.join(where_clauses)}" if where_clauses else ""

                total_count = None
                if include_summary:
                    total_count = int(
                        await pool.fetchval(f"SELECT COUNT(*) FROM alerts a {where_str}", *vals) or 0
                    )

                vals.append(safe_limit)
                limit_idx = len(vals)
                vals.append(offset)
                offset_idx = len(vals)

                query = f"""
                    SELECT a.id, a.box_id, a.level, a.message, a.status,
                           to_char(a.created_at AT TIME ZONE 'Asia/Bangkok', 'HH24:MI:SS') AS time,
                           a.created_at, a.sla_deadline,
                           COALESCE(EXTRACT(EPOCH FROM (a.sla_deadline - NOW()))::int, 0) AS remaining_sla_seconds,
                           a.is_sla_breached, a.escalated, a.source_screen,
                           a.acknowledged_at, a.acknowledged_by, a.acknowledged_role,
                           a.in_progress_at, a.in_progress_by,
                           a.resolved_at, a.resolved_by, a.resolution_note, a.evidence_url,
                           a.verified_at, a.verified_by, a.verification_note,
                           d.last_seen AS device_last_seen
                    FROM alerts a
                    LEFT JOIN devices d ON d.box_id = a.box_id
                    {where_str}
                    ORDER BY
                        CASE
                            WHEN a.status = 'Active' THEN 1
                            WHEN a.status = 'Acknowledged' THEN 2
                            WHEN a.status = 'In progress' THEN 3
                            WHEN a.status = 'Resolved' THEN 4
                            ELSE 5
                        END,
                        a.created_at DESC
                    LIMIT ${limit_idx} OFFSET ${offset_idx}
                """
                rows = await pool.fetch(query, *vals)
                now_utc = datetime.now(timezone.utc)
                warn_min = await _get_sla_minutes_from_db(pool, "Warning")
                crit_min = await _get_sla_minutes_from_db(pool, "Critical")

                items = []
                for r in rows:
                    d = dict(r)
                    apply_live_offline_duration(d, now_utc=now_utc)
                    _ensure_actor_fields(d)
                    d["rule"] = _infer_alert_rule(d.get("message"), d.get("source_screen"))
                    created_dt = _to_utc_datetime(d.get("created_at"))
                    dl_dt = _to_utc_datetime(d.get("sla_deadline"))
                    if dl_dt is None and created_dt is not None:
                        sla_min = warn_min if d.get("level") == "Warning" else crit_min
                        dl_dt = created_dt + timedelta(minutes=sla_min)
                        d["sla_deadline"] = dl_dt.isoformat()
                    if dl_dt is not None:
                        rem = int((dl_dt - now_utc).total_seconds())
                        d["remaining_sla_seconds"] = rem
                        if rem <= 0 and d.get("status") in _OPEN_ALERT_STATUSES:
                            d["is_sla_breached"] = True
                    d["is_sla_breached"] = bool(d.get("is_sla_breached", False))
                    d["created_at"] = d["created_at"].isoformat() if hasattr(d["created_at"], "isoformat") else str(d["created_at"])
                    if d.get("sla_deadline"):
                        d["sla_deadline"] = (
                            d["sla_deadline"].isoformat() if hasattr(d["sla_deadline"], "isoformat") else str(d["sla_deadline"])
                        )
                    items.append(d)

                if include_summary:
                    sum_rows = await pool.fetch(
                        """
                        SELECT level, COUNT(*) AS count
                        FROM alerts WHERE status IN ('Active', 'Acknowledged', 'In progress')
                        GROUP BY level
                        """
                    )
                    summary = {r["level"]: int(r["count"]) for r in sum_rows}
                    return {
                        "items": items,
                        "summary": summary,
                        "total": total_count if total_count is not None else len(items),
                        "page": safe_page,
                        "limit": safe_limit,
                    }
                return items
            except Exception as e:
                raise database_unavailable("Alerts", e)
        elif IS_PRODUCTION:
            raise database_unavailable("Alerts")

        now_utc = datetime.now(timezone.utc)
        res = []
        search_q = search.strip().lower() if search and search.strip() else None
        date_q = date.strip() if date and date.strip() else None
        for a in in_memory_alerts:
            if box_id and a.get("box_id") != box_id:
                continue
            if status and status.lower() != "all" and a.get("status") != status:
                continue
            if level and level.lower() != "all" and a.get("level") != level:
                continue
            if search_q:
                haystack = " ".join(
                    str(a.get(k) or "")
                    for k in ("message", "box_id", "acknowledged_by", "in_progress_by", "resolved_by", "verified_by")
                ).lower()
                if search_q not in haystack:
                    continue
            if date_q:
                c_dt = _to_utc_datetime(a.get("created_at"))
                if c_dt is None:
                    continue
                bkk_date = (c_dt + timedelta(hours=7)).strftime("%Y-%m-%d")
                if bkk_date != date_q:
                    continue
            item = a.copy()
            apply_live_offline_duration(item, now_utc=now_utc)
            _ensure_actor_fields(item)
            item["rule"] = _infer_alert_rule(item.get("message"), item.get("source_screen"))
            dl_dt = _to_utc_datetime(item.get("sla_deadline"))
            if dl_dt is None:
                c_dt = _to_utc_datetime(item.get("created_at"))
                if c_dt is not None:
                    dl_dt = c_dt + timedelta(minutes=_get_sla_minutes(item.get("level", "Warning")))
                    item["sla_deadline"] = dl_dt.isoformat()
            if dl_dt is not None:
                rem = int((dl_dt - now_utc).total_seconds())
                item["remaining_sla_seconds"] = rem
                if rem <= 0 and item.get("status") in _OPEN_ALERT_STATUSES:
                    item["is_sla_breached"] = True
            item["is_sla_breached"] = bool(item.get("is_sla_breached", False))
            res.append(item)
        res.sort(key=lambda x: _STATUS_ORDER.get(x.get("status"), 5))
        paged = res[offset : offset + safe_limit]
        if include_summary:
            summary = defaultdict(int)
            for a in in_memory_alerts:
                if a.get("status") in _OPEN_ALERT_STATUSES:
                    summary[a.get("level", "Warning")] += 1
            return {
                "items": paged,
                "summary": dict(summary),
                "total": len(res),
                "page": safe_page,
                "limit": safe_limit,
            }
        return paged

    @router.get("/api/alerts/summary")
    async def get_alerts_summary():
        """จำนวน Alert ที่ยังไม่ปิดแยกตาม level"""
        pool = await get_pool()
        if pool:
            try:
                rows = await pool.fetch(
                    """
                    SELECT level, COUNT(*) AS count
                    FROM alerts WHERE status IN ('Active', 'Acknowledged', 'In progress')
                    GROUP BY level
                    """
                )
                return {r["level"]: int(r["count"]) for r in rows}
            except Exception as e:
                raise database_unavailable("Alerts summary", e)
        elif IS_PRODUCTION:
            raise database_unavailable("Alerts summary")

        res = defaultdict(int)
        for a in in_memory_alerts:
            if a.get("status") in ("Active", "Acknowledged", "In progress"):
                res[a.get("level", "Warning")] += 1
        return dict(res)

    @router.get("/api/alerts/resolve-all/count")
    async def count_alerts_resolve_all_would_close(
        current_user: dict = Depends(require_roles("admin", "engineer", "operator")),
    ):
        """How many alerts POST /api/alerts/resolve-all would close for this user (same box rule)."""
        is_admin = current_user.get("role") == "admin"
        assigned_boxes = list(current_user.get("assigned_boxes") or [])
        pool = await get_pool()
        if pool:
            try:
                count = await pool.fetchval(
                    "SELECT COUNT(*) FROM alerts WHERE status IN ('Active', 'Acknowledged', 'In progress') "
                    "AND ($1::boolean OR box_id = ANY($2::text[]))",
                    is_admin, assigned_boxes,
                )
            except Exception as e:
                raise database_unavailable("Resolve-all count", e)
            return {"count": int(count or 0)}
        if IS_PRODUCTION:
            raise database_unavailable("Resolve-all count")
        return {"count": sum(
            1 for a in in_memory_alerts
            if a.get("status") in _OPEN_ALERT_STATUSES and (is_admin or a.get("box_id") in assigned_boxes)
        )}

    @router.patch("/api/alerts/{alert_id}/acknowledge")
    async def acknowledge_alert(
        alert_id: int,
        request: Request,
        body: Optional[AlertActionBody] = None,
        current_user: dict = Depends(require_roles("admin", "engineer", "operator")),
    ):
        """ขั้นตอนที่ 2: รับทราบ Alert (Active -> Acknowledged)"""
        username = current_user.get("username", "operator")
        role = current_user.get("role", "operator")
        source = body.source_screen if body and body.source_screen else "Web Dashboard"
        ip = request.client.host if request.client else "unknown"

        pool = await get_pool()
        if pool:
            alert_info = await pool.fetchrow("SELECT box_id, level, status FROM alerts WHERE id = $1", alert_id)
            if not alert_info:
                raise HTTPException(status_code=404, detail="Alert not found")
            require_box_access(current_user, alert_info["box_id"])
            _validate_transition(alert_info["status"], "Acknowledged")

            row = await pool.fetchrow(
                """
                UPDATE alerts
                SET status = 'Acknowledged',
                    acknowledged_at = NOW(),
                    acknowledged_by = $1,
                    acknowledged_role = $2,
                    source_screen = $3
                WHERE id = $4
                RETURNING id, box_id, level
                """,
                username, role, source, alert_id,
            )
            box_id = row["box_id"]
            level = row["level"]
        else:
            target = next((a for a in in_memory_alerts if a["id"] == alert_id), None)
            if not target:
                raise HTTPException(status_code=404, detail="Alert not found")
            box_id = target.get("box_id", "BOX-001")
            level = target.get("level", "Warning")
            require_box_access(current_user, box_id)
            _validate_transition(target.get("status", "Active"), "Acknowledged")

            target["status"] = "Acknowledged"
            target["acknowledged_at"] = datetime.now(timezone.utc).isoformat()
            target["acknowledged_by"] = username
            target["acknowledged_role"] = role
            target["source_screen"] = source

        await record_audit_event(
            action="ACKNOWLEDGE_ALERT",
            resource_type="ALERT",
            resource_id=str(alert_id),
            details={"box_id": box_id, "level": level, "source_screen": source},
            user=current_user,
            status="SUCCESS",
            ip=ip,
        )
        return {"status": "ok", "alert_id": alert_id, "state": "Acknowledged", "acknowledged_by": username}

    @router.patch("/api/alerts/{alert_id}/in-progress")
    async def alert_in_progress(
        alert_id: int,
        request: Request,
        body: Optional[AlertActionBody] = None,
        current_user: dict = Depends(require_roles("admin", "engineer", "operator")),
    ):
        """ขั้นตอนที่ 3: เริ่มปฏิบัติการแก้ไข (Active/Acknowledged -> In progress)"""
        username = current_user.get("username", "operator")
        ip = request.client.host if request.client else "unknown"

        pool = await get_pool()
        if pool:
            alert_info = await pool.fetchrow("SELECT box_id, level, status FROM alerts WHERE id = $1", alert_id)
            if not alert_info:
                raise HTTPException(status_code=404, detail="Alert not found")
            require_box_access(current_user, alert_info["box_id"])
            _validate_transition(alert_info["status"], "In progress")

            row = await pool.fetchrow(
                """
                UPDATE alerts
                SET status = 'In progress',
                    in_progress_at = NOW(),
                    in_progress_by = $1
                WHERE id = $2
                RETURNING id, box_id, level
                """,
                username, alert_id,
            )
            box_id = row["box_id"]
            level = row["level"]
        else:
            target = next((a for a in in_memory_alerts if a["id"] == alert_id), None)
            if not target:
                raise HTTPException(status_code=404, detail="Alert not found")
            box_id = target.get("box_id", "BOX-001")
            level = target.get("level", "Warning")
            require_box_access(current_user, box_id)
            _validate_transition(target.get("status", "Active"), "In progress")

            target["status"] = "In progress"
            target["in_progress_at"] = datetime.now(timezone.utc).isoformat()
            target["in_progress_by"] = username

        await record_audit_event(
            action="ALERT_IN_PROGRESS",
            resource_type="ALERT",
            resource_id=str(alert_id),
            details={"box_id": box_id, "level": level, "note": body.note if body else ""},
            user=current_user,
            status="SUCCESS",
            ip=ip,
        )
        return {"status": "ok", "alert_id": alert_id, "state": "In progress", "in_progress_by": username}

    @router.patch("/api/alerts/{alert_id}/resolve")
    async def resolve_alert(
        alert_id: int,
        request: Request,
        body: Optional[AlertActionBody] = None,
        current_user: dict = Depends(require_roles("admin", "engineer", "operator")),
    ):
        """ขั้นตอนที่ 4: บันทึกการแก้ไขเสร็จสิ้น (Active/Acknowledged/In progress -> Resolved)"""
        username = current_user.get("username", "operator")
        ip = request.client.host if request.client else "unknown"

        note = (body.note.strip() if body and body.note else "") or "ตรวจสอบและเคลียร์เหตุการณ์จากหน้าเว็บเรียบร้อยแล้ว"
        evidence = body.evidence.strip() if body and body.evidence else ""

        pool = await get_pool()
        level = "Warning"
        box_id = "BOX-001"

        if pool:
            alert_info = await pool.fetchrow("SELECT level, box_id, status FROM alerts WHERE id = $1", alert_id)
            if not alert_info:
                raise HTTPException(status_code=404, detail="Alert not found")
            level = alert_info["level"]
            box_id = alert_info["box_id"]
            require_box_access(current_user, box_id)
            _validate_transition(alert_info["status"], "Resolved")

            await pool.fetchrow(
                """
                UPDATE alerts
                SET status = 'Resolved',
                    resolved_at = NOW(),
                    resolved_by = $1,
                    resolution_note = $2,
                    evidence_url = $3
                WHERE id = $4
                RETURNING id
                """,
                username, note, evidence, alert_id,
            )
        else:
            target = next((a for a in in_memory_alerts if a["id"] == alert_id), None)
            if not target:
                raise HTTPException(status_code=404, detail="Alert not found")
            level = target.get("level", "Warning")
            box_id = target.get("box_id", "BOX-001")
            require_box_access(current_user, box_id)
            _validate_transition(target.get("status", "Active"), "Resolved")

            target["status"] = "Resolved"
            target["resolved_at"] = datetime.now(timezone.utc).isoformat()
            target["resolved_by"] = username
            target["resolution_note"] = note
            target["evidence_url"] = evidence

        await record_audit_event(
            action="RESOLVE_ALERT",
            resource_type="ALERT",
            resource_id=str(alert_id),
            details={"box_id": box_id, "level": level, "note": note, "evidence": evidence},
            user=current_user,
            status="SUCCESS",
            ip=ip,
        )
        return {"status": "ok", "alert_id": alert_id, "state": "Resolved", "resolved_by": username}

    @router.post("/api/alerts/resolve-all")
    async def resolve_all_active_alerts(
        request: Request,
        body: Optional[AlertActionBody] = None,
        current_user: dict = Depends(require_roles("admin", "engineer", "operator")),
    ):
        """เคลียร์และปิดการแจ้งเตือนที่ค้างอยู่ทั้งหมด (Active / Acknowledged / In progress -> Resolved)"""
        username = current_user.get("username", "operator")
        note = (body.note.strip() if body and body.note else "") or "เคลียร์รายการแจ้งเตือนทั้งหมดจากหน้าแดชบอร์ด"
        ip = request.client.host if request.client else "unknown"
        is_admin = current_user.get("role") == "admin"
        assigned_boxes = list(current_user.get("assigned_boxes") or [])

        resolved_count = 0
        pool = await get_pool()
        if pool:
            if is_admin:
                rows = await pool.fetch(
                    """
                    UPDATE alerts
                    SET status = 'Resolved',
                        resolved_at = NOW(),
                        resolved_by = $1,
                        resolution_note = $2
                    WHERE status IN ('Active', 'Acknowledged', 'In progress')
                    RETURNING id
                    """,
                    username, note,
                )
            elif assigned_boxes:
                rows = await pool.fetch(
                    """
                    UPDATE alerts
                    SET status = 'Resolved',
                        resolved_at = NOW(),
                        resolved_by = $1,
                        resolution_note = $2
                    WHERE status IN ('Active', 'Acknowledged', 'In progress')
                      AND box_id = ANY($3::text[])
                    RETURNING id
                    """,
                    username, note, assigned_boxes,
                )
            else:
                rows = []
            resolved_count = len(rows)
        else:
            for a in in_memory_alerts:
                if a.get("status") in ("Active", "Acknowledged", "In progress"):
                    if not is_admin and a.get("box_id") not in assigned_boxes:
                        continue
                    a["status"] = "Resolved"
                    a["resolved_at"] = datetime.now(timezone.utc).isoformat()
                    a["resolved_by"] = username
                    a["resolution_note"] = note
                    resolved_count += 1

        await record_audit_event(
            action="RESOLVE_ALL_ALERTS",
            resource_type="ALERT",
            resource_id="ALL",
            details={"resolved_count": resolved_count, "note": note},
            user=current_user,
            status="SUCCESS",
            ip=ip,
        )
        return {"status": "ok", "resolved_count": resolved_count}

    @router.patch("/api/alerts/{alert_id}/verify")
    async def verify_alert(
        alert_id: int,
        request: Request,
        body: Optional[AlertActionBody] = None,
        current_user: dict = Depends(require_roles("admin", "engineer")),
    ):
        """ขั้นตอนที่ 5: ตรวจยืนยันความปลอดภัยและปิดเคสสมบูรณ์ (Resolved -> Verified)"""
        username = current_user.get("username", "engineer")
        note = body.note if body else "Verified safe air levels confirmed"
        ip = request.client.host if request.client else "unknown"

        pool = await get_pool()
        box_id = "BOX-001"
        level = "High"
        if pool:
            alert_info = await pool.fetchrow("SELECT box_id, level, status FROM alerts WHERE id = $1", alert_id)
            if not alert_info:
                raise HTTPException(status_code=404, detail="Alert not found")
            require_box_access(current_user, alert_info["box_id"])
            _validate_transition(alert_info["status"], "Verified")

            row = await pool.fetchrow(
                """
                UPDATE alerts
                SET status = 'Verified',
                    verified_at = NOW(),
                    verified_by = $1,
                    verification_note = $2
                WHERE id = $3
                RETURNING id, box_id, level
                """,
                username, note, alert_id,
            )
            box_id = row["box_id"]
            level = row["level"]
        else:
            target = next((a for a in in_memory_alerts if a["id"] == alert_id), None)
            if not target:
                raise HTTPException(status_code=404, detail="Alert not found")
            box_id = target.get("box_id", "BOX-001")
            level = target.get("level", "High")
            require_box_access(current_user, box_id)
            _validate_transition(target.get("status", "Active"), "Verified")

            target["status"] = "Verified"
            target["verified_at"] = datetime.now(timezone.utc).isoformat()
            target["verified_by"] = username
            target["verification_note"] = note

        await record_audit_event(
            action="VERIFY_ALERT",
            resource_type="ALERT",
            resource_id=str(alert_id),
            details={"box_id": box_id, "level": level, "verification_note": note},
            user=current_user,
            status="SUCCESS",
            ip=ip,
        )
        return {"status": "ok", "alert_id": alert_id, "state": "Verified", "verified_by": username}

    @router.post("/api/alerts/manual")
    async def trigger_manual_alert(
        body: ManualAlertRequest,
        request: Request,
        current_user: dict = Depends(require_roles("admin", "engineer", "operator")),
    ):
        """สร้าง Alert ฉุกเฉินด้วยตนเองจากหน้า Kiosk หรือ Web Dashboard"""
        require_box_access(current_user, body.box_id)
        level = body.level if body.level in ("Warning", "High", "Critical") else "High"
        sla_min = _get_sla_minutes(level)
        now_utc = datetime.now(timezone.utc)
        sla_deadline = now_utc + timedelta(minutes=sla_min)
        ip = request.client.host if request.client else "unknown"

        pool = await get_pool()
        new_id = None
        if pool:
            new_id = await pool.fetchval(
                """
                INSERT INTO alerts (box_id, level, message, status, sla_deadline, source_screen, created_at)
                VALUES ($1, $2, $3, 'Active', $4, $5, NOW())
                RETURNING id
                """,
                body.box_id, level, body.message, sla_deadline, body.source_screen,
            )
        else:
            new_id = len(in_memory_alerts) + 1
            in_memory_alerts.insert(0, {
                "id": new_id,
                "box_id": body.box_id,
                "level": level,
                "message": body.message,
                "status": "Active",
                "sla_deadline": sla_deadline.isoformat(),
                "remaining_sla_seconds": sla_min * 60,
                "is_sla_breached": False,
                "escalated": False,
                "source_screen": body.source_screen,
                "created_at": now_utc.isoformat(),
                "time": now_utc.strftime("%H:%M:%S"),
            })

        await record_audit_event(
            action="MANUAL_ALERT_TRIGGERED",
            resource_type="ALERT",
            resource_id=str(new_id),
            details={"box_id": body.box_id, "level": level, "message": body.message, "source_screen": body.source_screen},
            user=current_user,
            status="SUCCESS",
            ip=ip,
        )
        return {"status": "ok", "id": new_id, "sla_minutes": sla_min, "message": "Manual emergency alert broadcasted"}

    @router.post("/api/alerts")
    async def create_kiosk_emergency_alert(body: KioskEmergencyAlertBody, request: Request):
        """
        Onsite Emergency Chemical Alarm (triggered from factory touch Kiosk).
        Verifies Kiosk Emergency PIN with brute-force rate limiting, then creates an
        immediate Critical Alert, notifies LINE, and logs an immutable audit event.
        """
        ip = request.client.host if request.client else "unknown"
        now_ts = time.time()

        recent_failures = [t for t in kiosk_pin_failures[ip] if now_ts - t < kiosk_pin_window_sec]
        kiosk_pin_failures[ip] = recent_failures
        if len(recent_failures) >= kiosk_pin_max_attempts:
            await record_audit_event(
                action="KIOSK_EMERGENCY_PIN_RATE_LIMITED",
                resource_type="ALERT",
                resource_id=body.box_id,
                details={"box_id": body.box_id, "attempts_in_window": len(recent_failures)},
                user={"username": "onsite_kiosk_operator", "role": "operator"},
                status="FAILURE",
                ip=ip,
            )
            raise HTTPException(
                status_code=429,
                detail="Too many invalid Kiosk PIN attempts. Please wait 60 seconds and try again.",
            )

        expected_pin = os.getenv("KIOSK_EMERGENCY_PIN", kiosk_emergency_pin)
        submitted_pin = (body.pin or "").strip()
        if not submitted_pin or not hmac.compare_digest(submitted_pin, expected_pin):
            kiosk_pin_failures[ip].append(now_ts)
            await record_audit_event(
                action="KIOSK_EMERGENCY_PIN_FAILED",
                resource_type="ALERT",
                resource_id=body.box_id,
                details={"box_id": body.box_id, "source_screen": body.source_screen},
                user={"username": "onsite_kiosk_operator", "role": "operator"},
                status="FAILURE",
                ip=ip,
            )
            raise HTTPException(status_code=403, detail="Invalid Kiosk Emergency PIN")

        kiosk_pin_failures.pop(ip, None)

        level = body.level if body.level in ("Warning", "High", "Critical") else "Critical"
        sla_min = _get_sla_minutes(level)
        now_utc = datetime.now(timezone.utc)
        sla_deadline = now_utc + timedelta(minutes=sla_min)

        pool = await get_pool()
        new_id = None
        if pool:
            row = await pool.fetchrow(
                """
                INSERT INTO alerts (box_id, level, message, status, sla_deadline, is_sla_breached, source_screen)
                VALUES ($1, $2, $3, 'Active', $4, FALSE, $5)
                RETURNING id
                """,
                body.box_id, level, body.message, sla_deadline, body.source_screen or "Kiosk",
            )
            new_id = row["id"]
            try:
                sub_rows = await pool.fetch(
                    "SELECT line_user_id FROM line_subscribers WHERE box_id = $1 AND is_active = TRUE",
                    body.box_id,
                )
                sub_ids = [r["line_user_id"] for r in sub_rows]
                send_escalation_alert(
                    {
                        "id": new_id,
                        "box_id": body.box_id,
                        "level": level,
                        "message": body.message,
                        "created_at": now_utc.isoformat(),
                    },
                    sub_ids,
                )
            except Exception as e:
                print(f"[Kiosk Alert Line Error] {e}")
        else:
            new_id = len(in_memory_alerts) + 1
            in_memory_alerts.insert(0, {
                "id": new_id,
                "box_id": body.box_id,
                "level": level,
                "message": body.message,
                "status": "Active",
                "sla_deadline": sla_deadline.isoformat(),
                "is_sla_breached": False,
                "escalated": False,
                "source_screen": body.source_screen or "Kiosk",
                "created_at": now_utc.isoformat(),
                "time": now_utc.strftime("%H:%M:%S"),
            })

        await record_audit_event(
            action="KIOSK_EMERGENCY_ALARM",
            resource_type="ALERT",
            resource_id=str(new_id),
            details={"box_id": body.box_id, "level": level, "message": body.message, "source_screen": body.source_screen},
            user={"username": "onsite_kiosk_operator", "role": "operator"},
            status="SUCCESS",
            ip=ip,
        )
        return {"status": "ok", "id": new_id, "level": level, "message": "Emergency alert broadcasted successfully"}

    return router
