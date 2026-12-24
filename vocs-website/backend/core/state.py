"""Process-wide mutable state (dev in-memory stores, caches, OTA grace and experiment alert mute).

Moved verbatim from main.py (2026-12-20 refactor); behaviour unchanged.
"""
import time
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from pydantic import BaseModel
from typing import Optional
from core.config import EXPERIMENT_POST_SESSION_PURGE_GRACE_SEC, EXPERIMENT_SESSION_MUTE_MAX_SEC, OTA_OFFLINE_GRACE_SEC

# In-memory store fallback for development mode when PostgreSQL is offline
_in_memory_users = {
    "admin": {
        "id": 1,
        "username": "admin",
        "password_hash": "$2b$12$WoDG4UlxI6omdpTV7l5xC.qJfMvMsYT6Es1BtEkPNqS63lHgzWBnK",  # admin1234
        "full_name": "System Administrator",
        "role": "admin",
        "site": "Main Plant",
        "assigned_boxes": [],
        "is_active": True,
        "created_at": "2026-10-27T00:00:00Z",
        "last_login": None,
    },
    "engineer": {
        "id": 2,
        "username": "engineer",
        "password_hash": "$2b$12$sS1jxeFZ7n6u3HaVtIUacOScRkxtJZ63axRqJQIUjMlR9SQ8ZBbMW",  # engineer1234
        "full_name": "Process & Calibration Engineer",
        "role": "engineer",
        "site": "Main Plant",
        "assigned_boxes": ["BOX-001", "BOX-002"],
        "is_active": True,
        "created_at": "2026-10-27T00:00:00Z",
        "last_login": None,
    },
    "operator": {
        "id": 3,
        "username": "operator",
        "password_hash": "$2b$12$Y1svQYToU76q3bvCHIzTs.e8E.W6sHlJKEtSLGKPazaC49O3iqWn.",  # operator1234
        "full_name": "Line Operator",
        "role": "operator",
        "site": "Main Plant",
        "assigned_boxes": ["BOX-001", "BOX-002"],
        "is_active": True,
        "created_at": "2026-10-27T00:00:00Z",
        "last_login": None,
    },
    "viewer": {
        "id": 4,
        "username": "viewer",
        "password_hash": "$2b$12$raq1OVWhneyYEZXDvkdKm.KOaRmXUlbs8goGZgg7d4A0/redlZ0Q.",  # viewer1234
        "full_name": "Safety & Compliance Auditor",
        "role": "viewer",
        "site": "Main Plant",
        "assigned_boxes": ["BOX-001", "BOX-002"],
        "is_active": True,
        "created_at": "2026-10-27T00:00:00Z",
        "last_login": None,
    },
}
_in_memory_audit_events = []
_in_memory_export_audits = []
_in_memory_line_subscribers = [
    {
        "id": 1,
        "line_user_id": "U_demo_engineer_01",
        "box_id": "BOX-001",
        "display_name": "Somchai (Lead Engineer)",
        "is_active": True,
        "created_at": "03/11/2026 10:00"
    },
    {
        "id": 2,
        "line_user_id": "U_demo_safety_officer",
        "box_id": "BOX-001",
        "display_name": "Wichai (Safety Officer)",
        "is_active": True,
        "created_at": "03/11/2026 11:30"
    }
]
_in_memory_alerts = [
    {
        "id": 1,
        "box_id": "BOX-001",
        "level": "High",
        "message": "High TVOC detected (285 ppb) — เกินเกณฑ์ควบคุมความปลอดภัย",
        "status": "Active",
        "sla_deadline": (datetime.now(timezone.utc) + timedelta(minutes=5)).isoformat(),
        "remaining_sla_seconds": 300,
        "is_sla_breached": False,
        "escalated": False,
        "source_screen": "Sensor Stream",
        "acknowledged_at": None,
        "acknowledged_by": None,
        "acknowledged_role": None,
        "in_progress_at": None,
        "in_progress_by": None,
        "resolved_at": None,
        "resolved_by": None,
        "resolution_note": None,
        "evidence_url": None,
        "verified_at": None,
        "verified_by": None,
        "verification_note": None,
        "created_at": datetime.now(timezone.utc).isoformat(),
        "time": datetime.now(timezone.utc).strftime("%H:%M:%S")
    },
    {
        "id": 2,
        "box_id": "BOX-001",
        "level": "Warning",
        "message": "PM2.5 สูงกว่าเกณฑ์ปกติ (42.0 ug/m3)",
        "status": "Active",
        "sla_deadline": (datetime.now(timezone.utc) + timedelta(minutes=10)).isoformat(),
        "remaining_sla_seconds": 600,
        "is_sla_breached": False,
        "escalated": False,
        "source_screen": "Sensor Stream",
        "acknowledged_at": None,
        "acknowledged_by": None,
        "acknowledged_role": None,
        "in_progress_at": None,
        "in_progress_by": None,
        "resolved_at": None,
        "resolved_by": None,
        "resolution_note": None,
        "evidence_url": None,
        "verified_at": None,
        "verified_by": None,
        "verification_note": None,
        "created_at": datetime.now(timezone.utc).isoformat(),
        "time": datetime.now(timezone.utc).strftime("%H:%M:%S")
    }
]
_in_memory_work_orders = []


