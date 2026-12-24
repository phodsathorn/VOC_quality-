"""Telemetry ingest from the ESP32, signal-quality checks and automatic alerts.

Moved verbatim from main.py (2026-12-20 refactor); behaviour unchanged.
"""
import json
import time
from datetime import datetime, timezone
from db import get_pool
from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import JSONResponse
from model_loader import predict
from pydantic import BaseModel
from typing import Optional
from core.config import DEVICE_OFFLINE_THRESHOLD_SEC, ENVIRONMENT, THRESHOLDS
from core.security import RATE_LIMIT_RPS, _check_rate_limit, _verify_device_auth
from core.state import _alcohol_confirmations, _alert_condition_since, _box_experiment_extras, _box_fan_states, _dashboard_cache, _last_alert_time, is_experiment_alert_muted
from services.ota_store import OTA_BIN_PATH, _load_ota_meta

router = APIRouter()

# ==================================================================
# DATA INGEST — รับข้อมูลจาก ESP32-S3 + Auto Predict + Auto Alert
# ==================================================================

class IngestPayload(BaseModel):
    model_config = {"protected_namespaces": ()}

    box_id: str
    hw_rev: Optional[str] = "PROTO"
    firmware_ver: Optional[str] = None
    model_ver: Optional[str] = None
    device_uptime_sec: Optional[int] = None
    seq_no: Optional[int] = None
    wifi_rssi: Optional[int] = None
    free_heap_kb: Optional[int] = None
    reset_reason: Optional[str] = None
    temp: Optional[float] = None
    rh: Optional[float] = None
    pm25: Optional[float] = None
    pm10: Optional[float] = None
    tvoc: Optional[float] = None
    eco2: Optional[float] = None
    fan2: Optional[bool] = None
    fan3: Optional[bool] = None
    mq2: Optional[int] = None
    mq3: Optional[int] = None
    mq3_spread: Optional[int] = None
    mq3_ready: Optional[bool] = None
    mq135: Optional[int] = None
    mq8: Optional[int] = None
    mics_co: Optional[int] = None
    no2: Optional[int] = None
    nh3: Optional[int] = None
    mics_vdd: Optional[int] = None
    raw_payload: Optional[dict] = None
    cal_payload: Optional[dict] = None
    session_id: Optional[int] = None

# MQ-3 / ESP32 signal-quality limits.  0..4095 is the ESP32's 12-bit ADC
# domain; values close to either rail indicate an open/short/saturated input,
# not a concentration that can be quantified from the MQ-3 datasheet curve.
MQ_ADC_MIN = 5
MQ_ADC_MAX = 4090
MQ3_MAX_SPREAD = 150
ALCOHOL_LABELS = {"ALCOHOL", "ETHANOL", "IPA", "แอลกอฮอล", "แอลกอฮอล์"}

def _mq3_quality(payload: IngestPayload) -> tuple[bool, str]:
    if payload.mq3 is None or not MQ_ADC_MIN <= payload.mq3 <= MQ_ADC_MAX:
        return False, "MQ-3 ADC อยู่ที่ขอบช่วง/อยู่นอกช่วง (ตรวจสายสัญญาณหรือแรงดัน)"
    if payload.mq3_spread is not None and payload.mq3_spread > MQ3_MAX_SPREAD:
        return False, "สัญญาณ MQ-3 แกว่งมากเกินไปในรอบอ่านเดียว"
    if payload.mq3_ready is not True:
        return False, "MQ-3 ยังไม่ผ่านเวลา preheat 48 ชั่วโมงตาม datasheet"
    return True, "ok"

OPEN_ALERT_STATUSES = "('Active', 'Acknowledged', 'In progress')"


