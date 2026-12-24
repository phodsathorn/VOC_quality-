"""Dashboard latest/history endpoints and their view helpers.

Moved verbatim from main.py (2026-12-20 refactor); behaviour unchanged.
"""
import json
import math
import time
from datetime import datetime, timezone
from db import get_pool
from core.db_errors import database_unavailable
from fastapi import APIRouter, HTTPException
from model_loader import is_loaded
from typing import Optional
from core.config import DEVICE_OFFLINE_THRESHOLD_SEC, THRESHOLDS
from core.state import _box_experiment_extras, _box_fan_states, _dashboard_cache, clean_fan_state, get_experiment_mute_state
from routers.devices import _sensor_health, get_devices
from services.maintenance_view import (
    _calculate_maintenance_view,
    fetch_filter_pm_stats,
    fetch_sensor_runtime_hours,
)
from core.state import _MAINTENANCE_STATE
from services.system_config import _sync_system_config_from_db

router = APIRouter()

# Thai PCD bands for PM2.5 (24 h average): (ug/m3 low, high, AQI low, high).
# Source: https://www.thaipbs.or.th/news/content/329386
# frontend/src/utils/aqiHelper.js must give the same values; both sides are tested against
# tests/fixtures/pm25_aqi_cases.json.
_PM25_AQI_BANDS = (
    (0.0, 15.0, 0, 25),
    (15.1, 25.0, 26, 50),
    (25.1, 37.5, 51, 100),
    (37.6, 75.0, 101, 200),
)
# PCD publishes no upper bound above 75 ug/m3 (only "201 and up"). Our own choice, not a PCD
# rule: continue with the slope of the 101-200 band and stop at 300.
_AQI_CAP = 300
_AQI_LEVELS = (
    (25, {"level": 1, "category": "Very good", "label": "Very good", "label_th": "ดีมาก", "color": "#00C0FF"}),
    (50, {"level": 2, "category": "Good", "label": "Good", "label_th": "ดี", "color": "#00CC66"}),
    (100, {"level": 3, "category": "Moderate", "label": "Moderate", "label_th": "ปานกลาง", "color": "#FFD100"}),
    (200, {"level": 4, "category": "Starts to affect health", "label": "Starts to affect health",
           "label_th": "เริ่มมีผลกระทบต่อสุขภาพ", "color": "#FF7E00"}),
    (math.inf, {"level": 5, "category": "Affects health", "label": "Affects health",
                "label_th": "มีผลกระทบต่อสุขภาพ", "color": "#FF0000"}),
)


def _compute_pm25_aqi(pm25: Optional[float]) -> Optional[dict]:
    """Thai PCD AQI from PM2.5. None for a missing, invalid or negative value.

    Callers pass the latest reading, not a 24 h average, so the result is only an estimate.
    """
    if pm25 is None or isinstance(pm25, bool):
        return None
    try:
        raw = float(pm25)
    except (TypeError, ValueError):
        return None
    if not math.isfinite(raw) or raw < 0:
        return None
    # Bands are given to one decimal (15.0 / 15.1), so round first; half up, as in the frontend.
    c = math.floor(raw * 10 + 0.5) / 10
    for c_low, c_high, i_low, i_high in _PM25_AQI_BANDS:
        if c <= c_high:
            val = math.floor(((i_high - i_low) * (c - c_low)) / (c_high - c_low) + i_low + 0.5)
            break
    else:
        val = min(_AQI_CAP, math.floor((99 * (c - 75.1)) / (75.0 - 37.6) + 201 + 0.5))
    cat = next(level for upper, level in _AQI_LEVELS if val <= upper)
    return {"value": val, "is_estimate": True, **cat}


