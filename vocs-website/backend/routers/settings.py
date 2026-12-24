"""Thresholds, system settings, email test, system logs, experiment state and alert mute.

Moved verbatim from main.py (2026-12-20 refactor); behaviour unchanged.
"""
import asyncio
import json
import re
from datetime import datetime, timedelta, timezone
from db import get_pool
from fastapi import APIRouter, Body, Depends, HTTPException, Request
from pydantic import BaseModel
from typing import Optional
from core.config import IS_PRODUCTION, THRESHOLDS, _SYSTEM_CONFIG_STATE, _mask_sensitive_config, _merge_preserving_masked_secrets, _sync_thresholds_from_config
from core.db_errors import database_unavailable
from core.security import log_activity, require_roles
from core.state import ExperimentAlertMuteBody, _dashboard_cache, set_experiment_alert_mute
from services.notify import _is_email_configured, _is_resend_configured, _is_smtp_configured, _send_resend_email_sync, _send_smtp_email_sync

router = APIRouter()

# ==================================================================
# SYSTEM & AUDIT LOGS ENDPOINTS
# ==================================================================
@router.get("/api/logs")
async def get_system_logs(
    limit: int = 50,
    current_user: dict = Depends(require_roles("admin", "engineer"))
):
    """ดึง Log การทำงานของระบบย้อนหลัง ไม่หายแม้ reload หน้าเว็บ (สิทธิ์ Admin, Engineer)"""
    pool = await get_pool()
    if not pool:
        return []
    try:
        rows = await pool.fetch(
            """
            SELECT id, category, action, status, detail,
                   to_char(created_at AT TIME ZONE 'Asia/Bangkok', 'DD/MM/YYYY HH24:MI:SS') AS timestamp
            FROM system_logs
            ORDER BY id DESC
            LIMIT $1
            """,
            limit
        )
        return [dict(r) for r in rows]
    except Exception:
        return []

class LogCreate(BaseModel):
    category: str
    action: str
    status: Optional[str] = "INFO"
    detail: Optional[str] = ""

@router.post("/api/logs")
async def create_system_log(
    body: LogCreate,
    current_user: dict = Depends(require_roles("admin", "engineer", "operator"))
):
    """บันทึก Log การกระทำจากหน้าเว็บ (สิทธิ์ Authenticated Staff)"""
    await log_activity(body.category, body.action, body.status, body.detail)
    return {"status": "ok"}


# ==================================================================
# THRESHOLDS ENDPOINTS — sync กับ Settings หน้าเว็บ
# ==================================================================

@router.get("/api/thresholds")
async def get_thresholds():
    """ดึง threshold ปัจจุบันที่ backend ใช้สร้าง Alert"""
    return THRESHOLDS


class ThresholdUpdate(BaseModel):
    tvoc_warn:     Optional[float] = None
    tvoc_critical: Optional[float] = None
    pm25_warn:     Optional[float] = None
    pm25_critical: Optional[float] = None
    eco2_warn:     Optional[float] = None
    eco2_critical: Optional[float] = None