def _held_for(key: tuple, condition: bool, duration: float, now: float) -> bool:
    """True เมื่อเงื่อนไขเป็นจริงต่อเนื่องครบ duration วินาที

    เฟรมที่ไม่เข้าเงื่อนไข หรือช่วงที่ข้อมูลขาดหาย จะเริ่มนับใหม่
    """
    if not condition:
        _alert_condition_since.pop(key, None)
        return False
    started, last_seen = _alert_condition_since.get(key, (now, now))
    if now - last_seen > DEVICE_OFFLINE_THRESHOLD_SEC:
        started = now
    _alert_condition_since[key] = (started, now)
    return now - started >= duration


def _threshold_message(field: str, level: str, is_inverse: bool, val, limit) -> str:
    """ช่องที่แรงดันลดเมื่อก๊าซเพิ่ม (CO, NH3) ต้องบอกว่าค่าต่ำกว่าเกณฑ์"""
    if is_inverse:
        text = "ต่ำกว่าเกณฑ์วิกฤต" if level == "Critical" else "ต่ำกว่าเกณฑ์เตือน"
    else:
        text = "สูงเกินวิกฤต" if level == "Critical" else "สูงเกินปกติ"
    return f"{field.upper()} {text}: {val} (เกณฑ์ {limit})"


