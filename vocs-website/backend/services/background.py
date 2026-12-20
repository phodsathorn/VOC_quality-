"""Background loops: data retention, downsampling, SLA escalation and the offline watchdog.

Moved verbatim from main.py (2026-12-20 refactor); behaviour unchanged.
"""
import asyncio
from datetime import datetime, timedelta, timezone
from db import get_pool
from line_adapter import send_escalation_alert_async
from core.config import DATA_RETENTION_DAYS, DEVICE_OFFLINE_THRESHOLD_SEC, ENABLE_AUTO_PURGE
from core.security import record_audit_event
from core.state import _in_memory_alerts, _in_memory_line_subscribers, is_experiment_alert_muted, is_ota_in_progress

async def purge_old_data_task():
    """
    Background task ควบคุมการลบข้อมูลตามนโยบาย Data Retention 5 ปี
    โดยปิดการลบอัตโนมัติเป็นค่าเริ่มต้น เพื่อความปลอดภัยตามข้อกำหนด W0/W3 ใน WEB_BACKEND_REVIEW_AND_PLAN.md
    """
    while True:
        try:
            if ENABLE_AUTO_PURGE:
                pool = await get_pool()
                if pool:
                    res = await pool.execute(
                        f"DELETE FROM sensor_readings WHERE recorded_at < NOW() - INTERVAL '{DATA_RETENTION_DAYS} days'"
                    )
                    print(f"[Purge Task] Deleted records older than {DATA_RETENTION_DAYS} days: {res}")
            else:
                print(f"[Purge Task] Auto-purge disabled. Preserving historical records for 5-year compliance retention.")
        except Exception as e:
            print(f"[Purge Task] Error: {e}")
        
        # รอ 24 ชั่วโมง (86400 วินาที) ก่อนรันรอบต่อไป
        await asyncio.sleep(86400)


