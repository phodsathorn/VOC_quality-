"""OTA firmware file store and signing-key helpers.

Moved verbatim from main.py (2026-12-20 refactor); behaviour unchanged.
"""
import json
import os
from fastapi import HTTPException
from pathlib import Path
from core.config import IS_PRODUCTION

# ==================================================================
# CLOUD PULL OTA & SAFETY ROLLBACK SYSTEM
# ==================================================================
OTA_DIR = Path(__file__).parent / "ota_firmware"
OTA_DIR.mkdir(parents=True, exist_ok=True)
OTA_BIN_PATH = OTA_DIR / "latest.bin"
OTA_META_PATH = OTA_DIR / "meta.json"

def _get_ota_signing_key() -> bytes:
    key = os.getenv("OTA_SIGNING_KEY", "").strip()
    if not key:
        if IS_PRODUCTION:
            raise HTTPException(status_code=500, detail="CRITICAL: OTA_SIGNING_KEY is not configured in production.")
        key = "voc_ota_root_signing_key_2026"
    return key.encode()


def _load_ota_meta():
    if OTA_META_PATH.exists():
        try:
            with open(OTA_META_PATH, "r", encoding="utf-8") as f:
                return json.load(f)
        except Exception:
            pass
    return {"available": False, "version": None, "url": ""}

def _save_ota_meta(meta: dict):
    with open(OTA_META_PATH, "w", encoding="utf-8") as f:
        json.dump(meta, f, ensure_ascii=False, indent=2)