async def _auto_alert(pool, box_id: str, reading_id: int, reading: dict, ai_result: dict):
    """สร้าง Alert อัตโนมัติ พร้อมระบบป้องกันการเด้งรัว (Deduplication + Escalation + Hysteresis Auto-Resolve)"""
    now = time.monotonic()
    if str(ai_result.get("prediction", "")).upper() not in ALCOHOL_LABELS:
        # Confirmation must be consecutive; an AMBIENT/other-gas frame resets it.
        _alcohol_confirmations[(box_id, "ALCOHOL")] = 0

    # 1) Threshold-based alerts (TVOC, PM2.5, eCO2, MQ*, MiCS)
    for field, limits in THRESHOLDS.items():
        val = reading.get("mics_co" if field == "mics" else field)
        if val is None:
            continue

        field_prefix = f"{field.upper()}%"
        key = (box_id, field)
        is_inverse = limits["critical"] < limits["warn"]

        if is_inverse:
            is_crit = val <= limits["critical"]
            is_warn = val <= limits["warn"]
            recovery_limit = limits["warn"] + float(limits.get("hyst") or 25.0)
            is_recovered = val > recovery_limit
        else:
            is_crit = val >= limits["critical"]
            is_warn = val >= limits["warn"]
            # Hysteresis / Deadband: เพื่อป้องกัน Sensor Jitter บริเวณขอบเกณฑ์ (เช่น TVOC แกว่ง 199 <-> 201)
            # จะ Auto-resolve ก็ต่อเมื่อค่าตกลงมาต่ำกว่า recovery_limit (90% ของเกณฑ์ warn หรือ -5 หน่วย)
            recovery_limit = (limits["warn"] - 5.0) if field == "pm25" else (limits["warn"] * 0.9)
            is_recovered = val < recovery_limit

        # ใช้ duration กับ alert บนเว็บเท่านั้น ระบบพัดลม L1 บนบอร์ดตัดสินใจเองและไม่รอส่วนนี้
        duration = float(limits.get("duration") or 0)
        crit_held = _held_for((box_id, field, "crit"), is_crit, duration, now)
        warn_held = _held_for((box_id, field, "warn"), is_crit or is_warn, duration, now)
        recovered_held = _held_for((box_id, field, "ok"), is_recovered, duration, now)

        if warn_held:
            # รวมรายการที่รับทราบแล้ว เพื่อไม่ให้สร้างแถวใหม่ซ้ำขณะที่ค่ายังไม่กลับเป็นปกติ
            open_alert = await pool.fetchrow(
                f"SELECT id, level, status FROM alerts WHERE box_id = $1 AND status IN {OPEN_ALERT_STATUSES} "
                "AND message LIKE $2 ORDER BY (level = 'Critical') DESC, id DESC LIMIT 1",
                box_id, field_prefix
            )

            level = "Critical" if crit_held else "Warning"
            msg = _threshold_message(
                field, level, is_inverse, val, limits["critical"] if crit_held else limits["warn"]
            )

            is_escalation = False
            if open_alert:
                is_escalation = open_alert.get("level") == "Warning" and level == "Critical"
                if not is_escalation:
                    # ถ้าระดับเดิมหรือต่ำกว่า ไม่ต้องสร้างใหม่
                    continue
                if open_alert.get("status") == "Active":
                    # ยังไม่มีใครรับทราบ: อัปเกรดแถวเดิม
                    await pool.execute(
                        "UPDATE alerts SET level = $1, message = $2 WHERE id = $3",
                        level, msg, open_alert["id"]
                    )
                    _last_alert_time[key] = now
                    continue
                # รับทราบแค่ระดับเตือน: ระดับวิกฤตต้องแจ้งเป็นรายการใหม่

            # เช็ค Cooldown ป้องกันยิงถี่เกินไป (อย่างน้อย 60 วินาที) ยกเว้นความรุนแรงเพิ่มขึ้น
            if not is_escalation and key in _last_alert_time and now - _last_alert_time[key] < 60:
                continue

            sla_interval = "5 minutes" if level in ("Critical", "High") else "10 minutes"
            await pool.execute(
                f"""
                INSERT INTO alerts (box_id, level, message, status, sla_deadline, source_screen)
                VALUES ($1, $2, $3, 'Active', NOW() + INTERVAL '{sla_interval}', 'Sensor Threshold')
                """,
                box_id, level, msg,
            )
            _last_alert_time[key] = now

        elif recovered_held:
            # ค่ากลับเป็นปกติต่อเนื่องครบ duration: ปิดทุกรายการที่ยังเปิดอยู่ รวมที่รับทราบแล้ว
            await pool.execute(
                "UPDATE alerts SET status = 'Resolved', resolved_at = NOW(), resolved_by = 'Auto-Recovery Engine' "
                f"WHERE box_id = $1 AND status IN {OPEN_ALERT_STATUSES} AND message LIKE $2",
                box_id, field_prefix
            )

    # 2) AI-based alert — เมื่อตรวจพบสารอันตราย
    if ai_result.get("prediction") is None:
        # No AI result: it neither raises an alert nor proves the air is clean, so an open one stays open.
        return

    ai_key = (box_id, "AI")
    active_ai = await pool.fetchrow(
        f"SELECT id FROM alerts WHERE box_id = $1 AND status IN {OPEN_ALERT_STATUSES} AND message LIKE 'AI%' ORDER BY id DESC LIMIT 1",
        box_id
    )

    dangerous_confirmed = ai_result.get("is_dangerous")
    if dangerous_confirmed:
        pred = ai_result["prediction"]
        conf = ai_result["confidence"]

        # MQ-3 is a cross-sensitive MOS sensor.  Require three consecutive,
        # high-confidence, quality-checked alcohol classifications before an
        # alert is emitted; a single raw-ADC spike must never alarm users.
        is_alcohol = str(pred).upper() in ALCOHOL_LABELS
        if is_alcohol:
            quality_ok = ai_result.get("mq3_quality_ok", False)
            if not quality_ok or conf < 80:
                _alcohol_confirmations[(box_id, "ALCOHOL")] = 0
                dangerous_confirmed = False
            else:
                alcohol_key = (box_id, "ALCOHOL")
                _alcohol_confirmations[alcohol_key] += 1
                dangerous_confirmed = _alcohol_confirmations[alcohol_key] >= 3

        # ถ้ามี Active Alert ของ AI เรื่องนี้อยู่แล้ว ไม่สร้างซ้ำ
        if dangerous_confirmed and not active_ai:
            if now - _last_alert_time.get(ai_key, 0) >= 60:
                await pool.execute(
                    """
                    INSERT INTO alerts (box_id, level, message, status, sla_deadline, source_screen)
                    VALUES ($1, 'High', $2, 'Active', NOW() + INTERVAL '5 minutes', 'AI Classifier')
                    """,
                    box_id, f"AI ตรวจพบสาร {pred} (confidence {conf}%)",
                )
                _last_alert_time[ai_key] = now
        elif not dangerous_confirmed and active_ai:
            # A former alcohol alarm must clear if the later frames fail the
            # signal-quality/confirmation gate.
            await pool.execute(
                "UPDATE alerts SET status = 'Resolved' WHERE id = $1",
                active_ai["id"]
            )
    else:
        # เมื่อสภาพอากาศกลับเป็นปกติ (ไม่ใช่สารอันตราย) Auto-resolve AI alert เดิม
        if active_ai:
            await pool.execute(
                "UPDATE alerts SET status = 'Resolved' WHERE id = $1",
                active_ai["id"]
            )

