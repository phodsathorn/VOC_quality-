"""
routers/training.py
-------------------
E-Nose Training Sessions Data Collection CRUD endpoints:
- POST /api/training/sessions
- PATCH /api/training/sessions/{session_id}/end
- GET /api/training/sessions
- PATCH /api/training/sessions/{session_id}
- DELETE /api/training/sessions/{session_id}
"""
import sys
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel


def _resolve_require_roles(explicit_fn):
    if explicit_fn is not None:
        return explicit_fn
    for mod_name in ("main", "__main__"):
        mod = sys.modules.get(mod_name)
        if mod is not None and hasattr(mod, "require_roles"):
            return getattr(mod, "require_roles")
    raise RuntimeError("require_roles dependency not available")


def _clean_sample_tag(value: Optional[str]) -> Optional[str]:
    """User run label (e.g. "pilot-run1"). Empty -> None, capped at 100 chars."""
    tag = (value or "").strip()
    return tag[:100] or None


class SessionCreate(BaseModel):
    box_id: str
    label: str
    sample_tag: Optional[str] = None
    note: Optional[str] = None
    target_ppm: Optional[float] = None
    liquid_volume: Optional[float] = None
    volume_unit: Optional[str] = None
    chamber_volume_l: Optional[float] = None
    operator: Optional[str] = None
    hw_rev: Optional[str] = "PROTO"
    target_concentrations: Optional[dict] = None


class SessionUpdate(BaseModel):
    label: Optional[str] = None
    sample_tag: Optional[str] = None
    note: Optional[str] = None
    target_ppm: Optional[float] = None
    liquid_volume: Optional[float] = None
    volume_unit: Optional[str] = None
    chamber_volume_l: Optional[float] = None
    hw_rev: Optional[str] = None
    target_concentrations: Optional[dict] = None


class SessionFlagBody(BaseModel):
    quality_flag: Optional[str] = None
    flag: Optional[str] = None
    is_suspect: Optional[bool] = None
    note: Optional[str] = None


