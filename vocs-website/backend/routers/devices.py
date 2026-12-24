"""Device registry, tokens, 3-fan control, device commands, calibration and sensor health.

Moved verbatim from main.py (2026-12-20 refactor); behaviour unchanged.
"""
import json
import secrets
import time
from datetime import datetime, timezone
from db import get_pool
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel
from typing import Optional
from core.config import DEVICE_OFFLINE_THRESHOLD_SEC, IS_PRODUCTION
from core.security import _verify_device_auth, get_current_user, get_current_user_optional, get_password_hash, record_audit_event, require_box_access, require_roles
from core.state import _box_experiment_extras, _box_fan_states, _dashboard_cache, _in_memory_device_commands, clean_fan_state

router = APIRouter()

@router.post("/api/devices/{box_id}/token")
async def generate_device_token(
    box_id: str,
    request: Request,
    current_user: dict = Depends(require_roles("admin"))
):
    """สร้างหรือสลับ Device Token สำหรับ ESP32 ประจำกล่อง (เฉพาะ Admin)"""
    new_token = f"esp32_{box_id.lower()}_{secrets.token_hex(16)}"
    token_hash = get_password_hash(new_token)
    ip = request.client.host if request.client else "unknown"

    pool = await get_pool()
    if pool:
        await pool.execute(
            """
            INSERT INTO devices (box_id, device_token_hash, status, last_seen)
            VALUES ($1, $2, 'ONLINE', NOW())
            ON CONFLICT (box_id) DO UPDATE SET device_token_hash = EXCLUDED.device_token_hash
            """,
            box_id, token_hash
        )

    await record_audit_event(
        action="GENERATE_DEVICE_TOKEN",
        resource_type="DEVICE",
        resource_id=box_id,
        details={"box_id": box_id},
        user=current_user,
        status="SUCCESS",
        ip=ip
    )

    return {
        "status": "ok",
        "box_id": box_id,
        "token": new_token,
        "message": "Token generated. Copy this token to the ESP32 firmware secrets.h file. It will not be shown again."
    }


# ==================================================================
# ACTIVE SESSION — ESP32 ดึง session_id ล่าสุดอัตโนมัติ
# ==================================================================

@router.get("/api/active-session")
async def get_active_session(request: Request, box_id: str = "BOX-001"):
    """
    คืน session ที่กำลัง active อยู่ (started_at มีค่า, ended_at เป็น NULL)
    ESP32 เรียก endpoint นี้ก่อนส่งข้อมูล เพื่อแนบ session_id อัตโนมัติ
    """
    pool = await get_pool()
    device_token = request.headers.get("X-Device-Token")
    auth_header = request.headers.get("Authorization")
    if IS_PRODUCTION:
        dev_ok = await _verify_device_auth(box_id, device_token, pool)
        user_ok = (await get_current_user_optional(request, auth_header)) is not None
        if not (dev_ok or user_ok):
            raise HTTPException(
                status_code=401,
                detail="Unauthorized: Valid X-Device-Token or JWT Bearer token required.",
            )
    if not pool:
        return {"active": False, "session_id": None, "label": None}
    row = await pool.fetchrow(
        """
        SELECT id, box_id, label, sample_tag, note, started_at
        FROM training_sessions
        WHERE box_id = $1 AND ended_at IS NULL
        ORDER BY started_at DESC
        LIMIT 1
        """,
        box_id,
    )
    if not row:
        return {"active": False, "session_id": None, "label": None}
    return {
        "active":     True,
        "session_id": row["id"],
        "label":      row["label"],
        "sample_tag": row.get("sample_tag"),
        "note":       row["note"],
        "started_at": str(row["started_at"]),
    }


# ==================================================================
# DASHBOARD ENDPOINTS
# ==================================================================