RUNTIME_SENSOR_FIELDS = {
    "dht22": ("temp", "rh"), "ccs811": ("tvoc", "eco2"), "pms5003": ("pm25",),
    "mq2": ("mq2",), "mq3": ("mq3",), "mq8": ("mq8",), "mq135": ("mq135",),
    "mics6814": ("mics_co", "no2", "nh3"),
}

async def _record_sensor_runtime(pool, box_id: str, payload: IngestPayload):
    """Persist actual online time using monotonic ESP32 uptime, not server time."""
    uptime = payload.device_uptime_sec
    if uptime is None or uptime < 0: return
    statuses = {}
    for sensor_id, fields in RUNTIME_SENSOR_FIELDS.items():
        online = all(getattr(payload, field, None) is not None for field in fields)
        previous = await pool.fetchrow("SELECT online_seconds, last_device_uptime FROM sensor_runtime WHERE box_id=$1 AND sensor_id=$2", box_id, sensor_id)
        previous_uptime = previous["last_device_uptime"] if previous else None
        # Negative difference means an ESP32 reboot. Cap at two minutes so a
        # long telemetry outage cannot create fictitious operating hours.
        elapsed = uptime - previous_uptime if previous_uptime is not None and uptime >= previous_uptime else 0
        elapsed = min(elapsed, 120)
        increment = elapsed if online else 0
        await pool.execute("""
            INSERT INTO sensor_runtime (box_id, sensor_id, online_seconds, last_seen, last_device_uptime)
            VALUES ($1,$2,$3::bigint,CASE WHEN $3::bigint > 0 THEN NOW() ELSE NULL END,$4::bigint)
            ON CONFLICT (box_id, sensor_id) DO UPDATE SET
              online_seconds=sensor_runtime.online_seconds + EXCLUDED.online_seconds,
              last_seen=CASE WHEN EXCLUDED.online_seconds > 0 THEN NOW() ELSE sensor_runtime.last_seen END,
              last_device_uptime=EXCLUDED.last_device_uptime
        """, box_id, sensor_id, int(increment), int(uptime))
        statuses[sensor_id] = {"online": online, "fields": list(fields), "uptime_seconds": uptime}
    # One status snapshot per minute is enough for diagnostics without filling
    # the database with one row per 3-second telemetry frame.
    last_log = await pool.fetchval("SELECT recorded_at FROM sensor_status_logs WHERE box_id=$1 ORDER BY recorded_at DESC LIMIT 1", box_id)
    if last_log is None or (time.time() - last_log.timestamp()) >= 60:
        await pool.execute("INSERT INTO sensor_status_logs (box_id, device_uptime_sec, statuses) VALUES ($1,$2,$3::jsonb)", box_id, uptime, json.dumps(statuses))