def _compute_radar_points(reading_row) -> list:
    """Compute 6-channel normalized mV points for the E-Nose radar chart."""
    if not reading_row:
        return []
    channels = [
        ("mq2", "MQ-2 (Smoke)", True),
        ("mq3", "MQ-3 (Alcohol)", True),
        ("mq135", "MQ-135 (NH3/VOC)", True),
        ("mq8", "MQ-8 (H2)", True),
        ("mics_co", "MiCS-CO", False),
        ("no2", "MiCS-NO2", False),
    ]
    points = []
    for key, label, is_adc in channels:
        raw = reading_row.get(key)
        raw_val = float(raw) if raw is not None else 0.0
        mv = round((raw_val / 4095.0) * 3300.0, 1) if is_adc else round(raw_val, 1)
        normalized = min(100.0, max(0.0, round((mv / 3300.0) * 100.0, 1)))
        points.append({
            "channel": key,
            "label": label,
            "raw": raw_val if raw is not None else None,
            "mv": mv,
            "normalized": normalized,
        })
    return points


def _compute_compound_distribution(reading_row, prediction_row=None) -> list:
    """Compute normalized compound contribution percentages from live sensor channels."""
    if not reading_row or not prediction_row:
        return []
    weights = [
        ("Alcohol / Solvent", max(0.0, float(reading_row.get("mq3") or 0))),
        ("Ammonia / VOC", max(0.0, float(reading_row.get("mq135") or 0))),
        ("Combustibles / Smoke", max(0.0, float(reading_row.get("mq2") or 0))),
        ("Hydrogen (H2)", max(0.0, float(reading_row.get("mq8") or 0))),
        ("CO / NO2 / NH3", max(0.0, float(reading_row.get("mics_co") or 0))),
    ]
    total = sum(v for _, v in weights)
    if total <= 0:
        return []
    dist = []
    for name, val in weights:
        dist.append({
            "compound": name,
            "percentage": round((val / total) * 100.0, 1),
            "value": round(val, 2),
        })
    dist[0]["detected_label"] = str(prediction_row["prediction"])
    return dist


def _evaluate_probe_statuses(reading_row) -> dict:
    """Evaluate all probe statuses against synced DB THRESHOLDS."""
    statuses = {}
    for key, limits in THRESHOLDS.items():
        val = None
        if reading_row:
            raw_val = reading_row.get("mics_co" if key == "mics" else key)
            val = float(raw_val) if raw_val is not None else None
        warn = limits.get("warn")
        crit = limits.get("critical")
        duration = limits.get("duration", 15)
        hyst = limits.get("hyst", 0)
        if val is None:
            status = "unknown"
        elif crit is not None and warn is not None and crit < warn:
            status = "critical" if val <= crit else ("warning" if val <= warn else "normal")
        else:
            if crit is not None and val >= crit:
                status = "critical"
            elif warn is not None and val >= warn:
                status = "warning"
            else:
                status = "normal"
        statuses[key] = {
            "value": val,
            "status": status,
            "warn": warn,
            "critical": crit,
            "duration": duration,
            "hyst": hyst,
        }
    return statuses