def create_training_router(*, get_pool, require_roles=None, on_session_state_change=None) -> APIRouter:
    router = APIRouter(tags=["Training Sessions"])
    _require_roles = _resolve_require_roles(require_roles)

    @router.post("/api/training/sessions")
    async def create_session(
        body: SessionCreate,
        current_user: dict = Depends(_require_roles("admin", "engineer", "operator")),
    ):
        pool = await get_pool()
        if not pool:
            raise HTTPException(status_code=503, detail="Database unavailable")
        operator_name = (body.operator or "").strip() or current_user.get("username", "operator")
        sample_tag = _clean_sample_tag(body.sample_tag)
        # ปิด session เดิมที่อาจเปิดค้างอยู่บน box_id เดียวกันก่อนเริ่ม session ใหม่ ป้องกัน session ซ้อนทับกัน
        await pool.execute(
            "UPDATE training_sessions SET ended_at = NOW() WHERE box_id = $1 AND ended_at IS NULL",
            body.box_id,
        )
        row = await pool.fetchrow(
            """
            INSERT INTO training_sessions
            (box_id, label, note, target_ppm, liquid_volume, volume_unit, chamber_volume_l, operator, quality_flag, sample_tag)
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'OK', $9)
            RETURNING id, label, started_at, target_ppm, liquid_volume, volume_unit, chamber_volume_l, operator, quality_flag
            """,
            body.box_id,
            body.label.upper(),
            body.note,
            body.target_ppm,
            body.liquid_volume,
            body.volume_unit,
            body.chamber_volume_l,
            operator_name,
            sample_tag,
        )
        if on_session_state_change:
            try:
                on_session_state_change(body.box_id, True, f"Training Session: {row['label']}")
            except Exception:
                pass
        started_at_iso = (
            row["started_at"].isoformat()
            if hasattr(row["started_at"], "isoformat")
            else str(row["started_at"])
        )
        return {
            "id": row["id"],
            "session_id": row["id"],
            "box_id": body.box_id,
            "label": row["label"],
            "sample_tag": sample_tag,
            "note": body.note,
            "operator": row.get("operator") or operator_name,
            "quality_flag": row.get("quality_flag") or "OK",
            "started_at": started_at_iso,
            "ended_at": None,
            "target_ppm": float(row["target_ppm"]) if row["target_ppm"] is not None else None,
            "liquid_volume": float(row["liquid_volume"]) if row["liquid_volume"] is not None else None,
            "volume_unit": row["volume_unit"],
            "chamber_volume_l": float(row["chamber_volume_l"]) if row["chamber_volume_l"] is not None else None,
        }

    @router.patch("/api/training/sessions/{session_id}/end")
    async def end_session(
        session_id: int,
        current_user: dict = Depends(_require_roles("admin", "engineer", "operator")),
    ):
        pool = await get_pool()
        if not pool:
            raise HTTPException(status_code=503, detail="Database unavailable")
        row = await pool.fetchrow(
            "UPDATE training_sessions SET ended_at = NOW() WHERE id = $1 RETURNING id, box_id, label, started_at, ended_at",
            session_id,
        )
        if not row:
            raise HTTPException(status_code=404, detail="Session not found")
        if on_session_state_change:
            try:
                on_session_state_change(row.get("box_id") or "BOX-001", False, f"Post-Session Purge: {row['label']}")
            except Exception:
                pass
        count = await pool.fetchval(
            "SELECT COUNT(*) FROM sensor_readings WHERE session_id = $1", session_id
        )
        return {
            "id": row["id"],
            "session_id": row["id"],
            "label": row["label"],
            "started_at": row["started_at"].isoformat() if hasattr(row["started_at"], "isoformat") else str(row["started_at"]),
            "ended_at": row["ended_at"].isoformat() if hasattr(row["ended_at"], "isoformat") else str(row["ended_at"]),
            "total_readings": count,
        }

    @router.get("/api/training/sessions")
    async def list_sessions(
        current_user: dict = Depends(_require_roles("admin", "engineer", "operator", "viewer")),
    ):
        pool = await get_pool()
        if not pool:
            return []
        rows = await pool.fetch(
            """
            SELECT ts.id, ts.box_id, ts.label, ts.sample_tag, ts.note, ts.started_at, ts.ended_at,
                   ts.target_ppm, ts.liquid_volume, ts.volume_unit, ts.chamber_volume_l,
                   ts.operator, COALESCE(ts.quality_flag, 'OK') AS quality_flag,
                   COUNT(sr.id) AS reading_count
            FROM training_sessions ts
            LEFT JOIN sensor_readings sr ON sr.session_id = ts.id
            GROUP BY ts.id ORDER BY ts.started_at DESC
            """
        )
        return [
            {
                **dict(r),
                "target_ppm": float(r["target_ppm"]) if r["target_ppm"] is not None else None,
                "liquid_volume": float(r["liquid_volume"]) if r["liquid_volume"] is not None else None,
                "chamber_volume_l": float(r["chamber_volume_l"]) if r["chamber_volume_l"] is not None else None,
            }
            for r in rows
        ]

    @router.patch("/api/training/sessions/{session_id}")
    async def update_session(
        session_id: int,
        body: SessionUpdate,
        current_user: dict = Depends(_require_roles("admin", "engineer", "operator")),
    ):
        """แก้ไขข้อมูลของ training session"""
        pool = await get_pool()
        if not pool:
            raise HTTPException(status_code=503, detail="Database unavailable")
        updates = {}
        if body.label is not None:
            updates["label"] = body.label.upper()
        if body.sample_tag is not None:
            updates["sample_tag"] = _clean_sample_tag(body.sample_tag)
        if body.note is not None:
            updates["note"] = body.note
        if body.target_ppm is not None:
            updates["target_ppm"] = body.target_ppm
        if body.liquid_volume is not None:
            updates["liquid_volume"] = body.liquid_volume
        if body.volume_unit is not None:
            updates["volume_unit"] = body.volume_unit
        if body.chamber_volume_l is not None:
            updates["chamber_volume_l"] = body.chamber_volume_l
        if not updates:
            raise HTTPException(status_code=400, detail="No fields to update")

        set_clause = ", ".join(f"{k} = ${i + 2}" for i, k in enumerate(updates.keys()))
        values = [session_id] + list(updates.values())
        row = await pool.fetchrow(
            f"UPDATE training_sessions SET {set_clause} WHERE id = $1 "
            f"RETURNING id, label, sample_tag, note, target_ppm, liquid_volume, volume_unit, chamber_volume_l",
            *values,
        )
        if not row:
            raise HTTPException(status_code=404, detail="Session not found")
        res = dict(row)
        for num_key in ("target_ppm", "liquid_volume", "chamber_volume_l"):
            if res.get(num_key) is not None:
                res[num_key] = float(res[num_key])
        return res

    async def _set_session_flag(session_id: int, body: SessionFlagBody):
        pool = await get_pool()
        if not pool:
            raise HTTPException(status_code=503, detail="Database unavailable")

        if body.is_suspect is not None:
            normalized = "SUSPECT" if body.is_suspect else "OK"
        else:
            raw_flag = (body.quality_flag or body.flag or "").strip().upper()
            if raw_flag not in ("OK", "SUSPECT"):
                raise HTTPException(status_code=400, detail="quality_flag must be 'OK' or 'SUSPECT'")
            normalized = raw_flag

        row = await pool.fetchrow(
            "UPDATE training_sessions SET quality_flag = $2 WHERE id = $1 RETURNING id, label, quality_flag",
            session_id,
            normalized,
        )
        if not row:
            raise HTTPException(status_code=404, detail="Session not found")
        q_flag = row.get("quality_flag") or normalized
        return {
            "id": row["id"],
            "session_id": row["id"],
            "label": row.get("label"),
            "quality_flag": q_flag,
            "is_suspect": q_flag == "SUSPECT",
        }

    @router.patch("/api/training/sessions/{session_id}/flag")
    async def patch_session_flag(
        session_id: int,
        body: SessionFlagBody,
        current_user: dict = Depends(_require_roles("admin", "engineer", "operator")),
    ):
        """ตั้งค่าสถานะคุณภาพของ session (OK / SUSPECT)"""
        return await _set_session_flag(session_id, body)

    @router.post("/api/training/sessions/{session_id}/flag")
    async def post_session_flag(
        session_id: int,
        body: SessionFlagBody,
        current_user: dict = Depends(_require_roles("admin", "engineer", "operator")),
    ):
        """ตั้งค่าสถานะคุณภาพของ session (OK / SUSPECT)"""
        return await _set_session_flag(session_id, body)

    @router.delete("/api/training/sessions/{session_id}")
    async def delete_session(
        session_id: int,
        current_user: dict = Depends(_require_roles("admin", "engineer", "operator")),
    ):
        """ลบ session และ readings ที่อยู่ใน session นั้น"""
        pool = await get_pool()
        if not pool:
            raise HTTPException(status_code=503, detail="Database unavailable")
        await pool.execute(
            "UPDATE sensor_readings SET session_id = NULL WHERE session_id = $1", session_id
        )
        row = await pool.fetchrow(
            "DELETE FROM training_sessions WHERE id = $1 RETURNING id", session_id
        )
        if not row:
            raise HTTPException(status_code=404, detail="Session not found")
        return {"detail": "deleted", "session_id": session_id}

    return router
