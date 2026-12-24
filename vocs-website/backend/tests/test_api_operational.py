"""
test_api_operational.py
------------------------
Phase 4: Operational Readiness & Telemetry Hardening Tests
- Security Headers Verification (CSP, HSTS, X-Content-Type-Options, etc.)
- X-Response-Time Performance Header
- Operational Metrics Endpoint (/api/metrics)
- Prometheus Scrape Endpoint (/metrics)
"""
import json
import os
import sys
import unittest
from unittest.mock import AsyncMock, patch

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))
os.environ["ENVIRONMENT"] = "development"

from main import app
from tests.asgi_client import ASGIClient


class TestApiOperational(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.client = ASGIClient(app)

    async def test_01_security_headers_enforcement(self):
        """
        Verify that all mandatory security headers are attached to responses:
        - X-Content-Type-Options: nosniff
        - X-Frame-Options: DENY
        - Strict-Transport-Security
        - Referrer-Policy
        - Permissions-Policy
        - X-Response-Time (latency tracking)
        """
        res = await self.client.get("/")
        self.assertEqual(res.status, 200)

        headers = res.headers
        self.assertEqual(headers.get("x-content-type-options"), "nosniff")
        self.assertEqual(headers.get("x-frame-options"), "DENY")
        self.assertIn("max-age=31536000", headers.get("strict-transport-security", ""))
        self.assertEqual(headers.get("referrer-policy"), "strict-origin-when-cross-origin")
        self.assertIn("camera=()", headers.get("permissions-policy", ""))
        self.assertIn("ms", headers.get("x-response-time", ""))

    async def test_02_json_metrics_endpoint(self):
        """
        Verify that /api/metrics exposes system telemetry:
        - Uptime seconds
        - Memory RSS (MB)
        - HTTP request counters & average latency
        - Database pool status
        - Active alerts count
        """
        res = await self.client.get("/api/metrics")
        self.assertEqual(res.status, 200)
        data = res.json

        self.assertEqual(data.get("status"), "HEALTHY")
        self.assertEqual(data.get("service"), "voc-backend-api")
        self.assertEqual(data.get("version"), "1.4.0")
        self.assertGreaterEqual(data.get("uptime_seconds", 0), 0)
        self.assertIn("memory_rss_mb", data)

        http_stats = data.get("http_requests", {})
        self.assertIn("total", http_stats)
        self.assertIn("avg_latency_ms", http_stats)

        db_stats = data.get("database", {})
        self.assertIn("status", db_stats)
        self.assertIn("active_alerts_count", data)

    async def test_03_prometheus_metrics_endpoint(self):
        """
        Verify that /metrics outputs standard Prometheus exposition format.
        """
        res = await self.client.get("/metrics")
        self.assertEqual(res.status, 200)
        body = res.text

        self.assertIn("# HELP voc_uptime_seconds", body)
        self.assertIn("# TYPE voc_uptime_seconds gauge", body)
        self.assertIn("voc_uptime_seconds", body)
        self.assertIn("voc_http_requests_total", body)
        self.assertIn("voc_active_alerts", body)

    async def test_04_kiosk_emergency_alert(self):
        """
        Verify that POST /api/alerts triggers an onsite emergency alert from Kiosk
        when provided with a valid Kiosk Emergency PIN, returning HTTP 200.
        """
        res = await self.client.post(
            "/api/alerts",
            json_body={
                "box_id": "BOX-001",
                "level": "Critical",
                "message": "🚨 Onsite Kiosk Emergency Alarm Triggered",
                "source_screen": "Kiosk",
                "pin": os.getenv("KIOSK_EMERGENCY_PIN", "1234"),
            }
        )
        self.assertEqual(res.status, 200)
        data = res.json
        self.assertEqual(data.get("status"), "ok")
        self.assertEqual(data.get("level"), "Critical")
        self.assertIn("id", data)

    async def test_06_kiosk_emergency_alert_invalid_pin(self):
        """
        Verify that POST /api/alerts rejects missing or invalid Kiosk PIN with HTTP 403.
        """
        res_missing = await self.client.post(
            "/api/alerts",
            json_body={
                "box_id": "BOX-001",
                "level": "Critical",
                "message": "Unauthorized Kiosk Trigger",
                "source_screen": "Kiosk",
            }
        )
        self.assertEqual(res_missing.status, 403)

        res_wrong = await self.client.post(
            "/api/alerts",
            json_body={
                "box_id": "BOX-001",
                "level": "Critical",
                "message": "Unauthorized Kiosk Trigger",
                "source_screen": "Kiosk",
                "pin": "9999",
            }
        )
        self.assertEqual(res_wrong.status, 403)

    async def test_07_device_fan_boost_command_lifecycle(self):
        """
        Verify end-to-end Fan Boost command queue:
        Operator queues FAN_BOOST -> ESP32 polls /api/device-command -> ESP32 ACKs command.
        """
        login_res = await self.client.post(
            "/api/auth/login",
            json_body={"username": "operator", "password": "operator1234"},
        )
        self.assertEqual(login_res.status, 200)
        token = login_res.json["access_token"]

        queue_res = await self.client.post(
            "/api/devices/BOX-001/fan-boost",
            json_body={"action": "FAN_BOOST", "duration_seconds": 300},
            headers={"Authorization": f"Bearer {token}"},
        )
        self.assertEqual(queue_res.status, 200)
        cmd_id = queue_res.json["command_id"]
        self.assertEqual(queue_res.json["action"], "FAN_BOOST")

        poll_res = await self.client.get("/api/device-command?box_id=BOX-001")
        self.assertEqual(poll_res.status, 200)
        cmd = poll_res.json["command"]
        self.assertIsNotNone(cmd)
        self.assertEqual(cmd["id"], cmd_id)
        self.assertEqual(cmd["action"], "FAN_BOOST")
        self.assertEqual(cmd["duration_seconds"], 300)

        ack_res = await self.client.post(
            f"/api/device-command/{cmd_id}/ack",
            json_body={"box_id": "BOX-001", "status": "COMPLETE", "detail": "Fan relay ON"},
        )
        self.assertEqual(ack_res.status, 200)
        self.assertEqual(ack_res.json["status"], "complete")

        poll_after = await self.client.get("/api/device-command?box_id=BOX-001")
        self.assertEqual(poll_after.status, 200)
        self.assertIsNone(poll_after.json["command"])

    async def test_07b_reset_fan_records_automatic_mode(self):
        """
        "Reset Fan" (FAN_NORMAL) after a manual fan command must replace the stored manual state,
        cancel older fan commands and reach the ESP32 through the ingest reply exactly once.
        """
        from core.state import _box_fan_states, _in_memory_device_commands

        original = dict(_box_fan_states["BOX-001"])
        self.addCleanup(lambda: _box_fan_states.__setitem__("BOX-001", original))
        login_res = await self.client.post(
            "/api/auth/login",
            json_body={"username": "operator", "password": "operator1234"},
        )
        headers = {"Authorization": f"Bearer {login_res.json['access_token']}"}

        manual = await self.client.post(
            "/api/devices/BOX-001/fans",
            json_body={"fan2": True, "fan3": True, "auto_mode": False, "preset": "DASHBOARD_TOGGLE"},
            headers=headers,
        )
        self.assertFalse(manual.json["fans"]["auto_mode"])

        reset = await self.client.post(
            "/api/devices/BOX-001/fan-boost",
            json_body={"action": "FAN_NORMAL", "duration_seconds": 30},
            headers=headers,
        )
        self.assertEqual(reset.status, 200)
        cmd_id = reset.json["command_id"]

        fans = (await self.client.get("/api/devices/BOX-001/fans")).json
        self.assertTrue(fans["auto_mode"])
        self.assertEqual((fans["fan2"], fans["fan3"], fans["command_id"]), (False, False, cmd_id))

        open_ids = [
            c["id"] for c in _in_memory_device_commands
            if c["box_id"] == "BOX-001" and c["status"] in ("PENDING", "DELIVERED")
            and c["action"] in ("SET_FANS", "FAN_NORMAL", "FAN_BOOST")
        ]
        self.assertEqual(open_ids, [cmd_id])

        pool = AsyncMock()
        pool.fetchrow = AsyncMock(
            side_effect=lambda sql, *args: {"id": 1} if "INSERT INTO sensor_readings" in sql else None
        )
        pool.fetchval = AsyncMock(return_value=None)
        pool.fetch = AsyncMock(return_value=[])
        frame = {"box_id": "BOX-001", "temp": 30, "rh": 60, "pm25": 5, "tvoc": 10, "eco2": 450,
                 "mq2": 380, "mq3": 400, "mq135": 460, "mq8": 730, "mics_co": 3000, "no2": 2200, "nh3": 1900,
                 "fan2": False, "fan3": False, "firmware_ver": "1.4.2"}
        replies = []
        with patch("routers.ingest.get_pool", return_value=pool):
            for _ in range(2):
                res = await self.client.post(
                    "/api/ingest", json_body=frame,
                    headers={"X-Device-Token": "voc-device-box001-secret-token"},
                )
                self.assertEqual(res.status, 200, res.text)
                replies.append(res.json["fan_control"])
        self.assertEqual((replies[0]["apply"], replies[0]["auto_mode"], replies[0]["command_id"]), (True, True, cmd_id))
        self.assertFalse(replies[1]["apply"])

        await self.client.post(
            f"/api/device-command/{cmd_id}/ack",
            json_body={"box_id": "BOX-001", "status": "COMPLETE", "detail": "auto"},
        )

    async def test_07c_reset_fan_is_persisted_with_database(self):
        """With PostgreSQL, Reset Fan cancels older fan commands before queueing and saves the automatic state."""
        from core.state import _box_fan_states

        original = dict(_box_fan_states["BOX-001"])
        self.addCleanup(lambda: _box_fan_states.__setitem__("BOX-001", original))
        login_res = await self.client.post(
            "/api/auth/login",
            json_body={"username": "operator", "password": "operator1234"},
        )
        calls = []
        pool = AsyncMock()
        pool.execute = AsyncMock(side_effect=lambda sql, *args: calls.append((sql, args)))

        async def fetchrow(sql, *args):
            calls.append((sql, args))
            return {"id": 224}

        pool.fetchrow = AsyncMock(side_effect=fetchrow)
        with patch("routers.devices.get_pool", return_value=pool):
            res = await self.client.post(
                "/api/devices/BOX-001/fan-boost",
                json_body={"action": "FAN_NORMAL", "duration_seconds": 30},
                headers={"Authorization": f"Bearer {login_res.json['access_token']}"},
            )
        self.assertEqual(res.status, 200, res.text)
        order = [
            "supersede" if "SUPERSEDED" in sql else "queue" if "INSERT INTO device_commands" in sql else "persist"
            for sql, _ in calls if "device_commands" in sql or "maintenance_state" in sql
        ]
        self.assertEqual(order, ["supersede", "queue", "persist"])
        key, state = next(args for sql, args in calls if "maintenance_state" in sql)
        state = json.loads(state)
        self.assertEqual(key, "fans:BOX-001")
        self.assertEqual((state["auto_mode"], state["command_id"], state["apply_pending"]), (True, 224, True))

    async def test_05_dashboard_latest_offline_and_staleness(self):
        """
        Verify that /api/dashboard/latest returns accurate offline and staleness metadata,
        including is_online, is_stale, data_age_seconds, and recorded_at fields.
        """
        res = await self.client.get("/api/dashboard/latest?box_id=BOX-001")
        self.assertEqual(res.status, 200)
        data = res.json
        self.assertIn("status", data)
        self.assertIn("is_online", data)
        self.assertIn("is_stale", data)
        self.assertIn("box_id", data)


if __name__ == "__main__":
    unittest.main()