@router.post("/api/ingest")
async def ingest_reading(payload: IngestPayload, request: Request):
    # Rate limiting — token bucket per IP
    client_ip = request.client.host if request.client else "unknown"
    if not _check_rate_limit(client_ip):
        return JSONResponse(
            status_code=429,
            content={"detail": f"Rate limit exceeded — max {RATE_LIMIT_RPS} req/s per device"}
        )
    pool = await get_pool()

    # Phase W1: Device Identity & Ingest Token Verification
    device_token = request.headers.get("X-Device-Token")
    if not await _verify_device_auth(payload.box_id, device_token, pool):
        if ENVIRONMENT == "production":
            raise HTTPException(
                status_code=401,
                detail=f"Unauthorized Device: Missing or invalid X-Device-Token for {payload.box_id}"
            )
        else:
            # แจ้งเตือนใน log ใน development mode เพื่อให้ใช้งานจำลองได้สะดวก
            pass

    if not pool:
        raise HTTPException(status_code=503, detail="Database unavailable")

    # 1. อัปเดต / สร้าง device และปิด Alert "ขาดการเชื่อมต่อ (Offline...)" เดิมอัตโนมัติเมื่อบอร์ดกลับมาออนไลน์
    if payload.firmware_ver:
        await pool.execute(
            """
            INSERT INTO devices (box_id, status, firmware, last_seen)
            VALUES ($1, 'ONLINE', $2, NOW())
            ON CONFLICT (box_id) DO UPDATE SET 
                status = 'ONLINE', 
                firmware = EXCLUDED.firmware, 
                last_seen = NOW()
            """,
            payload.box_id,
            payload.firmware_ver,
        )
    else:
        await pool.execute(
            """
            INSERT INTO devices (box_id, status, last_seen)
            VALUES ($1, 'ONLINE', NOW())
            ON CONFLICT (box_id) DO UPDATE SET status = 'ONLINE', last_seen = NOW()
            """,
            payload.box_id,
        )

    try:
        await pool.execute(
            """
            UPDATE alerts
            SET status = 'Resolved',
                resolved_at = NOW(),
                resolved_by = 'Auto-Recovery (Device Online)',
                resolution_note = 'อุปกรณ์กลับมาเชื่อมต่อและส่งข้อมูลสดตามปกติ'
            WHERE box_id = $1 AND status IN ('Active', 'Acknowledged', 'In progress')
              AND (message LIKE '%ขาดการเชื่อมต่อ%' OR message LIKE '%Offline%')
            """,
            payload.box_id,
        )
    except Exception:
        pass

    # 2. บันทึกค่าเซนเซอร์ — เชื่อมต่อกับ active training session อัตโนมัติ (ถ้ามี)
    # The DB decides which session a frame belongs to. The firmware only refreshes its cached
    # session id every ~10 s, so after "stop" it can still send the old id; a frame is tagged only
    # while that session is still open (frames sent after the end must not leak into the dataset).
    active_session_id = None
    session_started_at = None
    session_label = ""
    session_row = await pool.fetchrow(
        "SELECT id, started_at, label FROM training_sessions "
        "WHERE box_id = $1 AND ended_at IS NULL AND ($2::int IS NULL OR id = $2) "
        "ORDER BY started_at DESC LIMIT 1",
        payload.box_id,
        payload.session_id,
    )
    if session_row and session_row.get("id") is not None:
        active_session_id = session_row["id"]
        session_started_at = session_row.get("started_at")
        session_label = session_row.get("label") or ""

    # Phase W3 Provenance & Validity Tracking
    is_valid = True
    val_reasons = []
    # กรองค่าขยะ I2C bus error frames / Outliers (เช่น 64319, 39064, 32800)
    # ป้องกันไม่ให้สัญญาณรบกวนฮาร์ดแวร์หลุดเข้าไปทำให้ AI ทายแอลกอฮอล์ผิดพลาด
    if payload.tvoc is not None and (payload.tvoc > 3000 or payload.tvoc < 0):
        is_valid = False
        val_reasons.append("TVOC_OUTLIER")
        payload.tvoc = None
    if payload.eco2 is not None and (payload.eco2 > 10000 or payload.eco2 < 400):
        is_valid = False
        val_reasons.append("ECO2_OUT_OF_RANGE")
        payload.eco2 = None
    if payload.temp is not None and payload.temp < -10:
        is_valid = False
        val_reasons.append("TEMP_ERROR")
        payload.temp = None
    if payload.rh is not None and payload.rh < 0:
        is_valid = False
        val_reasons.append("RH_ERROR")
        payload.rh = None
    # ADC has a hard 12-bit domain.  Do not store or train on impossible MQ
    # frames, because they otherwise bias the classifier toward alcohol.
    for field in ("mq2", "mq3", "mq135", "mq8"):
        value = getattr(payload, field)
        if value is not None and not 0 <= value <= 4095:
            is_valid = False
            val_reasons.append(f"{field.upper()}_ADC_CLIPPED")
            setattr(payload, field, None)
    if payload.no2 is not None and payload.no2 < 0:
        payload.no2 = 0
    if payload.nh3 is not None and payload.nh3 < 0:
        payload.nh3 = 0

    val_reason_str = ";".join(val_reasons) if val_reasons else "PASS"

    row = await pool.fetchrow(
        """
        INSERT INTO sensor_readings
            (box_id, temp, rh, pm25, tvoc, eco2, mq2, mq3, mq135, mq8, mics_co, no2, nh3, session_id,
             is_valid, validation_reason, firmware_ver, model_ver, seq_no, wifi_rssi, free_heap_kb, reset_reason)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22)
        RETURNING id
        """,
        payload.box_id,
        payload.temp, payload.rh, payload.pm25, payload.tvoc, payload.eco2,
        payload.mq2, payload.mq3, payload.mq135, payload.mq8, payload.mics_co, payload.no2, payload.nh3,
        active_session_id,
        is_valid, val_reason_str, payload.firmware_ver, payload.model_ver,
        payload.seq_no, payload.wifi_rssi, payload.free_heap_kb, payload.reset_reason
    )
    reading_id = row["id"]

    # 3. AI Predict
    reading_dict = payload.model_dump()
    ai_result = predict(reading_dict)
    mq3_quality_ok, mq3_quality_reason = _mq3_quality(payload)
    ai_result["mq3_quality_ok"] = mq3_quality_ok
    ai_result["mq3_quality_reason"] = mq3_quality_reason

    # 4. บันทึกผล AI ลง DB. Without a result the reading simply has no ai_predictions row
    # (both columns are NOT NULL, and an invented value would look like a real prediction).
    if ai_result["available"]:
        await pool.execute(
            """
            INSERT INTO ai_predictions (box_id, reading_id, prediction, confidence)
            VALUES ($1, $2, $3, $4)
            """,
            payload.box_id, reading_id,
            ai_result["prediction"], ai_result["confidence"],
        )

    # Status history and per-sensor operating hours are independent of AI (must never break /api/ingest).
    try:
        await _record_sensor_runtime(pool, payload.box_id, payload)
    except Exception as e:
        print(f"[Sensor Runtime Notice] {e}")

    # 5. Auto Alert (suppressed automatically during active Data Collection / Auto-Test & Purge)
    if not is_experiment_alert_muted(
        payload.box_id,
        has_active_session=(active_session_id is not None),
        session_started_at=session_started_at,
    ):
        await _auto_alert(pool, payload.box_id, reading_id, reading_dict, ai_result)

    # 6. Check OTA Firmware for ESP32 (SEC-03: Never embed device_token in URL query string)
    ota_info = _load_ota_meta()
    is_ota_avail = bool(ota_info.get("available", False) and OTA_BIN_PATH.exists())
    ota_download_url = ota_info.get("url", "") or ""

    ota_resp = {
        "available": is_ota_avail,
        "version": ota_info.get("version", "") or "",
        "url": ota_download_url,
        "sha256": ota_info.get("sha256", "") or "",
        "rollback": bool(ota_info.get("rollback", False)),
    }

    # Auto-mark SUCCESS if device reports matching active OTA firmware
    if payload.firmware_ver and ota_info.get("version") == payload.firmware_ver:
        if pool:
            try:
                await pool.execute(
                    "UPDATE devices SET last_ota_status = 'SUCCESS', last_ota_error = NULL WHERE box_id = $1 AND (last_ota_status IS NULL OR last_ota_status != 'SUCCESS')",
                    payload.box_id
                )
            except Exception:
                pass

    # 7. Sync PM10, Ratiometric mics_vdd & Fan State (GPIO 26, GPIO 4)
    if payload.box_id not in _box_experiment_extras:
        _box_experiment_extras[payload.box_id] = {"pm10": None, "mics_vdd": None, "hw_rev": "PROTO"}
    if payload.pm10 is not None and payload.pm10 >= 0:
        _box_experiment_extras[payload.box_id]["pm10"] = payload.pm10
    if payload.mics_vdd is not None and 2500 <= payload.mics_vdd <= 3600:
        _box_experiment_extras[payload.box_id]["mics_vdd"] = payload.mics_vdd
    if payload.hw_rev:
        _box_experiment_extras[payload.box_id]["hw_rev"] = payload.hw_rev

    fan_state_entry = _box_fan_states.get(payload.box_id)
    if not fan_state_entry:
        fan_state_entry = {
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
        _box_fan_states[payload.box_id] = fan_state_entry

    fan_control_resp = {
        "apply": False,
        "fan2": fan_state_entry["fan2"],
        "fan3": fan_state_entry["fan3"],
        "auto_mode": fan_state_entry["auto_mode"],
        "active_low": fan_state_entry.get("active_low", True),
        "command_id": fan_state_entry.get("command_id"),
    }
    now_ts = time.time()
    if fan_state_entry.get("apply_pending"):
        fan_control_resp["apply"] = True
        fan_state_entry["apply_pending"] = False
        fan_state_entry["delivered_ts"] = now_ts
        if pool:
            try:
                await pool.execute(
                    """
                    INSERT INTO maintenance_state (key, state, updated_at)
                    VALUES ($1, $2::jsonb, NOW())
                    ON CONFLICT (key) DO UPDATE SET state = EXCLUDED.state, updated_at = NOW()
                    """,
                    f"fans:{payload.box_id}", json.dumps(fan_state_entry),
                )
            except Exception:
                pass
    else:
        # ซิ้งสถานะพัดลมบนเว็บให้ตรงกับฮาร์ดแวร์จริงจาก ESP32 เสมอ (เว้นช่วง 6 วิหลังส่งคำสั่งจากเว็บเพื่อรอ ESP32 ทำงาน)
        delivered_ts = float(fan_state_entry.get("delivered_ts") or 0)
        if (now_ts - delivered_ts) > 6.0 and (
            payload.fan2 is not None or payload.fan3 is not None
        ):
            new_f2 = bool(payload.fan2) if payload.fan2 is not None else bool(fan_state_entry.get("fan2", False))
            new_f3 = bool(payload.fan3) if payload.fan3 is not None else bool(fan_state_entry.get("fan3", False))
            changed = (
                new_f2 != bool(fan_state_entry.get("fan2", False))
                or new_f3 != bool(fan_state_entry.get("fan3", False))
            )
            if changed:
                fan_state_entry["fan2"] = new_f2
                fan_state_entry["fan3"] = new_f3
                fan_state_entry["preset"] = "HARDWARE_SYNC" if (new_f2 or new_f3) else "STAGE1_BASELINE_OFF"
                fan_state_entry["updated_at"] = datetime.now(timezone.utc).isoformat()
                _dashboard_cache.clear()
                if pool:
                    try:
                        await pool.execute(
                            """
                            INSERT INTO maintenance_state (key, state, updated_at)
                            VALUES ($1, $2::jsonb, NOW())
                            ON CONFLICT (key) DO UPDATE SET state = EXCLUDED.state, updated_at = NOW()
                            """,
                            f"fans:{payload.box_id}", json.dumps(fan_state_entry),
                        )
                    except Exception:
                        pass

    return {
        "status": "ok",
        "reading_id": reading_id,
        "ai": ai_result,
        "ota": ota_resp,
        "fan_control": fan_control_resp,
        # Session piggyback (firmware >= 1.4.0): 0 = no open session. Lets the box follow
        # start/stop on the next frame instead of blocking on /api/active-session every 10 s.
        "session_id": int(active_session_id or 0),
        "session_label": session_label if active_session_id else "",
    }