# ==================================================================
# Phase W3: 5-YEAR RETENTION & DOWNSAMPLING AGGREGATOR TASK
# ==================================================================
async def downsampling_retention_task():
    """
    Phase W3: Aggregate raw high-frequency sensor readings (3-second samples)
    into hourly rollups and daily rollups for 5-year compliance storage.
    """
    while True:
        try:
            pool = await get_pool()
            if pool:
                # 1. Hourly aggregation from raw readings
                await pool.execute("""
                    INSERT INTO sensor_readings_hourly (
                        box_id, bucket_start, sample_count,
                        temp_avg, temp_min, temp_max,
                        rh_avg, rh_min, rh_max,
                        tvoc_avg, tvoc_min, tvoc_max,
                        eco2_avg, eco2_min, eco2_max,
                        pm25_avg, pm25_min, pm25_max
                    )
                    SELECT
                        box_id,
                        date_trunc('hour', recorded_at) AS bucket_start,
                        COUNT(*) AS sample_count,
                        ROUND(AVG(temp)::numeric, 2) AS temp_avg,
                        MIN(temp) AS temp_min,
                        MAX(temp) AS temp_max,
                        ROUND(AVG(rh)::numeric, 2) AS rh_avg,
                        MIN(rh) AS rh_min,
                        MAX(rh) AS rh_max,
                        ROUND(AVG(tvoc)::numeric, 2) AS tvoc_avg,
                        MIN(tvoc) AS tvoc_min,
                        MAX(tvoc) AS tvoc_max,
                        ROUND(AVG(eco2)::numeric, 2) AS eco2_avg,
                        MIN(eco2) AS eco2_min,
                        MAX(eco2) AS eco2_max,
                        ROUND(AVG(pm25)::numeric, 2) AS pm25_avg,
                        MIN(pm25) AS pm25_min,
                        MAX(pm25) AS pm25_max
                    FROM sensor_readings
                    WHERE recorded_at >= NOW() - INTERVAL '48 hours'
                      AND recorded_at < NOW() - INTERVAL '2 minutes'
                    GROUP BY box_id, date_trunc('hour', recorded_at)
                    ON CONFLICT (box_id, bucket_start) DO UPDATE SET
                        sample_count = EXCLUDED.sample_count,
                        temp_avg = EXCLUDED.temp_avg,
                        temp_min = LEAST(sensor_readings_hourly.temp_min, EXCLUDED.temp_min),
                        temp_max = GREATEST(sensor_readings_hourly.temp_max, EXCLUDED.temp_max),
                        rh_avg = EXCLUDED.rh_avg,
                        rh_min = LEAST(sensor_readings_hourly.rh_min, EXCLUDED.rh_min),
                        rh_max = GREATEST(sensor_readings_hourly.rh_max, EXCLUDED.rh_max),
                        tvoc_avg = EXCLUDED.tvoc_avg,
                        tvoc_min = LEAST(sensor_readings_hourly.tvoc_min, EXCLUDED.tvoc_min),
                        tvoc_max = GREATEST(sensor_readings_hourly.tvoc_max, EXCLUDED.tvoc_max),
                        eco2_avg = EXCLUDED.eco2_avg,
                        eco2_min = LEAST(sensor_readings_hourly.eco2_min, EXCLUDED.eco2_min),
                        eco2_max = GREATEST(sensor_readings_hourly.eco2_max, EXCLUDED.eco2_max),
                        pm25_avg = EXCLUDED.pm25_avg,
                        pm25_min = LEAST(sensor_readings_hourly.pm25_min, EXCLUDED.pm25_min),
                        pm25_max = GREATEST(sensor_readings_hourly.pm25_max, EXCLUDED.pm25_max);
                """)

                # 2. Daily aggregation from hourly rollups
                await pool.execute("""
                    INSERT INTO sensor_readings_daily (
                        box_id, bucket_date, sample_count,
                        temp_avg, temp_min, temp_max,
                        rh_avg, rh_min, rh_max,
                        tvoc_avg, tvoc_min, tvoc_max,
                        eco2_avg, eco2_min, eco2_max,
                        pm25_avg, pm25_min, pm25_max
                    )
                    SELECT
                        box_id,
                        bucket_start::date AS bucket_date,
                        SUM(sample_count) AS sample_count,
                        ROUND(AVG(temp_avg)::numeric, 2) AS temp_avg,
                        MIN(temp_min) AS temp_min,
                        MAX(temp_max) AS temp_max,
                        ROUND(AVG(rh_avg)::numeric, 2) AS rh_avg,
                        MIN(rh_min) AS rh_min,
                        MAX(rh_max) AS rh_max,
                        ROUND(AVG(tvoc_avg)::numeric, 2) AS tvoc_avg,
                        MIN(tvoc_min) AS tvoc_min,
                        MAX(tvoc_max) AS tvoc_max,
                        ROUND(AVG(eco2_avg)::numeric, 2) AS eco2_avg,
                        MIN(eco2_min) AS eco2_min,
                        MAX(eco2_max) AS eco2_max,
                        ROUND(AVG(pm25_avg)::numeric, 2) AS pm25_avg,
                        MIN(pm25_min) AS pm25_min,
                        MAX(pm25_max) AS pm25_max
                    FROM sensor_readings_hourly
                    WHERE bucket_start >= NOW() - INTERVAL '7 days'
                    GROUP BY box_id, bucket_start::date
                    ON CONFLICT (box_id, bucket_date) DO UPDATE SET
                        sample_count = EXCLUDED.sample_count,
                        temp_avg = EXCLUDED.temp_avg,
                        temp_min = LEAST(sensor_readings_daily.temp_min, EXCLUDED.temp_min),
                        temp_max = GREATEST(sensor_readings_daily.temp_max, EXCLUDED.temp_max),
                        rh_avg = EXCLUDED.rh_avg,
                        rh_min = LEAST(sensor_readings_daily.rh_min, EXCLUDED.rh_min),
                        rh_max = GREATEST(sensor_readings_daily.rh_max, EXCLUDED.rh_max),
                        tvoc_avg = EXCLUDED.tvoc_avg,
                        tvoc_min = LEAST(sensor_readings_daily.tvoc_min, EXCLUDED.tvoc_min),
                        tvoc_max = GREATEST(sensor_readings_daily.tvoc_max, EXCLUDED.tvoc_max),
                        eco2_avg = EXCLUDED.eco2_avg,
                        eco2_min = LEAST(sensor_readings_daily.eco2_min, EXCLUDED.eco2_min),
                        eco2_max = GREATEST(sensor_readings_daily.eco2_max, EXCLUDED.eco2_max),
                        pm25_avg = EXCLUDED.pm25_avg,
                        pm25_min = LEAST(sensor_readings_daily.pm25_min, EXCLUDED.pm25_min),
                        pm25_max = GREATEST(sensor_readings_daily.pm25_max, EXCLUDED.pm25_max);
                """)
        except Exception as e:
            # Table might be preparing or offline in mock mode
            pass

        await asyncio.sleep(120)  # Runs every 2 minutes


