"""Load the persisted system config from the database.

Moved verbatim from main.py (2026-12-20 refactor); behaviour unchanged.
"""
import json
from core.config import _SYSTEM_CONFIG_STATE, _sync_thresholds_from_config

async def _sync_system_config_from_db(pool) -> None:
    """Sync THRESHOLDS and SLA config from DB maintenance_state if available."""
    if not pool:
        return
    try:
        sys_cfg_row = await pool.fetchrow("SELECT state FROM maintenance_state WHERE key = 'system_config'")
        if sys_cfg_row and sys_cfg_row.get("state"):
            raw_state = sys_cfg_row["state"]
            cfg_dict = json.loads(raw_state) if isinstance(raw_state, str) else dict(raw_state)
            _SYSTEM_CONFIG_STATE.update(cfg_dict)
            _sync_thresholds_from_config(_SYSTEM_CONFIG_STATE)
    except Exception:
        pass
