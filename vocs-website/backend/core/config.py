"""Environment settings, thresholds and the persisted system-config state.

Moved verbatim from main.py (2026-12-20 refactor); behaviour unchanged.
"""
import os
from collections import defaultdict
from line_adapter import configure_line_runtime_getter
from typing import Optional

# ==================================================================
# Phase W1: Authentication, RBAC & Security Policy Configuration
# ==================================================================
JWT_SECRET_KEY = os.getenv("JWT_SECRET_KEY", "voc-dev-secret-key-change-in-production")
JWT_ALGORITHM = os.getenv("JWT_ALGORITHM", "HS256")
ACCESS_TOKEN_EXPIRE_MINUTES = int(os.getenv("ACCESS_TOKEN_EXPIRE_MINUTES", "480"))
DEFAULT_DEVICE_TOKEN = os.getenv("DEFAULT_DEVICE_TOKEN", "voc-device-box001-secret-token")
ENVIRONMENT = os.getenv("ENVIRONMENT", "development").lower()
IS_PRODUCTION = ENVIRONMENT == "production"
DEVICE_OFFLINE_THRESHOLD_SEC = 45.0  # Threshold in seconds to classify a hardware box as OFFLINE
KIOSK_EMERGENCY_PIN = os.getenv("KIOSK_EMERGENCY_PIN", "1234")
_KIOSK_PIN_FAILURES: dict[str, list[float]] = defaultdict(list)
_KIOSK_PIN_MAX_ATTEMPTS = 5
_KIOSK_PIN_WINDOW_SEC = 60.0


# ==================================================================
# THRESHOLDS & PERSISTENT SYSTEM CONFIGURATION (แก้ไขและจำค่าถาวรใน DB)
# ==================================================================
THRESHOLDS = {
    "tvoc":  {"warn": 220,  "critical": 660,  "duration": 15, "hyst": 20},   # ppb (CCS811 — UBA/WHO IAQ Level 2->3 / Level 4)
    "pm25":  {"warn": 37.5, "critical": 75,   "duration": 10, "hyst": 5},    # ug/m3 (PMS5003 — Thailand PCD 24-hr standard)
    "eco2":  {"warn": 1000, "critical": 2000, "duration": 20, "hyst": 100},  # ppm (CCS811 — ASHRAE 62.1 IAQ)
    "mq3":   {"warn": 1000, "critical": 1700, "duration": 15, "hyst": 50},   # ADC (Hanwei MQ-3, RL=8.0k||25k, Rs/R0=0.35/0.15)
    "mq135": {"warn": 900,  "critical": 1450, "duration": 15, "hyst": 50},   # ADC (Hanwei MQ-135, RL=0.98k||25k, Rs/R0=0.40/0.20)
    "mq2":   {"warn": 1050, "critical": 1650, "duration": 10, "hyst": 50},   # ADC (Hanwei MQ-2, RL=0.99k||25k, Rs/R0=0.30/0.15)
    "mq8":   {"warn": 1350, "critical": 2000, "duration": 15, "hyst": 40},   # ADC (Hanwei MQ-8, RL=0.98k||25k, Rs/R0=0.50/0.25)
    "mics":  {"warn": 2250, "critical": 1600, "duration": 15, "hyst": 50},   # mV (MiCS-6814 CO RED 100k PU, Active-Low: Rs/R0=0.25/0.10)
    "no2":   {"warn": 2750, "critical": 2980, "duration": 15, "hyst": 40},   # mV (MiCS-6814 NO2 OX 10k PU, Active-High: Rs/R0=2.0/4.0)
    "nh3":   {"warn": 1000, "critical": 520,  "duration": 15, "hyst": 40},   # mV (MiCS-6814 NH3 100k PU, Active-Low: Rs/R0=0.35/0.15)
}