@router.get("/api/dashboard/latest")
async def get_dashboard_latest(
    box_id: str = "BOX-001",
    include_alerts: bool = False,
    include_history: Optional[str] = None,
    include_devices: bool = False,
    include_maintenance: bool = False,
):
    now = time.time()
    cache_key = f"{box_id}_{include_alerts}_{include_history}_{include_devices}_{include_maintenance}"
    if cache_key in _dashboard_cache:
        cached_time, cached_val = _dashboard_cache[cache_key]
        if now - cached_time < 2.0:
            return cached_val

    pool = await get_pool()
    if not pool:
        fan_state = _box_fan_states.get(box_id, _box_fan_states["BOX-001"])
        # If DB is offline, return explicit OFFLINE & degraded state — NEVER fabricate "ONLINE" or "SAFE"
        result = {
            "box_id": box_id,
            "status": "OFFLINE",
            "is_online": False,
            "is_stale": True,
            "data_age_seconds": None,
            "recorded_at": None,
            "last_seen": None,
            "last_seen_age_seconds": None,
            "firmware": "Unknown",
            "model_version": None,
            "ai_model_loaded": is_loaded(),
            "environment": None,
            "sensors": None,
            "ai_detection": None,
            "aqi": None,
            "radar_points": [],
            "compound_distribution": [],
            "probe_statuses": _evaluate_probe_statuses(None),
            "fan": fan_state,
            "fans": fan_state,
            "alerts_summary": {"Critical": 0, "High": 0, "Warning": 0, "total": 0},
            "sensor_health": {
                "checked_at": int(now),
                "stale": True,
                "sensors": {},
                "issues": [{"sensor": "database", "state": "OFFLINE", "reason": "ฐานข้อมูลออฟไลน์ ไม่สามารถดึงข้อมูลเซนเซอร์ล่าสุดได้"}]
            }
        }
        if include_alerts:
            result["alerts"] = []
        if include_history:
            result["history"] = []
        if include_devices:
            result["devices"] = []
        if include_maintenance:
            result["maintenance"] = _calculate_maintenance_view()
        _dashboard_cache[cache_key] = (now, result)
        return result

    await _sync_system_config_from_db(pool)

    device_row = await pool.fetchrow("SELECT * FROM devices WHERE box_id = $1", box_id)
    if not device_row:
        raise HTTPException(status_code=404, detail="Device not found")

    reading_row = await pool.fetchrow(
        "SELECT * FROM sensor_readings WHERE box_id = $1 ORDER BY recorded_at DESC LIMIT 1", box_id
    )
    # Only the prediction that belongs to the latest reading. The margin covers one 3 s frame, whose
    # prediction is stored just after the reading; anything older means the AI gave no result.
    prediction_row = await pool.fetchrow(
        """
        SELECT prediction, confidence FROM ai_predictions
        WHERE box_id = $1 AND predicted_at >= $2::timestamptz - INTERVAL '5 seconds'
        ORDER BY predicted_at DESC LIMIT 1
        """,
        box_id, reading_row["recorded_at"],
    ) if reading_row and reading_row.get("recorded_at") else None

    alerts_summary = {"Critical": 0, "High": 0, "Warning": 0, "total": 0}
    try:
        sum_rows = await pool.fetch(
            """
            SELECT level, COUNT(*) AS cnt
            FROM alerts
            WHERE box_id = $1 AND status IN ('Active', 'Acknowledged', 'In progress')
            GROUP BY level
            """,
            box_id,
        )
        for sr in sum_rows:
            lvl = sr["level"]
            cnt = int(sr["cnt"])
            alerts_summary[lvl] = cnt
            alerts_summary["total"] += cnt
    except Exception:
        pass

    alerts_list = None
    if include_alerts:
        try:
            from routers.alerts import apply_live_offline_duration
            a_rows = await pool.fetch(
                """
                SELECT id, box_id, level, message, status, created_at,
                       to_char(created_at AT TIME ZONE 'Asia/Bangkok', 'HH24:MI:SS') AS time,
                       COALESCE(EXTRACT(EPOCH FROM (sla_deadline - NOW()))::int, 0) AS remaining_sla_seconds
                FROM alerts
                WHERE box_id = $1
                ORDER BY created_at DESC LIMIT 5
                """,
                box_id
            )
            now_utc_alerts = datetime.now(timezone.utc)
            dev_last_seen = device_row.get("last_seen")
            alerts_list = []
            for r in a_rows:
                d = dict(r)
                apply_live_offline_duration(d, device_last_seen=dev_last_seen, now_utc=now_utc_alerts)
                if d.get("created_at") is not None:
                    d["created_at"] = d["created_at"].isoformat() if hasattr(d["created_at"], "isoformat") else str(d["created_at"])
                alerts_list.append(d)
        except Exception:
            alerts_list = []

    history_list = None
    if include_history:
        try:
            range_map = {"15m": "15 minutes", "1h": "1 hour", "24h": "24 hours"}
            interval = range_map.get(include_history, "24 hours")
            h_rows = await pool.fetch(
                f"""
                SELECT to_char(recorded_at AT TIME ZONE 'Asia/Bangkok', 'HH24:MI') AS time,
                       tvoc, pm25
                FROM sensor_readings
                WHERE box_id = $1 AND recorded_at >= NOW() - INTERVAL '{interval}'
                ORDER BY recorded_at ASC
                """,
                box_id
            )
            history_list = [dict(r) for r in h_rows]
        except Exception:
            history_list = []

    devices_list = None
    if include_devices:
        try:
            devices_list = await get_devices()
        except Exception:
            devices_list = []

    last_seen_dt = device_row.get("last_seen")
    last_seen_iso = last_seen_dt.isoformat() if last_seen_dt else None
    last_seen_age_sec = round(
        (datetime.now(timezone.utc) - (last_seen_dt.replace(tzinfo=timezone.utc) if last_seen_dt.tzinfo is None else last_seen_dt)).total_seconds(),
        1
    ) if last_seen_dt else None

    is_device_online = bool(last_seen_age_sec is not None and last_seen_age_sec <= DEVICE_OFFLINE_THRESHOLD_SEC)
    live_status = "ONLINE" if is_device_online else "OFFLINE"

    recorded_at_dt = reading_row.get("recorded_at") if reading_row else None
    recorded_at_iso = recorded_at_dt.isoformat() if recorded_at_dt else None
    data_age_seconds = round(
        (datetime.now(timezone.utc) - (recorded_at_dt.replace(tzinfo=timezone.utc) if recorded_at_dt.tzinfo is None else recorded_at_dt)).total_seconds(),
        1
    ) if recorded_at_dt else None

    is_stale = (data_age_seconds is None) or (data_age_seconds > DEVICE_OFFLINE_THRESHOLD_SEC)

    try:
        fan_db_row = await pool.fetchrow("SELECT state FROM maintenance_state WHERE key = $1", f"fans:{box_id}")
        if fan_db_row and fan_db_row["state"]:
            fan_db_state = json.loads(fan_db_row["state"]) if isinstance(fan_db_row["state"], str) else dict(fan_db_row["state"])
            _box_fan_states[box_id] = clean_fan_state(fan_db_state)
    except Exception:
        pass

    fan_state = _box_fan_states.get(box_id, _box_fan_states["BOX-001"])
    open_session_started_at = None
    if pool:
        open_session_started_at = await pool.fetchval(
            "SELECT started_at FROM training_sessions WHERE box_id = $1 AND ended_at IS NULL "
            "ORDER BY started_at DESC LIMIT 1",
            box_id,
        )
    pm25_val = float(reading_row["pm25"]) if (reading_row and reading_row.get("pm25") is not None) else None
    # PM10 is only shown when the box measured it; it is not derived from PM2.5.
    pm10_val = _box_experiment_extras.get(box_id, {}).get("pm10")
    if pm10_val is None and reading_row and reading_row.get("pm10") is not None:
        pm10_val = float(reading_row["pm10"])

    result = {
        "box_id": device_row["box_id"],
        "status": live_status,
        "is_online": is_device_online,
        "is_stale": is_stale,
        "data_age_seconds": data_age_seconds,
        "recorded_at": recorded_at_iso,
        "last_seen": last_seen_iso,
        "last_seen_age_seconds": last_seen_age_sec,
        "firmware": device_row["firmware"],
        "model_version": device_row["model_ver"],
        "ai_model_loaded": is_loaded(),
        "environment": {
            "temp": float(reading_row["temp"]) if (reading_row and reading_row.get("temp") is not None) else None,
            "rh":   float(reading_row["rh"])   if (reading_row and reading_row.get("rh") is not None) else None,
            "pm25": pm25_val,
            "pm10": pm10_val,
            "tvoc": float(reading_row["tvoc"]) if (reading_row and reading_row.get("tvoc") is not None) else None,
            "eco2": float(reading_row["eco2"]) if (reading_row and reading_row.get("eco2") is not None) else None,
        } if reading_row else None,
        "fan": fan_state,
        "fans": fan_state,
        "sensors": {
            "mq2":     reading_row["mq2"]     if (reading_row and "mq2" in reading_row) else None,
            "mq3":     reading_row["mq3"]     if reading_row else None,
            "mq135":   reading_row["mq135"]   if reading_row else None,
            "mq8":     reading_row["mq8"]     if reading_row else None,
            "mics_co": reading_row["mics_co"] if reading_row else None,
            "no2":     reading_row["no2"]     if reading_row else None,
            "nh3":     reading_row["nh3"]     if reading_row else None,
        } if reading_row else None,
        "ai_detection": {
            "prediction": prediction_row["prediction"],
            "confidence": float(prediction_row["confidence"]),
        } if prediction_row else None,
        "aqi": _compute_pm25_aqi(pm25_val),
        "radar_points": _compute_radar_points(reading_row),
        "compound_distribution": _compute_compound_distribution(reading_row, prediction_row),
        "probe_statuses": _evaluate_probe_statuses(reading_row),
        "alerts_summary": alerts_summary,
        "experiment_alert_mute": get_experiment_mute_state(
            box_id,
            has_active_session=open_session_started_at is not None,
            session_started_at=open_session_started_at,
        ),
        "sensor_health": await _sensor_health(pool, box_id, reading_row),
    }

    if include_alerts:
        result["alerts"] = alerts_list
    if include_history:
        result["history"] = history_list
    if include_devices:
        result["devices"] = devices_list
    if include_maintenance:
        try:
            m_rows = await pool.fetch("SELECT key, state FROM maintenance_state WHERE key IN ('sensors', 'filter')")
            for mr in m_rows:
                raw = mr["state"]
                parsed = json.loads(raw) if isinstance(raw, str) else dict(raw)
                if mr["key"] == "sensors" and isinstance(parsed, dict):
                    _MAINTENANCE_STATE["sensors"].update(parsed)
                elif mr["key"] == "filter" and isinstance(parsed, dict):
                    _MAINTENANCE_STATE["filter"].update(parsed)
        except Exception:
            pass
        pm_stats = await fetch_filter_pm_stats(
            pool,
            box_id=box_id,
            replaced_date=_MAINTENANCE_STATE["filter"].get("replacedDate"),
        )
        runtime_hours = await fetch_sensor_runtime_hours(pool, box_id=box_id)
        result["maintenance"] = _calculate_maintenance_view(
            pm_stats=pm_stats,
            runtime_hours=runtime_hours,
        )

    _dashboard_cache[cache_key] = (now, result)
    return result


