"""Startup DB bootstrap: runs versioned migrations (migrations/), then loads persisted runtime state.

Moved from main.py (2026-12-20 refactor). The inline schema SQL moved to migrations/009.
"""
import json
from db import get_pool
from core.config import _SYSTEM_CONFIG_STATE, _sync_thresholds_from_config
from core.state import _MAINTENANCE_STATE, _box_fan_states, clean_fan_state

async def _init_db_tables():
    """สร้างตารางและรัน Database Migrations อัตโนมัติเมื่อ Backend สตาร์ต"""
    try:
        pool = await get_pool()
        if pool:
            # Phase 3: Run versioned migrations
            try:
                from migrator import run_migrations
                await run_migrations(pool=pool)
            except Exception as me:
                print(f"[DB] Versioned migrations notice: {me}")

            # Schema DDL + seed rows now live in migrations/009_legacy_bootstrap_schema.sql,
            # applied once by run_migrations() above.

            # Load or seed persistent maintenance state
            sensor_state_row = await pool.fetchrow("SELECT state FROM maintenance_state WHERE key = 'sensors'")
            if sensor_state_row:
                s_state = sensor_state_row["state"]
                if isinstance(s_state, str):
                    s_state = json.loads(s_state)
                _MAINTENANCE_STATE["sensors"].update(s_state)
            else:
                await pool.execute(
                    "INSERT INTO maintenance_state (key, state) VALUES ('sensors', $1::jsonb) ON CONFLICT (key) DO NOTHING",
                    json.dumps(_MAINTENANCE_STATE["sensors"])
                )

            filter_state_row = await pool.fetchrow("SELECT state FROM maintenance_state WHERE key = 'filter'")
            if filter_state_row:
                f_state = filter_state_row["state"]
                if isinstance(f_state, str):
                    f_state = json.loads(f_state)
                _MAINTENANCE_STATE["filter"].update(f_state)
            else:
                await pool.execute(
                    "INSERT INTO maintenance_state (key, state) VALUES ('filter', $1::jsonb) ON CONFLICT (key) DO NOTHING",
                    json.dumps(_MAINTENANCE_STATE["filter"])
                )

            # Load or seed persistent system configuration (Thresholds, Notifications, SLA, General)
            sys_cfg_row = await pool.fetchrow("SELECT state FROM maintenance_state WHERE key = 'system_config'")
            if sys_cfg_row:
                c_state = sys_cfg_row["state"]
                if isinstance(c_state, str):
                    c_state = json.loads(c_state)
                if isinstance(c_state, dict):
                    _SYSTEM_CONFIG_STATE.update(c_state)
                    _sync_thresholds_from_config(_SYSTEM_CONFIG_STATE)
            else:
                await pool.execute(
                    "INSERT INTO maintenance_state (key, state) VALUES ('system_config', $1::jsonb) ON CONFLICT (key) DO NOTHING",
                    json.dumps(_SYSTEM_CONFIG_STATE)
                )

            # Load or seed persistent fan controller states
            fan_rows = await pool.fetch("SELECT key, state FROM maintenance_state WHERE key LIKE 'fans:%'")
            if fan_rows:
                for fr in fan_rows:
                    box_key = fr["key"].split("fans:", 1)[1]
                    f_val = fr["state"]
                    if isinstance(f_val, str):
                        f_val = json.loads(f_val)
                    if isinstance(f_val, dict):
                        _box_fan_states[box_key] = clean_fan_state(f_val)
            else:
                for b_id, f_val in _box_fan_states.items():
                    await pool.execute(
                        "INSERT INTO maintenance_state (key, state) VALUES ($1, $2::jsonb) ON CONFLICT (key) DO NOTHING",
                        f"fans:{b_id}", json.dumps(f_val)
                    )

            print("[DB] Self-healing schema init completed with persistent maintenance, fan, and system config state.")
    except Exception as e:
        print(f"[DB] Init tables warning: {e}")