# Electrical/output bounds from the individual sensor datasheets or from the
# ADC interface.  They flag impossible frames; they are deliberately *not*
# exposure limits and must not be interpreted as gas concentrations.
SENSOR_VALIDATION_RULES = {
    "temp":    {"label": "DHT22 temperature", "min": -40, "max": 80, "unit": "°C", "source": "DHT22 datasheet"},
    "rh":      {"label": "DHT22 humidity", "min": 0, "max": 100, "unit": "%RH", "source": "DHT22 datasheet"},
    "pm25":    {"label": "PMS5003 PM2.5", "min": 0, "max": 1000, "unit": "µg/m³", "source": "Plantower PMS5003 range"},
    "tvoc":    {"label": "CCS811 TVOC", "min": 0, "max": 1187, "unit": "ppb", "source": "ams CCS811 datasheet"},
    "eco2":    {"label": "CCS811 eCO₂", "min": 400, "max": 8192, "unit": "ppm", "source": "ams CCS811 datasheet"},
    "mq2":     {"label": "MQ-2 ADC", "min": 5, "max": 4090, "unit": "ADC", "source": "ESP32 12-bit ADC / rail check"},
    "mq3":     {"label": "MQ-3 ADC", "min": 5, "max": 4090, "unit": "ADC", "source": "ESP32 12-bit ADC / rail check"},
    "mq135":   {"label": "MQ-135 ADC", "min": 5, "max": 4090, "unit": "ADC", "source": "ESP32 12-bit ADC / rail check"},
    "mq8":     {"label": "MQ-8 ADC", "min": 5, "max": 4090, "unit": "ADC", "source": "ESP32 12-bit ADC / rail check"},
    "mics_co": {"label": "MiCS-6814 CO channel", "min": 5, "max": 3300, "unit": "mV", "source": "ADS1115/3.3V interface"},
    "no2":     {"label": "MiCS-6814 NO₂ channel", "min": 5, "max": 3300, "unit": "mV", "source": "ADS1115/3.3V interface"},
    "nh3":     {"label": "MiCS-6814 NH₃ channel", "min": 5, "max": 3300, "unit": "mV", "source": "ADS1115/3.3V interface"},
}

async def _sensor_health(pool, box_id: str, reading_row=None):
    columns = list(SENSOR_VALIDATION_RULES)
    if not pool:
        rows = []
    else:
        rows = await pool.fetch(
            f"SELECT {', '.join(columns)}, recorded_at FROM sensor_readings WHERE box_id = $1 ORDER BY recorded_at DESC LIMIT 12", box_id
        )
    latest = dict(reading_row) if reading_row else (dict(rows[0]) if rows else {})
    output, issues = {}, []
    for field, rule in SENSOR_VALIDATION_RULES.items():
        value = latest.get(field)
        samples = [float(r[field]) for r in rows if r[field] is not None]
        state, reason = "OK", "อยู่ในขอบเขตสเปก/อินเทอร์เฟซ"
        if value is None:
            state, reason = "UNKNOWN", "ไม่มีข้อมูลล่าสุด"
        elif not rule["min"] <= float(value) <= rule["max"]:
            state, reason = "FAULT", f"{value} นอกช่วง {rule['min']}–{rule['max']} {rule['unit']}"
        elif len(samples) >= 5:
            mean = sum(samples) / len(samples)
            noise = (sum((x - mean) ** 2 for x in samples) / len(samples)) ** 0.5
            if mean and noise / abs(mean) > 0.25:
                state, reason = "WARNING", "สัญญาณแกว่งสูงกว่า 25% ใน 12 ตัวอย่างล่าสุด"
        output[field] = {"state": state, "reason": reason, "value": value, "rule": rule}
        if state != "OK": issues.append({"sensor": field, "state": state, "reason": reason})
    stale = bool(rows and (time.time() - rows[0]["recorded_at"].timestamp()) > DEVICE_OFFLINE_THRESHOLD_SEC)
    if stale: issues.append({"sensor": "device", "state": "STALE", "reason": f"ไม่มีข้อมูลใหม่เกิน {int(DEVICE_OFFLINE_THRESHOLD_SEC)} วินาที"})
    return {"checked_at": time.time(), "stale": stale, "sensors": output, "issues": issues}

@router.get("/api/sensor-health")
async def get_sensor_health(box_id: str = "BOX-001"):
    pool = await get_pool()
    return await _sensor_health(pool, box_id)