@router.patch("/api/thresholds")
async def update_thresholds(
    body: ThresholdUpdate,
    current_user: dict = Depends(require_roles("admin"))
):
    """อัปเดต threshold — สิทธิ์ Admin เท่านั้น เมื่อกดบันทึกจากหน้า Settings"""
    th_cfg = _SYSTEM_CONFIG_STATE.setdefault("thresholds", {})
    for sensor_key, warn_val, crit_val in (
        ("tvoc", body.tvoc_warn, body.tvoc_critical),
        ("pm25", body.pm25_warn, body.pm25_critical),
        ("eco2", body.eco2_warn, body.eco2_critical),
    ):
        if warn_val is not None:
            THRESHOLDS[sensor_key]["warn"] = warn_val
            if isinstance(th_cfg.get(sensor_key), dict):
                th_cfg[sensor_key]["warn"] = warn_val
        if crit_val is not None:
            THRESHOLDS[sensor_key]["critical"] = crit_val
            if isinstance(th_cfg.get(sensor_key), dict):
                th_cfg[sensor_key]["crit"] = crit_val

    _SYSTEM_CONFIG_STATE["updated_at"] = datetime.now(timezone.utc).isoformat()
    pool = await get_pool()
    if pool:
        try:
            await pool.execute(
                """
                INSERT INTO maintenance_state (key, state, updated_at)
                VALUES ('system_config', $1::jsonb, NOW())
                ON CONFLICT (key) DO UPDATE SET state = EXCLUDED.state, updated_at = NOW()
                """,
                json.dumps(_SYSTEM_CONFIG_STATE),
            )
        except Exception as e:
            print(f"[Thresholds DB Save Notice] {e}")

    return {"status": "ok", "thresholds": THRESHOLDS}


class SystemConfigUpdateBody(BaseModel):
    thresholds: Optional[dict] = None
    lineConfig: Optional[dict] = None
    telegramConfig: Optional[dict] = None
    emailConfig: Optional[dict] = None
    sla: Optional[dict] = None
    generalConfig: Optional[dict] = None


class EmailTestBody(BaseModel):
    recipients: Optional[str] = None


@router.get("/api/settings/config")
async def get_system_settings_config(
    current_user: dict = Depends(require_roles("admin", "engineer")),
):
    """ดึงค่าตั้งค่าระบบทั้งหมด (Thresholds, Notifications, SLA, General) จากฐานข้อมูลถาวร"""
    pool = await get_pool()
    if pool:
        try:
            row = await pool.fetchrow("SELECT state FROM maintenance_state WHERE key = 'system_config'")
            if row and row["state"]:
                db_cfg = json.loads(row["state"]) if isinstance(row["state"], str) else dict(row["state"])
                _SYSTEM_CONFIG_STATE.update(db_cfg)
                _sync_thresholds_from_config(_SYSTEM_CONFIG_STATE)
        except Exception:
            pass
    return {
        "status": "ok",
        "config": _mask_sensitive_config(_SYSTEM_CONFIG_STATE),
        "active_thresholds": THRESHOLDS,
        "smtp_configured": _is_email_configured(),
        "email_provider": "resend" if _is_resend_configured() else ("smtp" if _is_smtp_configured() else "none"),
    }


@router.put("/api/settings/config")
async def update_system_settings_config(
    body: SystemConfigUpdateBody,
    request: Request,
    current_user: dict = Depends(require_roles("admin", "engineer")),
):
    """บันทึกค่าตั้งค่าระบบทั้งหมดลงฐานข้อมูล PostgreSQL ถาวร และอัปเดตเกณฑ์แจ้งเตือน (THRESHOLDS) ทันที"""
    if body.thresholds is not None:
        _SYSTEM_CONFIG_STATE["thresholds"] = body.thresholds
    if body.lineConfig is not None:
        _SYSTEM_CONFIG_STATE["lineConfig"] = _merge_preserving_masked_secrets(
            _SYSTEM_CONFIG_STATE.get("lineConfig"), body.lineConfig
        )
    if body.telegramConfig is not None:
        _SYSTEM_CONFIG_STATE["telegramConfig"] = _merge_preserving_masked_secrets(
            _SYSTEM_CONFIG_STATE.get("telegramConfig"), body.telegramConfig
        )
    if body.emailConfig is not None:
        _SYSTEM_CONFIG_STATE["emailConfig"] = _merge_preserving_masked_secrets(
            _SYSTEM_CONFIG_STATE.get("emailConfig"), body.emailConfig
        )
    if body.sla is not None:
        _SYSTEM_CONFIG_STATE["sla"] = body.sla
    if body.generalConfig is not None:
        _SYSTEM_CONFIG_STATE["generalConfig"] = body.generalConfig

    _SYSTEM_CONFIG_STATE["updated_at"] = datetime.now(timezone.utc).isoformat()
    _sync_thresholds_from_config(_SYSTEM_CONFIG_STATE)

    pool = await get_pool()
    if pool:
        try:
            await pool.execute(
                """
                INSERT INTO maintenance_state (key, state, updated_at)
                VALUES ('system_config', $1::jsonb, NOW())
                ON CONFLICT (key) DO UPDATE SET state = EXCLUDED.state, updated_at = NOW()
                """,
                json.dumps(_SYSTEM_CONFIG_STATE, default=str),
            )
        except Exception as e:
            print(f"[System Config DB Save Error] {e}")
            raise HTTPException(
                status_code=500,
                detail=f"Failed to persist system settings to database: {e}",
            )

    await log_activity(
        "SETTINGS",
        "UPDATE_SYSTEM_CONFIG",
        "SUCCESS",
        f"Updated system settings by {current_user.get('username', 'web_admin')}",
    )

    return {
        "status": "saved",
        "config": _mask_sensitive_config(_SYSTEM_CONFIG_STATE),
        "active_thresholds": THRESHOLDS,
        "smtp_configured": _is_email_configured(),
        "email_provider": "resend" if _is_resend_configured() else ("smtp" if _is_smtp_configured() else "none"),
    }


