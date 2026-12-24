"""Sensor health / fiberglass paint-arrestor filter maintenance view model.

Replaces the legacy hardcoded `age: 95` / Carbon Scrubber mock with real
fiberglass Paint Arrestor tracking based on:
1. Actual replacement date (`replacedDate`) & configurable lifespan (days)
2. Real cumulative PM2.5 / PM10 loading & breakthrough detection from PMS5003
   readings in PostgreSQL (`sensor_readings`)
3. Optional Differential Pressure (ΔP, Pa) slot for future SDP810 / XGZP6897D
"""
from datetime import date, datetime, timezone
import time
from typing import Any, Dict, Optional

from core.state import SENSOR_SPECS, _MAINTENANCE_STATE

DEFAULT_FIBERGLASS_LIFESPAN_DAYS = 60
DEFAULT_PM_BUDGET_UG_M3_H = 12000.0  # e.g. 200 ug/m3 avg * 60 spray hours
DEFAULT_DP_BASELINE_PA = 30.0
DEFAULT_DP_WARN_PA = 150.0
DEFAULT_DP_CRIT_PA = 250.0
BREAKTHROUGH_PM25_THRESHOLD = 35.0
BREAKTHROUGH_MIN_SAMPLES = 20


def _parse_iso_date(val: Optional[str]) -> Optional[date]:
    if not val or not isinstance(val, str):
        return None
    try:
        return date.fromisoformat(val.strip()[:10])
    except ValueError:
        return None


async def fetch_sensor_runtime_hours(
    pool,
    box_id: str = "BOX-001",
) -> Dict[str, float]:
    """Fetch real cumulative online hours per sensor from `sensor_runtime`."""
    if not pool:
        return {}
    try:
        rows = await pool.fetch(
            "SELECT sensor_id, online_seconds FROM sensor_runtime WHERE box_id = $1",
            box_id,
        )
        return {
            str(r["sensor_id"]).lower(): round(float(r["online_seconds"] or 0) / 3600.0, 1)
            for r in rows
            if r["sensor_id"]
        }
    except Exception as e:
        print(f"[Sensor Runtime Fetch Error] {e}")
        return {}


async def fetch_filter_pm_stats(
    pool,
    box_id: str = "BOX-001",
    replaced_date: Optional[str] = None,
) -> Optional[Dict[str, Any]]:
    """Query real PMS5003 PM2.5/PM10 exposure since the last filter replacement.

    Returns None when DB is unavailable or no replacement date is recorded.
    """
    if not pool:
        return None
    since_date = _parse_iso_date(replaced_date)
    if since_date is None:
        return None

    since_ts = datetime(
        since_date.year, since_date.month, since_date.day, tzinfo=timezone.utc
    )
    try:
        row = await pool.fetchrow(
            """
            SELECT
                COUNT(*) FILTER (WHERE pm25 IS NOT NULL AND pm25 >= 0)::int AS sample_count,
                COUNT(DISTINCT date_trunc('minute', recorded_at)) FILTER (WHERE pm25 IS NOT NULL AND pm25 >= 0)::int AS active_minutes,
                AVG(pm25) FILTER (WHERE pm25 IS NOT NULL AND pm25 >= 0)::float AS avg_pm25,
                MAX(pm25) FILTER (WHERE pm25 IS NOT NULL AND pm25 >= 0)::float AS max_pm25,
                AVG(pm10) FILTER (WHERE pm10 IS NOT NULL AND pm10 >= 0)::float AS avg_pm10,
                COUNT(*) FILTER (WHERE pm25 >= $3)::int AS elevated_samples,
                AVG(pm25) FILTER (
                    WHERE pm25 IS NOT NULL AND pm25 >= 0
                      AND recorded_at >= NOW() - INTERVAL '24 hours'
                )::float AS recent_24h_pm25,
                COUNT(*) FILTER (
                    WHERE pm25 IS NOT NULL AND pm25 >= 0
                      AND recorded_at >= NOW() - INTERVAL '24 hours'
                )::int AS recent_24h_samples
            FROM sensor_readings
            WHERE box_id = $1 AND recorded_at >= $2
            """,
            box_id,
            since_ts,
            BREAKTHROUGH_PM25_THRESHOLD,
        )
        if not row or not row["sample_count"]:
            return {
                "sample_count": 0,
                "active_hours": 0.0,
                "avg_pm25": None,
                "max_pm25": None,
                "avg_pm10": None,
                "elevated_samples": 0,
                "recent_24h_pm25": None,
                "recent_24h_samples": 0,
                "cumulative_pm25_ug_m3_h": 0.0,
            }
        active_hours = round((row["active_minutes"] or 0) / 60.0, 2)
        avg_pm25 = round(float(row["avg_pm25"]), 1) if row["avg_pm25"] is not None else None
        max_pm25 = round(float(row["max_pm25"]), 1) if row["max_pm25"] is not None else None
        avg_pm10 = round(float(row["avg_pm10"]), 1) if row["avg_pm10"] is not None else None
        recent_24h_pm25 = (
            round(float(row["recent_24h_pm25"]), 1)
            if row["recent_24h_pm25"] is not None
            else None
        )
        cumulative_pm25 = (
            round(avg_pm25 * active_hours, 1) if avg_pm25 is not None else 0.0
        )
        return {
            "sample_count": int(row["sample_count"]),
            "active_hours": active_hours,
            "avg_pm25": avg_pm25,
            "max_pm25": max_pm25,
            "avg_pm10": avg_pm10,
            "elevated_samples": int(row["elevated_samples"] or 0),
            "recent_24h_pm25": recent_24h_pm25,
            "recent_24h_samples": int(row["recent_24h_samples"] or 0),
            "cumulative_pm25_ug_m3_h": cumulative_pm25,
        }
    except Exception as e:
        print(f"[Filter PM Stats Error] {e}")
        return None