_OTA_GRACE_UNTIL: dict[str, float] = {}


def mark_ota_in_progress(box_id: Optional[str] = None, duration_sec: float = OTA_OFFLINE_GRACE_SEC) -> None:
    """Suppress false offline alerts while an ESP32 node is downloading, flashing, and rebooting for OTA."""
    key = (box_id or "*").strip() or "*"
    _OTA_GRACE_UNTIL[key] = time.time() + max(30.0, float(duration_sec))


def clear_ota_in_progress(box_id: Optional[str] = None) -> None:
    if box_id:
        _OTA_GRACE_UNTIL.pop(box_id.strip(), None)
    _OTA_GRACE_UNTIL.pop("*", None)


def is_ota_in_progress(box_id: str) -> bool:
    now = time.time()
    if now < _OTA_GRACE_UNTIL.get("*", 0.0):
        return True
    return now < _OTA_GRACE_UNTIL.get(box_id, 0.0)


# ─── Experiment / Lab Mode Alert Suppression (Mute Alerts & LINE/Email during Data Collection) ───
_EXPERIMENT_MUTE_UNTIL: dict[str, float] = {}
_EXPERIMENT_MUTE_REASON: dict[str, str] = {}


def set_experiment_alert_mute(
    box_id: str,
    muted: bool,
    duration_sec: float = 900.0,
    reason: str = "Data Collection / Auto-Test",
) -> dict:
    key = (box_id or "BOX-001").strip() or "BOX-001"
    if muted:
        clamped = max(30.0, min(float(duration_sec or 900.0), 7200.0))
        _EXPERIMENT_MUTE_UNTIL[key] = time.time() + clamped
        _EXPERIMENT_MUTE_REASON[key] = (reason or "Data Collection / Auto-Test").strip()[:120]
    else:
        _EXPERIMENT_MUTE_UNTIL.pop(key, None)
        _EXPERIMENT_MUTE_REASON.pop(key, None)
    return get_experiment_mute_state(key)


def _session_age_sec(session_started_at) -> Optional[float]:
    if not isinstance(session_started_at, datetime):
        return None
    return time.time() - session_started_at.timestamp()


def is_session_mute_expired(session_started_at) -> bool:
    """An open session silences alerts for EXPERIMENT_SESSION_MUTE_MAX_SEC at most.

    A session someone forgot to stop (sessions #1/#2 stayed open for days) must never keep the
    factory's safety alerts silent: after the limit, alerts fire again while data keeps recording.
    """
    age = _session_age_sec(session_started_at)
    return age is not None and age > EXPERIMENT_SESSION_MUTE_MAX_SEC