@router.get("/api/dashboard/history")
async def get_dashboard_history(box_id: str = "BOX-001", range: str = "1h"):
    pool = await get_pool()
    if not pool:
        raise database_unavailable("Dashboard history")
    range_map = {"15m": ("15 minutes", 60), "1h": ("1 hour", 60), "24h": ("24 hours", 300)}
    interval, bucket_sec = range_map.get(range, ("1 hour", 60))
    try:
        rows = await pool.fetch(
            f"""
            SELECT
                to_char(to_timestamp(floor(extract(epoch FROM recorded_at) / {bucket_sec}) * {bucket_sec}) AT TIME ZONE 'Asia/Bangkok', 'HH24:MI') AS time,
                to_timestamp(floor(extract(epoch FROM recorded_at) / {bucket_sec}) * {bucket_sec}) AS recorded_at,
                ROUND(AVG(tvoc)::numeric, 2)::float AS tvoc,
                ROUND(AVG(pm25)::numeric, 2)::float AS pm25
            FROM sensor_readings
            WHERE box_id = $1 AND recorded_at >= NOW() - INTERVAL '{interval}'
            GROUP BY 1, 2
            ORDER BY 2 ASC
            """,
            box_id,
        )
    except Exception as e:
        raise database_unavailable("Dashboard history", e)
    return [
        {
            "time": r["time"],
            "recorded_at": r["recorded_at"].isoformat() if r["recorded_at"] else None,
            "tvoc": r["tvoc"],
            "pm25": r["pm25"],
        }
        for r in rows
    ]