def compute_fiberglass_filter_health(
    filter_state: Dict[str, Any],
    *,
    pm_stats: Optional[Dict[str, Any]] = None,
    dp_pa: Optional[float] = None,
    today: Optional[date] = None,
) -> Dict[str, Any]:
    """Compute real fiberglass paint-arrestor filter health without mock defaults."""
    lifespan_days = max(1, int(filter_state.get("lifespan_days") or DEFAULT_FIBERGLASS_LIFESPAN_DAYS))
    pm_budget = max(100.0, float(filter_state.get("pm_budget_ug_m3_h") or DEFAULT_PM_BUDGET_UG_M3_H))
    dp_warn = float(filter_state.get("dp_warn_pa") or DEFAULT_DP_WARN_PA)
    dp_crit = float(filter_state.get("dp_crit_pa") or DEFAULT_DP_CRIT_PA)
    replaced_str = filter_state.get("replacedDate")
    replaced_dt = _parse_iso_date(replaced_str)

    ref_today = today or datetime.now(timezone.utc).date()
    age_days: Optional[int] = None
    if replaced_dt is not None:
        age_days = max(0, (ref_today - replaced_dt).days)
    # No fallback to filter_state["age"]: without replacedDate it is only the migration 003 sample value.

    if age_days is None and dp_pa is None:
        return {
            "type": "fiberglass_paint_arrestor",
            "configured": False,
            "hi": None,
            "rul": None,
            "age": None,
            "lifespan": lifespan_days,
            "replacedDate": None,
            "status": "UNCONFIGURED",
            "limiting_factor": None,
            "data_source": "UNCONFIGURED_NO_REPLACEMENT_DATE",
            "calendar_hi": None,
            "pm_load_hi": None,
            "dp_pa": None,
            "dp_hi": None,
            "dp_warn_pa": dp_warn,
            "dp_crit_pa": dp_crit,
            "pm_budget_ug_m3_h": pm_budget,
            "pm_stats": pm_stats,
            "breakthrough_detected": False,
        }

    candidates = []
    calendar_hi: Optional[float] = None
    if age_days is not None:
        calendar_hi = max(0.0, (1.0 - (age_days / lifespan_days)) * 100.0)
        candidates.append(("calendar", calendar_hi))

    pm_load_hi: Optional[float] = None
    breakthrough_detected = False
    has_pm_data = bool(pm_stats and (pm_stats.get("sample_count") or 0) > 0)
    if has_pm_data:
        cum_pm = float(pm_stats.get("cumulative_pm25_ug_m3_h") or 0.0)
        pm_load_hi = max(0.0, (1.0 - (cum_pm / pm_budget)) * 100.0)
        candidates.append(("pm_loading", pm_load_hi))
        recent_pm = pm_stats.get("recent_24h_pm25")
        recent_n = int(pm_stats.get("recent_24h_samples") or 0)
        if (
            recent_pm is not None
            and recent_pm >= BREAKTHROUGH_PM25_THRESHOLD
            and recent_n >= BREAKTHROUGH_MIN_SAMPLES
        ):
            breakthrough_detected = True

    dp_hi: Optional[float] = None
    if dp_pa is not None:
        span = max(1.0, dp_crit - DEFAULT_DP_BASELINE_PA)
        dp_hi = max(0.0, min(100.0, (1.0 - (max(0.0, float(dp_pa) - DEFAULT_DP_BASELINE_PA) / span)) * 100.0))
        candidates.append(("dp_sensor", dp_hi))

    limiting_factor, raw_hi = min(candidates, key=lambda item: item[1])
    hi_val = round(raw_hi)

    # Estimate RUL (days) conservatively from calendar + PM degradation rate
    crit_hi = 20
    if hi_val <= crit_hi:
        rul_days = 0
    elif age_days is not None and age_days > 0 and hi_val < 100:
        daily_drop = (100.0 - hi_val) / age_days
        rul_days = max(0, round((hi_val - crit_hi) / daily_drop)) if daily_drop > 0 else max(0, lifespan_days - age_days)
    elif age_days is not None:
        rul_days = max(0, lifespan_days - age_days)
    else:
        rul_days = None

    if breakthrough_detected or hi_val <= crit_hi:
        status_val = "CRITICAL"
    elif hi_val <= 40:
        status_val = "WARNING"
    else:
        status_val = "OK"

    if dp_pa is not None and has_pm_data:
        data_source = "REAL_DP_PM_AND_CALENDAR"
    elif dp_pa is not None:
        data_source = "REAL_DP_AND_CALENDAR"
    elif has_pm_data:
        data_source = "REAL_PM_AND_CALENDAR"
    else:
        data_source = "CALENDAR_ONLY"

    return {
        "type": "fiberglass_paint_arrestor",
        "configured": True,
        "hi": hi_val,
        "rul": rul_days,
        "age": age_days,
        "lifespan": lifespan_days,
        "replacedDate": replaced_str,
        "status": status_val,
        "limiting_factor": limiting_factor,
        "data_source": data_source,
        "calendar_hi": round(calendar_hi, 1) if calendar_hi is not None else None,
        "pm_load_hi": round(pm_load_hi, 1) if pm_load_hi is not None else None,
        "dp_pa": round(float(dp_pa), 1) if dp_pa is not None else None,
        "dp_hi": round(dp_hi, 1) if dp_hi is not None else None,
        "dp_warn_pa": dp_warn,
        "dp_crit_pa": dp_crit,
        "pm_budget_ug_m3_h": pm_budget,
        "pm_stats": pm_stats,
        "breakthrough_detected": breakthrough_detected,
    }