# ==================================================================
# SLA TIMER & ESCALATION QUEUE MONITOR (Phase W2 SLA Engine)
# ==================================================================
async def sla_escalation_monitor_task():
    """
    Background Task ตรวจสอบ SLA Timer ของ Active Alerts ทุก 15 วินาที (Phase W2)
    - Warning: SLA 10 นาที
    - High / Critical: SLA 5 นาที
    หากไม่มีการรับทราบ (Acknowledge) ภายในกำหนด จะติดธง is_sla_breached และส่ง Escalation ผ่าน line_adapter
    """
    while True:
        try:
            pool = await get_pool()
            if pool:
                rows = await pool.fetch(
                    """
                    SELECT id, box_id, level, message, status, sla_deadline, created_at
                    FROM alerts
                    WHERE status = 'Active' AND sla_deadline IS NOT NULL AND NOW() > sla_deadline AND is_sla_breached = FALSE
                    """
                )
                for r in rows:
                    if is_experiment_alert_muted(r["box_id"]):
                        continue
                    alert_dict = dict(r)
                    alert_dict["created_at"] = alert_dict["created_at"].isoformat() if hasattr(alert_dict["created_at"], "isoformat") else str(alert_dict["created_at"])
                    await pool.execute(
                        "UPDATE alerts SET is_sla_breached = TRUE, escalated = TRUE WHERE id = $1",
                        r["id"]
                    )
                    # Fetch LINE subscribers for this box
                    try:
                        sub_rows = await pool.fetch(
                            "SELECT line_user_id FROM line_subscribers WHERE box_id = $1 AND is_active = TRUE",
                            r["box_id"]
                        )
                        subscriber_ids = [row["line_user_id"] for row in sub_rows]
                    except Exception:
                        subscriber_ids = []
                    res = await send_escalation_alert_async(alert_dict, subscriber_ids)
                    await record_audit_event(
                        action="ALERT_SLA_BREACHED",
                        resource_type="ALERT",
                        resource_id=str(r["id"]),
                        details={"level": r["level"], "box_id": r["box_id"], "line_result": res, "notified_count": len(subscriber_ids)},
                        status="BREACHED"
                    )
            else:
                now_utc = datetime.now(timezone.utc)
                for a in _in_memory_alerts:
                    if a.get("status") == "Active" and not a.get("is_sla_breached") and a.get("sla_deadline"):
                        try:
                            dl = datetime.fromisoformat(a["sla_deadline"])
                            if now_utc > dl:
                                a["is_sla_breached"] = True
                                a["escalated"] = True
                                mem_subs = [
                                    s["line_user_id"] for s in _in_memory_line_subscribers
                                    if s["box_id"] == a.get("box_id") and s["is_active"]
                                ]
                                res = await send_escalation_alert_async(a, mem_subs)
                                await record_audit_event(
                                    action="ALERT_SLA_BREACHED",
                                    resource_type="ALERT",
                                    resource_id=str(a["id"]),
                                    details={"level": a["level"], "box_id": a["box_id"], "line_result": res},
                                    status="BREACHED"
                                )
                        except Exception:
                            pass
        except Exception as e:
            print(f"[SLA Monitor Error] {e}")

        await asyncio.sleep(15)


async def check_offline_devices_once(pool) -> None:
    """Single watchdog sweep: trigger new offline alerts and keep existing open offline durations up to date."""
    if not pool:
        return
    from routers.alerts import build_offline_alert_message

    offline_rows = await pool.fetch(
        f"""
        SELECT box_id, last_seen,
               GREATEST(0, EXTRACT(EPOCH FROM (NOW() - last_seen))::int) AS seconds_offline
        FROM devices
        WHERE is_active = TRUE
          AND last_seen IS NOT NULL
          AND last_seen < NOW() - INTERVAL '{int(DEVICE_OFFLINE_THRESHOLD_SEC)} seconds'
        """
    )
    for dev in offline_rows:
        b_id = dev["box_id"]
        if is_ota_in_progress(b_id):
            continue
        sec_off = max(0, int(dev["seconds_offline"] or 0))
        msg = build_offline_alert_message(b_id, sec_off)
        existing = await pool.fetchrow(
            """
            SELECT id, message FROM alerts
            WHERE box_id = $1
              AND message LIKE '%ขาดการเชื่อมต่อ (Offline%'
              AND status IN ('Active', 'Acknowledged', 'In progress')
            ORDER BY created_at DESC
            LIMIT 1
            """,
            b_id
        )
        if existing:
            if existing.get("message") != msg:
                await pool.execute(
                    "UPDATE alerts SET message = $1 WHERE id = $2",
                    msg, existing["id"]
                )
        else:
            now_utc = datetime.now(timezone.utc)
            sla_deadline = now_utc + timedelta(minutes=10)
            row = await pool.fetchrow(
                """
                INSERT INTO alerts (box_id, level, message, status, sla_deadline, is_sla_breached, source_screen)
                VALUES ($1, 'High', $2, 'Active', $3, FALSE, 'System Watchdog')
                RETURNING id
                """,
                b_id, msg, sla_deadline
            )
            alert_id = row["id"]
            await record_audit_event(
                action="DEVICE_OFFLINE_DETECTED",
                resource_type="DEVICE",
                resource_id=b_id,
                details={"box_id": b_id, "alert_id": alert_id, "seconds_offline": sec_off},
                status="TRIGGERED"
            )
            try:
                sub_rows = await pool.fetch(
                    "SELECT line_user_id FROM line_subscribers WHERE box_id = $1 AND is_active = TRUE",
                    b_id
                )
                sub_ids = [r["line_user_id"] for r in sub_rows]
                await send_escalation_alert_async({
                    "id": alert_id,
                    "box_id": b_id,
                    "level": "High",
                    "message": msg,
                    "created_at": now_utc.isoformat()
                }, sub_ids)
            except Exception:
                pass


async def device_offline_watchdog_task():
    """
    Phase 5B: Automatic Device Offline Detection & Watchdog
    Checks all registered devices every 20 seconds. If a device has not sent
    telemetry for over DEVICE_OFFLINE_THRESHOLD_SEC (45s), an automatic High alert
    is triggered and broadcasted to LINE, and its elapsed offline duration is kept updated.
    """
    while True:
        try:
            pool = await get_pool()
            if pool:
                await check_offline_devices_once(pool)
        except Exception as e:
            print(f"[Watchdog Error] {e}")

        await asyncio.sleep(20)