_SYSTEM_CONFIG_STATE: dict = {
    "thresholds": {
        "mq3":   {"name": "1. MQ-3 (GPIO 36)",        "sub": "Alcohol & Solvent",            "warn": 1000, "crit": 1700, "duration": 15, "hyst": 50,  "unit": "ADC"},
        "mq135": {"name": "2. MQ-135 (GPIO 39)",      "sub": "Ammonia & VOC Air",            "warn": 900,  "crit": 1450, "duration": 15, "hyst": 50,  "unit": "ADC"},
        "mq2":   {"name": "3. MQ-2 (GPIO 33)",        "sub": "Combustible & Smoke",          "warn": 1050, "crit": 1650, "duration": 10, "hyst": 50,  "unit": "ADC"},
        "mq8":   {"name": "4. MQ-8 (GPIO 34)",        "sub": "Hydrogen Gas (H2)",            "warn": 1350, "crit": 2000, "duration": 15, "hyst": 40,  "unit": "ADC"},
        "tvoc":  {"name": "5. CCS811 TVOC (I2C)",     "sub": "Total VOC (UBA/WHO)",          "warn": 220,  "crit": 660,  "duration": 15, "hyst": 20,  "unit": "ppb"},
        "eco2":  {"name": "6. CCS811 eCO2 (I2C)",     "sub": "Equivalent CO2 (ASHRAE)",      "warn": 1000, "crit": 2000, "duration": 20, "hyst": 100, "unit": "ppm"},
        "pm25":  {"name": "7. PMS5003 PM2.5",         "sub": "Fine Particulate (PCD 24h)",   "warn": 37.5, "crit": 75,   "duration": 10, "hyst": 5,   "unit": "µg/m³"},
        "mics":  {"name": "8a. MiCS-6814 CO (A0)",    "sub": "CO Reducing (100k PU, ≤mV)",   "warn": 2250, "crit": 1600, "duration": 15, "hyst": 50,  "unit": "mV"},
        "no2":   {"name": "8b. MiCS-6814 NO2 (A1)",   "sub": "NO2 Oxidizing (10k PU, ≥mV)",  "warn": 2750, "crit": 2980, "duration": 15, "hyst": 40,  "unit": "mV"},
        "nh3":   {"name": "8c. MiCS-6814 NH3 (A2)",   "sub": "NH3 Reducing (100k PU, ≤mV)",  "warn": 1000, "crit": 520,  "duration": 15, "hyst": 40,  "unit": "mV"},
    },
    "lineConfig": {
        "token": os.getenv("LINE_CHANNEL_ACCESS_TOKEN", "").strip(),
        "secret": os.getenv("LINE_CHANNEL_SECRET", "").strip(),
        "groupId": os.getenv("LINE_TARGET_GROUP_ID", "").strip(),
    },
    "telegramConfig": {
        "botToken": os.getenv("TELEGRAM_BOT_TOKEN", "").strip(),
        "chatId": os.getenv("TELEGRAM_CHAT_ID", "").strip(),
    },
    "emailConfig": {
        "recipients": "safety@plant-ops.com, mitchell@safety-dept.org",
        "interval": "Immediate (Real-time)",
    },
    "sla": {
        "warningMinutes": 10,
        "criticalMinutes": 5,
    },
    "generalConfig": {
        "timezone": "Asia/Bangkok (UTC+07:00)",
        "retention": "5 years (1,825 days)",
        "alarmTone": "Industrial Siren Pulse",
        "volume": 75,
    },
    "updated_at": None,
}


configure_line_runtime_getter(lambda: _SYSTEM_CONFIG_STATE.get("lineConfig") or {})

_SENSITIVE_CONFIG_KEYS = {"token", "secret", "bottoken", "password"}


def _mask_secret_value(val: str) -> str:
    if not val:
        return ""
    if len(val) > 8:
        return f"***{val[-4:]}"
    return "********"


def _mask_sensitive_config(obj):
    """Return a deep copy of config dict with secret fields masked for API responses."""
    if isinstance(obj, dict):
        masked = {}
        for k, v in obj.items():
            if k.lower() in _SENSITIVE_CONFIG_KEYS and isinstance(v, str) and v:
                masked[k] = _mask_secret_value(v)
            else:
                masked[k] = _mask_sensitive_config(v)
        return masked
    if isinstance(obj, list):
        return [_mask_sensitive_config(item) for item in obj]
    return obj


def _merge_preserving_masked_secrets(existing: Optional[dict], incoming: dict) -> dict:
    """Preserve existing stored secret when client submits back a masked placeholder."""
    merged = dict(incoming)
    existing_dict = existing if isinstance(existing, dict) else {}
    for k, v in list(merged.items()):
        if k.lower() in _SENSITIVE_CONFIG_KEYS and isinstance(v, str):
            if v == "********" or v.startswith("***"):
                if k in existing_dict:
                    merged[k] = existing_dict[k]
    return merged


def _sync_thresholds_from_config(cfg: dict):
    """อัปเดตตัวแปร THRESHOLDS ของระบบตรวจจับ Alert ให้ตรงกับค่าที่ผู้ใช้ตั้งในหน้า Settings ทันที"""
    th = cfg.get("thresholds") or {}
    for key in ("tvoc", "pm25", "eco2", "mq3", "mq135", "mq2", "mq8", "mics", "no2", "nh3"):
        item = th.get(key)
        if isinstance(item, dict):
            w = item.get("warn")
            c = item.get("crit") if "crit" in item else item.get("critical")
            if w is not None and c is not None:
                existing = THRESHOLDS.get(key, {})
                duration_val = item.get("duration", existing.get("duration", 15))
                hyst_val = item.get("hyst", existing.get("hyst", 0))
                THRESHOLDS[key] = {
                    "warn": float(w),
                    "critical": float(c),
                    "duration": float(duration_val) if duration_val is not None else 15.0,
                    "hyst": float(hyst_val) if hyst_val is not None else 0.0,
                }


# ==================================================================
# DATA RETENTION & PURGE TASK (5-Year Compliance Safe — W0/W3 Policy)
# ==================================================================
ENABLE_AUTO_PURGE = os.getenv("ENABLE_AUTO_PURGE", "false").lower() in ("true", "1")
DATA_RETENTION_DAYS = int(os.getenv("DATA_RETENTION_DAYS", "1825"))  # Default 5 years = 1825 days
OTA_OFFLINE_GRACE_SEC = 180.0
EXPERIMENT_SESSION_MUTE_MAX_SEC = 1800.0
EXPERIMENT_POST_SESSION_PURGE_GRACE_SEC = 300.0


# ------------------------------------------------------------------
# ADMIN AUTHENTICATION GUARD (Phase W0 + W1 Integrated)
# ------------------------------------------------------------------
ADMIN_API_KEY = os.getenv("ADMIN_API_KEY", "")