def is_experiment_alert_muted(box_id: str, has_active_session: bool = False, session_started_at=None) -> bool:
    if has_active_session and not is_session_mute_expired(session_started_at):
        return True
    key = (box_id or "BOX-001").strip() or "BOX-001"
    return time.time() < _EXPERIMENT_MUTE_UNTIL.get(key, 0.0)


def get_experiment_mute_state(box_id: str, has_active_session: bool = False, session_started_at=None) -> dict:
    key = (box_id or "BOX-001").strip() or "BOX-001"
    remaining = max(0, int(round(_EXPERIMENT_MUTE_UNTIL.get(key, 0.0) - time.time())))
    stale = bool(has_active_session and is_session_mute_expired(session_started_at))
    session_mute = bool(has_active_session and not stale)
    muted = bool(session_mute or remaining > 0)
    reason = _EXPERIMENT_MUTE_REASON.get(key) or ("Active Training Session" if session_mute else "")
    age = _session_age_sec(session_started_at) if has_active_session else None
    return {
        "box_id": key,
        "muted": muted,
        "remaining_sec": remaining,
        "reason": reason if muted else "",
        # An open session older than the mute limit: alerts are live again, the UI should warn.
        "stale_session": stale,
        "session_age_sec": int(age) if age is not None else None,
    }


def _on_training_session_state_change(box_id: str, active: bool, reason: str = "") -> None:
    if active:
        set_experiment_alert_mute(box_id, True, EXPERIMENT_SESSION_MUTE_MAX_SEC, reason or "Active Training Session")
    elif (reason or "").strip().upper().endswith(("AMBIENT", "CLEAN", "CLEAN_AIR")):
        # A clean-air run puts no vapour in the box, so there is nothing to purge: restore alerts now.
        set_experiment_alert_mute(box_id, False)
    else:
        # Keep alerts muted briefly during post-session purge unless explicitly cleared when clean
        set_experiment_alert_mute(
            box_id,
            True,
            EXPERIMENT_POST_SESSION_PURGE_GRACE_SEC,
            reason or "Post-Session Purge Grace",
        )


class ExperimentAlertMuteBody(BaseModel):
    box_id: str = "BOX-001"
    muted: bool = True
    duration_sec: Optional[int] = 900
    reason: Optional[str] = "Data Collection / Auto-Test"

# ------------------------------------------------------------------
# SECURITY HEADERS & OPERATIONAL METRICS MIDDLEWARE (Phase 4)
# ------------------------------------------------------------------
_APP_START_TIME = time.time()
_METRICS = {
    "total_requests": 0,
    "total_errors": 0,
    "ingest_requests": 0,
    "total_latency_ms": 0.0,
}

_in_memory_device_commands: list[dict] = []


# สถานะช่องพัดลมและข้อมูลเสริมสำหรับการทดลอง (2 ตัว)
_box_fan_states: dict = {
    "BOX-001": {
        "fan2": False,       # พัดลมตัวที่ 2 (IN2 - GPIO 26): Chamber 2 เป่าออก
        "fan3": False,       # พัดลมตัวที่ 3 (IN3 - GPIO 4): Chamber 2 ดูดเข้า
        "fan2_pin": 26,
        "fan3_pin": 4,
        "auto_mode": False,
        "active_low": True,
        "preset": "STAGE1_BASELINE_OFF",
        "apply_pending": False,
        "command_id": None,
        "updated_at": None,
    }
}


def clean_fan_state(state: dict) -> dict:
    """Drop the removed Chamber 1 fan from a state stored before 2026-12-23."""
    return {k: v for k, v in state.items() if k not in ("fan1", "fan1_pin")}


_box_experiment_extras: dict = {
    "BOX-001": {
        "pm10": None,
    }
}

_dashboard_cache = {}


# เก็บเวลาล่าสุดที่ยิง alert แต่ละประเภทเพื่อทำ Cooldown
_last_alert_time: dict = {}
# (box_id, field, เงื่อนไข) -> (เวลาเริ่มเข้าเงื่อนไข, เวลาเฟรมล่าสุด) สำหรับ duration ของ alert
_alert_condition_since: dict = {}
_alcohol_confirmations: dict = defaultdict(int)



