"""Shared query + audit helpers for sensor data exports."""
import re
from datetime import datetime, timedelta, timezone
from db import get_pool
from fastapi import HTTPException, Request
from typing import Optional
from core.db_errors import database_unavailable
from core.security import record_audit_event
from core.state import _in_memory_export_audits

# ==================================================================
# Phase W3: PROVENANCE, DOWNSAMPLED TRENDS & CRYPTOGRAPHIC EXPORTS
# ==================================================================

EXPORT_DEFAULT_LIMIT = 5000
EXPORT_CSV_LIMIT = 200000


async def _fetch_export_records(box_id: Optional[str] = None, session_id: Optional[int] = None, date_from: Optional[str] = None, date_to: Optional[str] = None, limit: int = EXPORT_DEFAULT_LIMIT):
    pool = await get_pool()
    if not pool:
        raise database_unavailable("Export")
    where_clauses = []
    vals = []
    if session_id:
        vals.append(session_id)
        where_clauses.append(f"sr.session_id = ${len(vals)}")
    if box_id:
        vals.append(box_id)
        where_clauses.append(f"sr.box_id = ${len(vals)}")
    try:
        bkk_tz = timezone(timedelta(hours=7))
        if date_from:
            s_from = date_from.strip()
            if re.fullmatch(r"\d{4}-\d{2}-\d{2}", s_from):
                y, m, d = (int(p) for p in s_from.split("-"))
                dt_from_val = datetime(y, m, d, 0, 0, 0, 0, tzinfo=bkk_tz)
            else:
                dt_from_val = datetime.fromisoformat(s_from.replace("Z", "+00:00").replace(" ", "T", 1))
                if dt_from_val.tzinfo is None:
                    dt_from_val = dt_from_val.replace(tzinfo=bkk_tz)
            vals.append(dt_from_val)
            where_clauses.append(f"sr.recorded_at >= ${len(vals)}::timestamptz")
        if date_to:
            s_to = date_to.strip()
            if re.fullmatch(r"\d{4}-\d{2}-\d{2}", s_to):
                y, m, d = (int(p) for p in s_to.split("-"))
                dt_to_val = datetime(y, m, d, 23, 59, 59, 999999, tzinfo=bkk_tz)
            else:
                dt_to_val = datetime.fromisoformat(s_to.replace("Z", "+00:00").replace(" ", "T", 1))
                if dt_to_val.tzinfo is None:
                    dt_to_val = dt_to_val.replace(tzinfo=bkk_tz)
            vals.append(dt_to_val)
            where_clauses.append(f"sr.recorded_at <= ${len(vals)}::timestamptz")
    except ValueError:
        raise HTTPException(status_code=422, detail="Invalid date_from or date_to")

    where_str = f"WHERE {' AND '.join(where_clauses)}" if where_clauses else ""
    sql = f"""
        SELECT sr.recorded_at, sr.box_id, sr.session_id, ts.sample_tag, ts.note AS session_note,
               COALESCE(ts.label, 'AMBIENT') AS label,
               ts.target_ppm, ts.liquid_volume, ts.volume_unit, ts.chamber_volume_l,
               COALESCE(sr.is_valid, TRUE) AS is_valid,
               COALESCE(sr.validation_reason, 'PASS') AS validation_reason,
               COALESCE(sr.calibration_id, 'CAL-DEFAULT') AS calibration_id,
               COALESCE(sr.firmware_ver, '1.0.0') AS firmware_ver,
               COALESCE(sr.model_ver, 'v2.1') AS model_ver,
               sr.temp, sr.rh, sr.pm25, sr.tvoc, sr.eco2,
               sr.mq2, sr.mq3, sr.mq135, sr.mq8, sr.mics_co, sr.no2, sr.nh3,
               sr.pm10, sr.mics_vdd
        FROM sensor_readings sr
        LEFT JOIN training_sessions ts ON ts.id = sr.session_id
        {where_str}
        ORDER BY sr.recorded_at ASC
        LIMIT {int(limit)}
    """
    try:
        rows = await pool.fetch(sql, *vals)
    except Exception as e:
        raise database_unavailable("Export", e)
    return [dict(r) for r in rows]


async def _record_export_audit(export_id: str, format_str: str, record_count: int, sha256_hash: str, box_id: Optional[str], current_user: Optional[dict], request: Request):
    username = current_user.get("username", "anonymous") if current_user else "anonymous"
    role = current_user.get("role", "viewer") if current_user else "viewer"
    ip = request.client.host if request.client else "unknown"

    pool = await get_pool()
    if pool:
        try:
            await pool.execute(
                """
                INSERT INTO export_audit_records
                (export_id, exported_at, username, role, format, box_id, record_count, sha256_hash)
                VALUES ($1, NOW(), $2, $3, $4, $5, $6, $7)
                """,
                export_id, username, role, format_str, box_id, record_count, sha256_hash
            )
        except Exception as e:
            print(f"[Export Audit DB Warning] {e}")

    _in_memory_export_audits.insert(0, {
        "export_id": export_id,
        "exported_at": datetime.now(timezone.utc).strftime("%d/%m/%Y %H:%M:%S"),
        "username": username,
        "role": role,
        "format": format_str,
        "box_id": box_id or "ALL",
        "record_count": record_count,
        "sha256_hash": sha256_hash
    })

    await record_audit_event(
        action=f"EXPORT_{format_str.upper()}",
        resource_type="REPORT_EXPORT",
        resource_id=export_id,
        details={"format": format_str, "record_count": record_count, "sha256": sha256_hash},
        user=current_user,
        status="SUCCESS",
        ip=ip
    )