@router.post("/api/email/test")
async def test_email_notification(
    body: Optional[EmailTestBody] = Body(default=None),
    current_user: dict = Depends(require_roles("admin", "engineer")),
):
    """ส่งอีเมลทดสอบผ่าน Resend HTTPS API (แนะนำสำหรับ Render Free) หรือ SMTP"""
    raw_recipients = (body.recipients if body and body.recipients else "") or (
        (_SYSTEM_CONFIG_STATE.get("emailConfig") or {}).get("recipients") or ""
    )
    recipients = [r.strip() for r in raw_recipients.split(",") if r.strip()]
    email_re = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
    invalid = [r for r in recipients if not email_re.match(r)]
    if not recipients:
        raise HTTPException(
            status_code=400,
            detail="กรุณาระบุอีเมลผู้รับอย่างน้อย 1 รายการก่อนส่งทดสอบ (Please enter at least one recipient email).",
        )
    if invalid:
        raise HTTPException(
            status_code=400,
            detail=f"รูปแบบอีเมลไม่ถูกต้อง: {', '.join(invalid)}",
        )
    if not _is_email_configured():
        raise HTTPException(
            status_code=400,
            detail=(
                "ยังไม่ได้ตั้งค่าตัวส่งอีเมลบนเซิร์ฟเวอร์ — แนะนำเพิ่ม RESEND_API_KEY (ฟรี 3,000 เมล/เดือน ส่งผ่าน HTTPS พอร์ต 443 ไม่ติดบล็อก Render Free) "
                "หรือ SMTP_HOST / SMTP_PORT / SMTP_USER / SMTP_PASS"
            ),
        )

    now_th = datetime.now(timezone(timedelta(hours=7))).strftime("%Y-%m-%d %H:%M:%S ICT")
    subject = "[VOC / E-Nose] Test Alert Email Verification"
    body_text = (
        "This is a test notification from the VOC / E-Nose Telemetry Platform.\n\n"
        f"Triggered by: {current_user.get('username', 'admin')}\n"
        f"Timestamp: {now_th}\n"
        f"Recipients: {', '.join(recipients)}\n\n"
        "Email delivery is configured and working properly."
    )
    provider = "resend" if _is_resend_configured() else "smtp"
    try:
        if provider == "resend":
            await asyncio.to_thread(_send_resend_email_sync, recipients, subject, body_text)
        else:
            await asyncio.to_thread(_send_smtp_email_sync, recipients, subject, body_text)
    except Exception as e:
        err_msg = str(e)
        if provider == "smtp" and ("timed out" in err_msg.lower() or "timeout" in err_msg.lower() or "network is unreachable" in err_msg.lower()):
            raise HTTPException(
                status_code=502,
                detail=(
                    f"SMTP timeout ({err_msg}) — Render แพ็กเกจ Free บล็อกพอร์ต SMTP (587/465) "
                    "แนะนำเพิ่ม Environment Variable RESEND_API_KEY (ฟรี 100%, ส่งผ่าน HTTPS พอร์ต 443) บน Render แทนครับ"
                ),
            )
        raise HTTPException(status_code=502, detail=f"Email send failed ({provider}): {err_msg}")

    await log_activity(
        "NOTIFICATION",
        "TEST_EMAIL",
        "SUCCESS",
        f"Sent test email ({provider}) to {', '.join(recipients)} by {current_user.get('username', 'admin')}",
    )
    return {
        "status": "ok",
        "provider": provider,
        "recipients": recipients,
        "message": f"ส่งอีเมลทดสอบไปยัง {', '.join(recipients)} สำเร็จ ({provider.upper()}) ✓",
    }