# ==================================================================
# MAINTENANCE & SENSOR HEALTH (IEEE Predictive Maintenance Engine)
# ==================================================================
_MAINTENANCE_STATE = {
    "sensors": {
        sid: {
            "age": None,
            "drift": None,
            "noise": None,
            "lastCalDaysAgo": None,
            "lastCalDate": None,
            "lastCalibratedBy": None,
            "lastStandard": None,
        }
        for sid in ("mq2", "mq3", "mq8", "mq135", "ccs811", "mics", "pms", "dht22")
    },
    "filter": {
        "type": "fiberglass_paint_arrestor",
        "age": None,
        "replacedDate": None,
        "lifespan_days": 60,
        "pm_budget_ug_m3_h": 12000.0,
        "dp_warn_pa": 150.0,
        "dp_crit_pa": 250.0,
    },
}

SENSOR_SPECS = {
    "mq2":    {"label": "MQ-2", "type": "Gas (MOS)", "pin": "GPIO 33", "lifespan": 730, "warnHI": 60, "critHI": 40, "calInterval": 90, "color": "#d97706", "measurands": ["Smoke", "LPG", "Methane"], "notes": "Drift ~5-8% per month due to tin-oxide oxidation"},
    "mq3":    {"label": "MQ-3", "type": "Gas (MOS)", "pin": "GPIO 36", "lifespan": 730, "warnHI": 60, "critHI": 40, "calInterval": 90, "color": "#16a34a", "measurands": ["Alcohol", "Benzene", "Thinner"], "notes": "Sensitive to humidity - accelerated drift in high RH"},
    "mq8":    {"label": "MQ-8", "type": "Gas (MOS)", "pin": "GPIO 34", "lifespan": 730, "warnHI": 60, "critHI": 40, "calInterval": 90, "color": "#ea580c", "measurands": ["Hydrogen (H2)", "Flammable Gas"], "notes": "High sensitivity to H2 - cross-sensitive to LPG"},
    "mq135":  {"label": "MQ-135", "type": "Gas (MOS)", "pin": "GPIO 39", "lifespan": 730, "warnHI": 60, "critHI": 40, "calInterval": 90, "color": "#dc2626", "measurands": ["NH3", "Benzene", "Smoke", "CO2"], "notes": "Broad cross-sensitivity - quarterly baseline recalibration needed"},
    "ccs811": {"label": "CCS811", "type": "MEMS (I2C)", "pin": "I2C Bus1", "lifespan": 1460, "warnHI": 70, "critHI": 50, "calInterval": 180, "color": "#7c3aed", "measurands": ["TVOC (ppb)", "eCO2 (ppm)"], "notes": "Requires 48h burn-in when new. Baseline auto-corrects over 24h cycles"},
    "mics":   {"label": "MiCS-6814", "type": "Multi-MEMS", "pin": "ADS1115", "lifespan": 1095, "warnHI": 65, "critHI": 45, "calInterval": 120, "color": "#db2777", "measurands": ["CO (mV)", "NO2 (mV)", "NH3 (mV)"], "notes": "3 independent sensing elements - each degrades at different rates"},
    "pms":    {"label": "PMS5003", "type": "Laser Particle", "pin": "UART2", "lifespan": 1095, "warnHI": 65, "critHI": 45, "calInterval": 365, "color": "#0284c7", "measurands": ["PM1.0", "PM2.5", "PM10 (ug/m3)"], "notes": "Laser + fan degradation. Fan dust accumulation is primary failure mode"},
    "dht22":  {"label": "DHT22", "type": "Capacitive", "pin": "GPIO 27", "lifespan": 2920, "warnHI": 75, "critHI": 55, "calInterval": 365, "color": "#475569", "measurands": ["Temperature (C)", "Humidity (%RH)"], "notes": "Most reliable sensor - minimal drift. Annual verification recommended"},
}