@router.get("/api/sensor-runtime")
async def get_sensor_runtime(box_id: str = "BOX-001", limit: int = 100):
    """Operating-hour counters plus recent persisted status snapshots for maintenance."""
    pool = await get_pool()
    if not pool:
        return {"box_id": box_id, "sensors": [], "logs": []}
    counters = await pool.fetch("SELECT sensor_id, online_seconds, last_seen FROM sensor_runtime WHERE box_id=$1 ORDER BY sensor_id", box_id)
    logs = await pool.fetch("SELECT recorded_at, device_uptime_sec, statuses FROM sensor_status_logs WHERE box_id=$1 ORDER BY recorded_at DESC LIMIT $2", box_id, min(max(limit, 1), 500))
    return {"box_id": box_id, "sensors": [dict(x) for x in counters], "logs": [dict(x) for x in logs]}

class CalibrationRequest(BaseModel):
    box_id: str = "BOX-001"

@router.post("/api/calibration/request")
async def request_calibration(
    body: CalibrationRequest,
    request: Request,
    current_user: dict = Depends(require_roles("admin", "engineer"))
):
    """
    สร้างคำสั่ง Clean-air Baseline Calibration สำหรับ ESP32
    สิทธิ์ตาม Phase W1: เฉพาะ Engineer หรือ Admin ที่มีสิทธิ์ประจำกล่องเท่านั้น
    """
    require_box_access(current_user, body.box_id)

    ip = request.client.host if request.client else "unknown"
    pool = await get_pool()
    calibration_id = 0
    if pool:
        calibration_id = await pool.fetchval(
            "INSERT INTO sensor_calibrations (box_id, status, detail) VALUES ($1, 'PENDING', 'Awaiting ESP32 clean-air capture') RETURNING id", body.box_id
        )
        await pool.execute(
            "INSERT INTO device_commands (box_id, action, payload) VALUES ($1, 'CALIBRATE_BASELINE', $2::jsonb)",
            body.box_id, json.dumps({"calibration_id": calibration_id})
        )

    await record_audit_event(
        action="REQUEST_CALIBRATION",
        resource_type="CALIBRATION",
        resource_id=str(calibration_id),
        details={"box_id": body.box_id},
        user=current_user,
        status="SUCCESS",
        ip=ip
    )
    return {"status": "queued", "calibration_id": calibration_id, "message": "รอ ESP32 รับคำสั่ง (ต้องวางเครื่องในอากาศสะอาด)"}


class FanBoostBody(BaseModel):
    duration_seconds: int = 300
    action: str = "FAN_BOOST"


class FanControlBody(BaseModel):
    fan2: bool = False
    fan3: bool = False
    auto_mode: bool = False
    preset: Optional[str] = "CUSTOM"
    active_low: Optional[bool] = None


async def _supersede_open_fan_commands(box_id: str, pool) -> None:
    """ยกเลิกคำสั่งพัดลมเก่าที่ค้างในคิว เพื่อไม่ให้คำสั่งเก่าเขียนทับคำสั่งล่าสุดบนบอร์ด"""
    if pool:
        await pool.execute(
            "UPDATE device_commands SET status='SUPERSEDED', completed_at=NOW() WHERE box_id=$1 AND action IN ('SET_FANS','FAN_NORMAL','FAN_BOOST') AND status IN ('PENDING','DELIVERED')",
            box_id,
        )
        return
    for old_cmd in _in_memory_device_commands:
        if (
            old_cmd["box_id"] == box_id
            and old_cmd["action"] in ("SET_FANS", "FAN_NORMAL", "FAN_BOOST")
            and old_cmd["status"] in ("PENDING", "DELIVERED")
        ):
            old_cmd["status"] = "SUPERSEDED"


async def _store_requested_fan_state(
    box_id: str, pool, *, fan2: bool, fan3: bool, auto_mode: bool, preset: str,
    active_low: Optional[bool], command_id: Optional[int],
) -> dict:
    """บันทึกสถานะพัดลมที่สั่งล่าสุด และตั้ง apply_pending ให้ส่งไปกับคำตอบ /api/ingest ถัดไป

    auto_mode คือโหมดที่ "สั่งล่าสุด" ไม่ใช่ค่าที่บอร์ดรายงาน (เฟิร์มแวร์ไม่ได้ส่งโหมดกลับมา)
    """
    prev_active_low = _box_fan_states.get(box_id, {}).get("active_low", True)
    state = {
        "fan2": fan2,
        "fan3": fan3,
        "fan2_pin": 26,
        "fan3_pin": 4,
        "auto_mode": auto_mode,
        "preset": preset,
        "active_low": bool(active_low) if active_low is not None else bool(prev_active_low),
        "apply_pending": True,
        "command_id": command_id,
        "updated_at": datetime.now(timezone.utc).isoformat(),
    }
    _box_fan_states[box_id] = state
    if pool:
        try:
            await pool.execute(
                """
                INSERT INTO maintenance_state (key, state, updated_at)
                VALUES ($1, $2::jsonb, NOW())
                ON CONFLICT (key) DO UPDATE SET state = EXCLUDED.state, updated_at = NOW()
                """,
                f"fans:{box_id}", json.dumps(state),
            )
        except Exception as e:
            print(f"[Fan State Persist Notice] {e}")
    _dashboard_cache.clear()
    return state