_in_memory_experiment_state: Optional[dict] = None


async def _load_persisted_experiment_state(pool) -> Optional[dict]:
    if pool:
        try:
            row = await pool.fetchrow("SELECT state FROM maintenance_state WHERE key = 'experiment_user_state'")
            if not row or not row["state"]:
                return None
            return json.loads(row["state"]) if isinstance(row["state"], str) else dict(row["state"])
        except Exception as e:
            raise database_unavailable("Experiment tables", e)
    if IS_PRODUCTION:
        raise database_unavailable("Experiment tables")
    return _in_memory_experiment_state


@router.get("/api/experiment/persisted-state")
async def get_persisted_experiment_state(
    current_user: dict = Depends(require_roles("admin", "engineer", "operator", "viewer")),
):
    """ดึงข้อมูลตารางบันทึกผลการทดลอง (ตารางที่ 1–5) และค่าฟอร์มที่บันทึกไว้ในฐานข้อมูล"""
    pool = await get_pool()
    st = await _load_persisted_experiment_state(pool)
    return {"status": "ok", "state": st}


@router.put("/api/experiment/persisted-state")
async def save_persisted_experiment_state(
    request: Request,
    current_user: dict = Depends(require_roles("admin", "engineer", "operator")),
):
    """บันทึกข้อมูลตารางบันทึกผลการทดลองและค่าฟอร์มการทดลองลงฐานข้อมูลถาวร"""
    global _in_memory_experiment_state
    try:
        payload = await request.json()
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid JSON payload")
    if not isinstance(payload, dict):
        raise HTTPException(status_code=400, detail="Experiment state payload must be a JSON object")

    pool = await get_pool()
    if pool:
        try:
            await pool.execute(
                """
                INSERT INTO maintenance_state (key, state, updated_at)
                VALUES ('experiment_user_state', $1::jsonb, NOW())
                ON CONFLICT (key) DO UPDATE SET state = EXCLUDED.state, updated_at = NOW()
                """,
                json.dumps(payload),
            )
        except Exception as e:
            raise database_unavailable("Experiment tables save", e)
    elif IS_PRODUCTION:
        raise database_unavailable("Experiment tables save")
    else:
        _in_memory_experiment_state = payload
    return {"status": "saved"}


# ==================================================================
# TRAINING SESSIONS & EXPORT
# ==================================================================

# Training Sessions CRUD — Registered via routers/training.py (Phase 6.1)
@router.post("/api/experiment/alert-mute")
async def update_experiment_alert_mute(
    body: ExperimentAlertMuteBody,
    current_user: dict = Depends(require_roles("admin", "engineer", "operator")),
):
    state = set_experiment_alert_mute(
        body.box_id,
        muted=body.muted,
        duration_sec=float(body.duration_sec or 900),
        reason=body.reason or "Data Collection / Auto-Test",
    )
    _dashboard_cache.clear()
    return state