def _calculate_maintenance_view(
    *,
    pm_stats: Optional[Dict[str, Any]] = None,
    dp_pa: Optional[float] = None,
    runtime_hours: Optional[Dict[str, float]] = None,
    today: Optional[date] = None,
):
    ref_today = today or datetime.now(timezone.utc).date()
    rt_map = runtime_hours or {}
    sensor_list = []
    for sid, meta in SENSOR_SPECS.items():
        st = _MAINTENANCE_STATE["sensors"].get(sid, {})
        # Map sensor_runtime keys (e.g. 'mics_co'/'mics', 'pms5003'/'pms')
        rt_h = rt_map.get(sid)
        if rt_h is None and sid == "pms":
            rt_h = rt_map.get("pms5003")
        if rt_h is None and sid == "mics":
            rt_h = rt_map.get("mics6814") or rt_map.get("mics_co")

        # Stored "age" is only ever the migration 003 sample value; real age comes from runtime hours.
        age_days: Optional[float] = round(rt_h / 24.0, 1) if rt_h is not None else None

        # A real calibration always writes lastCalDate. Without it, drift/noise/lastCalDaysAgo are
        # the migration 003 sample values, so report the sensor as not calibrated.
        last_cal_dt = _parse_iso_date(st.get("lastCalDate"))
        last_cal_days: Optional[int] = None
        drift = None
        noise = None
        if last_cal_dt is not None:
            last_cal_days = max(0, (ref_today - last_cal_dt).days)
            drift = st.get("drift") if isinstance(st.get("drift"), (int, float)) else None
            noise = st.get("noise") if isinstance(st.get("noise"), (int, float)) else None

        if age_days is not None or drift is not None or last_cal_days is not None:
            age_factor = max(0.0, 1.0 - ((age_days or 0.0) / meta["lifespan"]))
            drift_factor = max(0.0, 1.0 - ((drift or 0.0) / 0.40))
            noise_factor = max(0.0, 1.0 - ((noise or 0.0) / 0.25))
            hi: Optional[int] = round((0.40 * age_factor + 0.35 * drift_factor + 0.25 * noise_factor) * 100)
            degrad_rate = (100.0 - hi) / max(age_days or 1.0, 1.0)
            if hi <= meta["critHI"]:
                rul: Optional[int] = 0
            elif degrad_rate > 0:
                rul = max(0, round((hi - meta["critHI"]) / degrad_rate))
            else:
                rul = max(0, round(meta["lifespan"] - (age_days or 0.0)))
            trend = [max(meta["critHI"] - 5, round(hi + (29 - d) * (degrad_rate * 0.8), 1)) for d in range(30)]
        else:
            hi = None
            rul = None
            trend = []

        cal_overdue = bool(last_cal_days is not None and last_cal_days >= meta["calInterval"])
        next_cal_days = max(0, meta["calInterval"] - last_cal_days) if last_cal_days is not None else None

        sensor_list.append({
            "id": sid,
            "label": meta["label"],
            "type": meta["type"],
            "pin": meta["pin"],
            "measurands": meta["measurands"],
            "lifespan": meta["lifespan"],
            "warnHI": meta["warnHI"],
            "critHI": meta["critHI"],
            "calInterval": meta["calInterval"],
            "notes": meta["notes"],
            "color": meta["color"],
            "age": age_days,
            "runtimeHours": rt_h,
            "drift": drift,
            "noise": noise,
            "hi": hi,
            "rul": rul,
            "calibrated": last_cal_days is not None,
            "lastCalDate": st.get("lastCalDate"),
            "lastCalDaysAgo": last_cal_days,
            "lastCalibratedBy": st.get("lastCalibratedBy"),
            "lastStandard": st.get("lastStandard"),
            "nextCalDays": next_cal_days,
            "lastCal": f"{last_cal_days} วันที่แล้ว" if last_cal_days is not None else None,
            "nextCal": f"ในอีก {next_cal_days} วัน" if next_cal_days is not None else None,
            "calOverdue": cal_overdue,
            "trend": trend,
        })

    fg = compute_fiberglass_filter_health(
        _MAINTENANCE_STATE["filter"],
        pm_stats=pm_stats,
        dp_pa=dp_pa,
    )

    # Legacy component keys kept for API contract compatibility; carbon & UV are not
    # installed in the real fiberglass paint-arrestor spray booth (CORE_SPEC §1).
    not_installed = lambda lifespan: {
        "hi": None,
        "rul": None,
        "age": None,
        "lifespan": lifespan,
        "status": "NOT_INSTALLED",
        "installed": False,
    }
    hepa_compat = {
        "hi": fg["hi"],
        "rul": fg["rul"],
        "age": fg["age"],
        "lifespan": fg["lifespan"],
        "status": fg["status"],
        "installed": True,
    }
    carbon_compat = not_installed(120)
    uv_compat = not_installed(365)

    return {
        "sensors": sensor_list,
        "filter": {
            "type": fg["type"],
            "configured": fg["configured"],
            "hi": fg["hi"],
            "rul": fg["rul"],
            "age": fg["age"],
            "lifespan": fg["lifespan"],
            "replacedDate": fg["replacedDate"],
            "status": fg["status"],
            "limiting_factor": fg["limiting_factor"],
            "data_source": fg["data_source"],
            "calendar_hi": fg["calendar_hi"],
            "pm_load_hi": fg["pm_load_hi"],
            "dp_pa": fg["dp_pa"],
            "dp_hi": fg["dp_hi"],
            "dp_warn_pa": fg["dp_warn_pa"],
            "dp_crit_pa": fg["dp_crit_pa"],
            "pm_budget_ug_m3_h": fg["pm_budget_ug_m3_h"],
            "pm_stats": fg["pm_stats"],
            "breakthrough_detected": fg["breakthrough_detected"],
            "replaceBy": f"{fg['rul']} วัน" if fg["rul"] is not None else None,
            "fiberglass": fg,
            "hepa": hepa_compat,
            "carbon": carbon_compat,
            "uv": uv_compat,
            "components": {
                "fiberglass": fg,
                "hepa": hepa_compat,
                "carbon": carbon_compat,
                "uv": uv_compat,
            },
        },
        "lastUpdate": time.strftime("%Y-%m-%d %H:%M:%S"),
        "systemUptime": 847,
    }