@router.get("/api/devices/{box_id}/fans")
async def get_device_fans(box_id: str):
    """ดึงสถานะช่องพัดลม (GPIO 26 เป่าออก, GPIO 4 ดูดเข้า) สำหรับมอนิเตอร์บนหน้าเว็บ"""
    pool = await get_pool()
    if pool:
        try:
            row = await pool.fetchrow("SELECT state FROM maintenance_state WHERE key = $1", f"fans:{box_id}")
            if row and row["state"]:
                db_state = json.loads(row["state"]) if isinstance(row["state"], str) else dict(row["state"])
                _box_fan_states[box_id] = clean_fan_state(db_state)
        except Exception:
            pass

    state = _box_fan_states.get(box_id) or {
        "fan2": False,
        "fan3": False,
        "fan2_pin": 26,
        "fan3_pin": 4,
        "auto_mode": False,
        "active_low": True,
        "preset": "STAGE1_BASELINE_OFF",
        "apply_pending": False,
        "command_id": None,
        "updated_at": None,
    }
    return {
        "box_id": box_id,
        **state,
        "pm10": _box_experiment_extras.get(box_id, {}).get("pm10"),
    }


@router.post("/api/devices/{box_id}/fans")
async def set_device_fans(
    box_id: str,
    body: FanControlBody,
    request: Request,
    current_user: dict = Depends(require_roles("admin", "engineer", "operator")),
):
    """
    สั่งเปิด-ปิดพัดลม 2 ตัว (Fan 2: GPIO 26 เป่าออก, Fan 3: GPIO 4 ดูดเข้า) ผ่านหน้าเว็บ
    บันทึกสถานะลงฐานข้อมูล PostgreSQL ถาวร (ไม่รีเซ็ตเมื่อรีเฟรชหน้าเว็บหรือรีสตาร์ตเซิร์ฟเวอร์)
    และส่งคำสั่งไปยัง ESP32 ทั้งทาง /api/ingest Piggyback (ภายใน 1-3 วินาที) และ /api/device-command
    """
    require_box_access(current_user, box_id)

    action = "FAN_NORMAL" if body.auto_mode else "SET_FANS"
    cmd_payload = {
        "fan2": bool(body.fan2),
        "fan3": bool(body.fan3),
        "auto_mode": bool(body.auto_mode),
        "preset": body.preset or "CUSTOM",
        "active_low": body.active_low,
        "requested_by": current_user.get("username", "operator"),
    }

    pool = await get_pool()
    cmd_id = None
    if pool:
        try:
            await _supersede_open_fan_commands(box_id, pool)
            row = await pool.fetchrow(
                "INSERT INTO device_commands (box_id, action, payload) VALUES ($1, $2, $3::jsonb) RETURNING id",
                box_id, action, json.dumps(cmd_payload),
            )
            cmd_id = row["id"]
        except Exception as e:
            print(f"[Fan Control DB Queue Notice] {e}")
    if cmd_id is None:
        await _supersede_open_fan_commands(box_id, None)
        cmd_id = len(_in_memory_device_commands) + 1
        _in_memory_device_commands.append({
            "id": cmd_id,
            "box_id": box_id,
            "action": action,
            "payload": cmd_payload,
            "status": "PENDING",
        })

    state = await _store_requested_fan_state(
        box_id, pool, fan2=bool(body.fan2), fan3=bool(body.fan3), auto_mode=bool(body.auto_mode),
        preset=body.preset or "CUSTOM", active_low=body.active_low, command_id=cmd_id,
    )

    return {
        "status": "queued",
        "box_id": box_id,
        "command_id": cmd_id,
        "fans": state,
    }


@router.post("/api/devices/{box_id}/fan-boost")
async def trigger_device_fan_boost(
    box_id: str,
    body: FanBoostBody,
    request: Request,
    current_user: dict = Depends(require_roles("admin", "engineer", "operator")),
):
    """
    Queue a fan boost (or normal return) for the sensor box's own 2 small fans.
    This does NOT control the factory spray-booth fan; the system only alerts about it.
    ESP32 polls /api/device-command and executes GPIO relay actuation.
    """
    require_box_access(current_user, box_id)
    action = body.action if body.action in ("FAN_BOOST", "FAN_NORMAL") else "FAN_BOOST"
    duration_sec = max(30, min(int(body.duration_seconds), 3600))
    payload = {
        "duration_seconds": duration_sec,
        "requested_by": current_user.get("username", "unknown"),
    }
    ip = request.client.host if request.client else "unknown"

    pool = await get_pool()
    cmd_id = None
    if action == "FAN_NORMAL":
        # คำสั่งเปิด/ปิดหรือ Boost ที่ยังค้างต้องไม่ถูกส่งหลังรีเซ็ตกลับโหมดอัตโนมัติ
        await _supersede_open_fan_commands(box_id, pool)
    if pool:
        row = await pool.fetchrow(
            "INSERT INTO device_commands (box_id, action, payload) VALUES ($1, $2, $3::jsonb) RETURNING id",
            box_id, action, json.dumps(payload),
        )
        cmd_id = row["id"]
    else:
        cmd_id = len(_in_memory_device_commands) + 1
        _in_memory_device_commands.append({
            "id": cmd_id,
            "box_id": box_id,
            "action": action,
            "payload": payload,
            "status": "PENDING",
        })

    if action == "FAN_NORMAL":
        # ถ้าไม่บันทึก หน้าเว็บจะค้างที่คำสั่ง manual เดิม ทั้งที่สั่งกลับโหมดอัตโนมัติแล้ว
        await _store_requested_fan_state(
            box_id, pool, fan2=False, fan3=False, auto_mode=True,
            preset="AUTO", active_low=None, command_id=cmd_id,
        )

    await record_audit_event(
        action=f"DEVICE_{action}_QUEUED",
        resource_type="DEVICE",
        resource_id=box_id,
        details={"command_id": cmd_id, "action": action, "duration_seconds": duration_sec},
        user=current_user,
        status="SUCCESS",
        ip=ip,
    )
    return {
        "status": "queued",
        "command_id": cmd_id,
        "box_id": box_id,
        "action": action,
        "duration_seconds": duration_sec,
    }


@router.get("/api/device-command")
async def get_device_command(box_id: str, request: Request):
    pool = await get_pool()
    device_token = request.headers.get("X-Device-Token")
    if not await _verify_device_auth(box_id, device_token, pool):
        if IS_PRODUCTION:
            raise HTTPException(
                status_code=401,
                detail=f"Unauthorized Device: Missing or invalid X-Device-Token for {box_id}"
            )
    if pool:
        # Expire stale commands (>5 min) so an unacked command never head-of-line blocks newer fan/calibration commands.
        await pool.execute(
            "UPDATE device_commands SET status='EXPIRED', completed_at=NOW() WHERE box_id=$1 AND status IN ('PENDING','DELIVERED') AND created_at < NOW() - INTERVAL '5 minutes'",
            box_id,
        )
        # DELIVERED remains eligible until the device posts its report; this makes
        # calibration and fan actuation reliable across transient Wi-Fi failures.
        row = await pool.fetchrow(
            "SELECT id, action, payload FROM device_commands WHERE box_id=$1 AND status IN ('PENDING','DELIVERED') ORDER BY id LIMIT 1",
            box_id,
        )
        if not row:
            return {"command": None}
        await pool.execute("UPDATE device_commands SET status='DELIVERED' WHERE id=$1", row["id"])
        raw_payload = row["payload"]
        parsed_payload = json.loads(raw_payload) if isinstance(raw_payload, str) else dict(raw_payload or {})
        return {"command": {"id": row["id"], "action": row["action"], **parsed_payload}}

    for cmd in _in_memory_device_commands:
        if cmd["box_id"] == box_id and cmd["status"] in ("PENDING", "DELIVERED"):
            cmd["status"] = "DELIVERED"
            return {"command": {"id": cmd["id"], "action": cmd["action"], **cmd["payload"]}}
    return {"command": None}


class DeviceCommandAckBody(BaseModel):
    box_id: str
    status: str = "COMPLETE"
    detail: str = ""


@router.post("/api/device-command/{command_id}/ack")
async def ack_device_command(command_id: int, body: DeviceCommandAckBody, request: Request):
    """Allow ESP32 firmware to acknowledge execution of a queued command (e.g., FAN_BOOST)."""
    final_status = body.status if body.status in ("COMPLETE", "FAILED", "REJECTED") else "COMPLETE"
    pool = await get_pool()
    device_token = request.headers.get("X-Device-Token")
    if not await _verify_device_auth(body.box_id, device_token, pool):
        if IS_PRODUCTION:
            raise HTTPException(
                status_code=401,
                detail=f"Unauthorized Device: Missing or invalid X-Device-Token for {body.box_id}"
            )
    if pool:
        await pool.execute(
            "UPDATE device_commands SET status=$1, completed_at=NOW(), result=$2::jsonb WHERE id=$3 AND box_id=$4",
            final_status,
            json.dumps({"detail": body.detail}),
            command_id,
            body.box_id,
        )
    else:
        for cmd in _in_memory_device_commands:
            if cmd["id"] == command_id and cmd["box_id"] == body.box_id:
                cmd["status"] = final_status
                cmd["detail"] = body.detail
                break
    return {"status": final_status.lower(), "command_id": command_id}

class CalibrationReport(BaseModel):
    box_id: str
    calibration_id: int
    baselines: dict
    mq3_ready: bool = False
    detail: str = ""

@router.post("/api/calibration/report")
async def calibration_report(body: CalibrationReport, request: Request):
    pool = await get_pool()
    device_token = request.headers.get("X-Device-Token")
    if not await _verify_device_auth(body.box_id, device_token, pool):
        if IS_PRODUCTION:
            raise HTTPException(
                status_code=401,
                detail=f"Unauthorized Device: Missing or invalid X-Device-Token for {body.box_id}"
            )
    if not pool:
        raise HTTPException(status_code=503, detail="Database unavailable")
    status = "COMPLETE" if body.mq3_ready else "REJECTED"
    detail = body.detail if body.mq3_ready else "Rejected: MQ-3 has not completed its required 48-hour conditioning period."
    await pool.execute("UPDATE sensor_calibrations SET status=$1, completed_at=NOW(), baselines=$2::jsonb, detail=$3 WHERE id=$4 AND box_id=$5", status, json.dumps(body.baselines), detail, body.calibration_id, body.box_id)
    await pool.execute("UPDATE device_commands SET status=$1, completed_at=NOW(), result=$2::jsonb WHERE box_id=$3 AND payload->>'calibration_id'=$4", status, json.dumps(body.baselines), body.box_id, str(body.calibration_id))
    return {"status": status.lower()}

@router.get("/api/calibration/{calibration_id}")
async def get_calibration(
    calibration_id: int,
    current_user: dict = Depends(get_current_user),
):
    pool = await get_pool()
    if not pool:
        raise HTTPException(status_code=503, detail="Database unavailable")
    row = await pool.fetchrow("SELECT id, box_id, status, baselines, detail, requested_at, completed_at FROM sensor_calibrations WHERE id=$1", calibration_id)
    if not row: raise HTTPException(status_code=404, detail="Calibration not found")
    return dict(row)


# ==================================================================
# Phase W2: MAINTENANCE WORK ORDERS & REAL HARDWARE DIAGNOSTICS
# Registered via routers/maintenance.py (Phase 6.1)
# ==================================================================


@router.get("/api/devices")
async def get_devices():
    pool = await get_pool()
    if pool:
        rows = await pool.fetch(
            """
            SELECT d.box_id AS id,
                   CASE
                       WHEN d.last_seen IS NOT NULL AND d.last_seen > NOW() - INTERVAL '45 seconds' THEN 'ONLINE'
                       ELSE 'OFFLINE'
                   END AS status,
                   d.firmware, d.model_ver AS model,
                   d.last_ota_status, d.last_ota_error,
                   r.wifi_rssi, r.free_heap_kb,
                   CASE
                       WHEN d.last_seen IS NULL THEN 'Never'
                       WHEN d.last_seen > NOW() - INTERVAL '45 seconds' THEN 'Just now'
                       ELSE to_char(d.last_seen AT TIME ZONE 'Asia/Bangkok', 'DD/MM/YYYY HH24:MI')
                   END AS last_seen
            FROM devices d
            LEFT JOIN LATERAL (
                SELECT wifi_rssi, free_heap_kb
                FROM sensor_readings
                WHERE box_id = d.box_id
                ORDER BY recorded_at DESC LIMIT 1
            ) r ON true
            WHERE d.is_active = TRUE
            ORDER BY d.box_id
            """
        )
        return [dict(r) for r in rows]
    return [
        {
            "id": "BOX-001",
            "status": "ONLINE",
            "firmware": "1.0.0",
            "model": "v2.1",
            "last_ota_status": "SUCCESS",
            "last_ota_error": None,
            "wifi_rssi": -55,
            "free_heap_kb": 182,
            "last_seen": "Just now",
        },
        {
            "id": "BOX-002",
            "status": "OFFLINE",
            "firmware": "0.9.5",
            "model": "v1.5",
            "last_ota_status": None,
            "last_ota_error": None,
            "wifi_rssi": None,
            "free_heap_kb": None,
            "last_seen": "2 hours ago",
        },
    ]


class DeviceUpdate(BaseModel):
    model_config = {"protected_namespaces": ()}
    firmware: Optional[str] = None
    model_ver: Optional[str] = None
    status: Optional[str] = None


@router.patch("/api/devices/{box_id}")
async def update_device(
    box_id: str,
    body: DeviceUpdate,
    request: Request,
    current_user: dict = Depends(require_roles("admin", "engineer"))
):
    """แก้ไข firmware / model_ver / status ของอุปกรณ์ (เฉพาะ Admin หรือ Engineer ประจำกล่อง)"""
    require_box_access(current_user, box_id)

    ip = request.client.host if request.client else "unknown"
    pool = await get_pool()
    updates = {}
    if body.firmware  is not None: updates["firmware"]  = body.firmware
    if body.model_ver is not None: updates["model_ver"] = body.model_ver
    if body.status    is not None: updates["status"]    = body.status
    if not updates:
        raise HTTPException(status_code=400, detail="No fields to update")

    if pool:
        set_clause = ", ".join(f"{k} = ${i+2}" for i, k in enumerate(updates.keys()))
        values = [box_id] + list(updates.values())
        row = await pool.fetchrow(
            f"UPDATE devices SET {set_clause} WHERE box_id = $1 RETURNING box_id AS id, status, firmware, model_ver AS model",
            *values,
        )
        if not row:
            raise HTTPException(status_code=404, detail="Device not found")
        res_data = dict(row)
    else:
        res_data = {"id": box_id, "status": body.status or "ONLINE", "firmware": body.firmware or "1.0.2", "model": body.model_ver or "v2.1"}

    await record_audit_event(
        action="UPDATE_DEVICE",
        resource_type="DEVICE",
        resource_id=box_id,
        details={"updated_fields": list(updates.keys())},
        user=current_user,
        status="SUCCESS",
        ip=ip
    )
    return res_data


@router.delete("/api/devices/{box_id}")
async def delete_device(
    box_id: str,
    request: Request,
    current_user: dict = Depends(require_roles("admin"))
):
    """ลบหรือ Deactivate อุปกรณ์ออกจากระบบ (เฉพาะ Admin ตามสิทธิ์ Phase W1)"""

    ip = request.client.host if request.client else "unknown"
    pool = await get_pool()
    if pool:
        row = await pool.fetchrow(
            "UPDATE devices SET is_active = FALSE WHERE box_id = $1 RETURNING box_id", box_id
        )
        if not row:
            raise HTTPException(status_code=404, detail="Device not found")

    await record_audit_event(
        action="DEACTIVATE_DEVICE",
        resource_type="DEVICE",
        resource_id=box_id,
        details={"box_id": box_id},
        user=current_user,
        status="SUCCESS",
        ip=ip
    )
    return {"detail": "deactivated", "box_id": box_id}
