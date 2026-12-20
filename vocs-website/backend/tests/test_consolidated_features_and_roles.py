"""
test_consolidated_features_and_roles.py
---------------------------------------
Comprehensive tests (unittest/pytest compatible) for consolidated dashboard snapshot,
alerts filtering/SLA/owner-ignoring, trends p95/is_warning, export date_to full-day,
maintenance filter components/standard/work-orders, emissions year/flow, training operator/flag,
and LINE test endpoint across all 4 roles (admin, engineer, operator, viewer) + anonymous.
"""
from datetime import datetime, timedelta, timezone
import json
import os
import sys
import unittest
from unittest.mock import AsyncMock, patch
import urllib.error

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))
os.environ["ENVIRONMENT"] = "development"

import db
import main
from tests.asgi_client import ASGIClient


def _make_mock_pool():
    pool = AsyncMock()
    pool._closed = False
    pool._holders = []
    pool._maxsize = 10
    return pool


class TestConsolidatedFeaturesAndRoles(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.client = ASGIClient(main.app)
        main._dashboard_cache.clear()
        self.tokens = {}
        with patch.object(db, "_pool", None):
            for role in ("admin", "engineer", "operator", "viewer"):
                res = await self.client.post("/api/auth/login", json_body={"username": role, "password": f"{role}1234"})
                self.assertEqual(res.status, 200, f"Login failed for {role}: {res.text}")
                self.tokens[role] = res.json["access_token"]
        self.client.clear_auth_token()

    def _auth(self, role: str):
        self.client.set_auth_token(self.tokens[role])

    # ------------------------------------------------------------------
    # 1. Consolidated GET /api/dashboard/latest
    # ------------------------------------------------------------------
    async def test_01_dashboard_latest_consolidated_snapshot(self):
        now_utc = datetime.now(timezone.utc)
        mock_pool = _make_mock_pool()

        async def _fetchrow(sql, *args):
            if "maintenance_state" in sql and "system_config" in sql:
                return {
                    "state": json.dumps({
                        "thresholds": {
                            "tvoc": {"warn": 150, "crit": 350, "duration": 20, "hyst": 15},
                            "mics": {"warn": 500, "crit": 250, "duration": 12, "hyst": 30},
                        }
                    })
                }
            if "FROM devices" in sql:
                return {
                    "box_id": "BOX-001",
                    "last_seen": now_utc - timedelta(seconds=5),
                    "firmware": "2.0.0",
                    "model_ver": "v2.1",
                }
            if "FROM sensor_readings" in sql:
                return {
                    "recorded_at": now_utc - timedelta(seconds=5),
                    "temp": 29.5,
                    "rh": 60.0,
                    "pm25": 25.0,  # AQI -> 75 (Moderate)
                    "tvoc": 180.0,  # >= 150 warn
                    "eco2": 500.0,
                    "mq2": 1000,
                    "mq3": 900,
                    "mq135": 800,
                    "mq8": 700,
                    "mics_co": 400,  # <= 500 warn (inverse mV)
                    "no2": 300,
                    "nh3": 200,
                }
            if "FROM ai_predictions" in sql:
                return {"prediction": "ETHANOL", "confidence": 0.92}
            return None

        async def _fetch(sql, *args):
            if "GROUP BY level" in sql:
                return [{"level": "Warning", "cnt": 2}]
            if "FROM alerts" in sql:
                return [{
                    "id": 101,
                    "box_id": "BOX-001",
                    "level": "Warning",
                    "message": "TVOC สูงเกินปกติ: 180.0",
                    "status": "Active",
                    "created_at": now_utc - timedelta(minutes=2),
                    "time": "12:00:00",
                    "remaining_sla_seconds": 480,
                }]
            if "FROM devices d" in sql:
                return [{"id": "BOX-001", "status": "ONLINE", "firmware": "2.0.0", "model": "v2.1",
                         "last_ota_status": "IDLE", "last_ota_error": None, "wifi_rssi": -55,
                         "free_heap_kb": 180, "last_seen": "Just now"}]
            return []

        mock_pool.fetchrow.side_effect = _fetchrow
        mock_pool.fetch.side_effect = _fetch

        with patch.object(db, "_pool", mock_pool):
            res = await self.client.get(
                "/api/dashboard/latest",
                params={
                    "box_id": "BOX-001",
                    "include_alerts": "true",
                    "include_devices": "true",
                    "include_maintenance": "true",
                },
            )

        self.assertEqual(res.status, 200, res.text)
        data = res.json
        self.assertEqual(data["status"], "ONLINE")
        self.assertFalse(data["is_stale"])
        self.assertEqual(data["aqi"]["value"], 75)
        self.assertEqual(data["aqi"]["category"], "Moderate")
        self.assertEqual(len(data["radar_points"]), 6)
        self.assertTrue(len(data["compound_distribution"]) >= 5)
        self.assertIn("mics", data["probe_statuses"])
        self.assertEqual(data["probe_statuses"]["mics"]["status"], "warning")
        self.assertEqual(data["probe_statuses"]["mics"]["duration"], 12.0)
        self.assertEqual(data["probe_statuses"]["mics"]["hyst"], 30.0)
        self.assertEqual(data["probe_statuses"]["tvoc"]["status"], "warning")
        self.assertIn("fan", data)
        self.assertEqual(data["alerts_summary"]["total"], 2)
        self.assertEqual(len(data["alerts"]), 1)
        self.assertEqual(len(data["devices"]), 1)
        self.assertIn("filter", data["maintenance"])
        self.assertIn("hepa", data["maintenance"]["filter"]["components"])

    # ------------------------------------------------------------------
    # 2. Alerts: filtering, SLA, rule, 5-stage actors, ignore owner
    # ------------------------------------------------------------------
    async def test_02_alerts_filtering_sla_rule_and_ignore_owner(self):
        now_utc = datetime.now(timezone.utc)
        original_alerts = list(main._in_memory_alerts)
        try:
            main._in_memory_alerts.clear()
            main._in_memory_alerts.extend([
                {
                    "id": 9001,
                    "box_id": "BOX-001",
                    "level": "Critical",
                    "message": "TVOC สูงเกินวิกฤต: 450",
                    "status": "Active",
                    "created_at": (now_utc - timedelta(minutes=10)).isoformat(),
                    "sla_deadline": (now_utc - timedelta(minutes=5)).isoformat(),
                    "source_screen": "Sensor Threshold",
                },
                {
                    "id": 9002,
                    "box_id": "BOX-001",
                    "level": "Warning",
                    "message": "PM25 สูงเกินปกติ: 40",
                    "status": "Active",
                    "created_at": now_utc.isoformat(),
                    "sla_deadline": (now_utc + timedelta(minutes=10)).isoformat(),
                    "source_screen": "Sensor Threshold",
                },
            ])

            with patch.object(db, "_pool", None):
                res = await self.client.get(
                    "/api/alerts",
                    params={
                        "include_summary": "true",
                        "level": "Critical",
                        "search": "TVOC",
                        "page": 1,
                        "limit": 10,
                    },
                )
                self.assertEqual(res.status, 200, res.text)
                body = res.json
                self.assertEqual(body["total"], 1)
                self.assertIn("summary", body)
                item = body["items"][0]
                self.assertEqual(item["rule"], "THRESHOLD_TVOC")
                self.assertTrue(item["is_sla_breached"])
                for actor_key in ("acknowledged_by", "in_progress_by", "resolved_by", "verified_by"):
                    self.assertIn(actor_key, item)

                # Viewer cannot mutate alerts (403); anonymous gets 401
                self.client.clear_auth_token()
                r_anon = await self.client.patch("/api/alerts/9001/acknowledge", json_body={"owner": "spoofed"})
                self.assertEqual(r_anon.status, 401)

                self._auth("viewer")
                r_viewer = await self.client.patch("/api/alerts/9001/acknowledge", json_body={"owner": "spoofed"})
                self.assertEqual(r_viewer.status, 403)

                # Operator acknowledges -> owner ignored, records "operator"
                self._auth("operator")
                r_ack = await self.client.patch("/api/alerts/9001/acknowledge", json_body={"owner": "spoofed_owner"})
                self.assertEqual(r_ack.status, 200)
                self.assertEqual(main._in_memory_alerts[0]["acknowledged_by"], "operator")

                r_prog = await self.client.patch("/api/alerts/9001/in-progress", json_body={"owner": "spoofed_owner"})
                self.assertEqual(r_prog.status, 200)
                self.assertEqual(main._in_memory_alerts[0]["in_progress_by"], "operator")

                r_res = await self.client.patch("/api/alerts/9001/resolve", json_body={"owner": "spoofed_owner", "note": "fixed"})
                self.assertEqual(r_res.status, 200)
                self.assertEqual(r_res.json["resolved_by"], "operator")

                # Engineer verifies -> owner ignored, records "engineer"
                self._auth("engineer")
                r_ver = await self.client.patch("/api/alerts/9001/verify", json_body={"owner": "spoofed_owner"})
                self.assertEqual(r_ver.status, 200)
                self.assertEqual(r_ver.json["verified_by"], "engineer")

                # Admin resolve-all -> owner ignored, records "admin"
                self._auth("admin")
                r_all = await self.client.post("/api/alerts/resolve-all", json_body={"owner": "spoofed_owner"})
                self.assertEqual(r_all.status, 200)
                self.assertEqual(main._in_memory_alerts[1]["resolved_by"], "admin")
        finally:
            main._in_memory_alerts.clear()
            main._in_memory_alerts.extend(original_alerts)

    # ------------------------------------------------------------------
    # 3. Trends p95 & is_warning + _fetch_export_records date_to full day
    # ------------------------------------------------------------------
    async def test_03_readings_trends_and_export_date_to(self):
        captured = {}
        mock_pool = _make_mock_pool()

        async def _fetch(sql, *args):
            captured["sql"] = sql
            captured["args"] = args
            if "percentile_cont(0.95)" in sql:
                return [{
                    "timestamp": "2026-12-08 10:00",
                    "sample_count": 60,
                    "tvoc_avg": 120.0,
                    "tvoc_min": 80.0,
                    "tvoc_max": 250.0,
                    "tvoc_p95": 230.0,
                    "eco2_avg": 500.0,
                    "eco2_min": 400.0,
                    "eco2_max": 600.0,
                    "eco2_p95": 590.0,
                    "pm25_avg": 15.0,
                    "pm25_min": 10.0,
                    "pm25_max": 20.0,
                    "pm25_p95": 19.0,
                    "temp_avg": 30.0,
                    "rh_avg": 60.0,
                }]
            return []

        mock_pool.fetch.side_effect = _fetch

        with patch.object(db, "_pool", mock_pool):
            res = await self.client.get(
                "/api/readings/trends",
                params={"box_id": "BOX-001", "date_from": "2026-12-01", "date_to": "2026-12-08"},
            )
            self.assertEqual(res.status, 200, res.text)
            from datetime import datetime as _dt, timedelta as _td, timezone as _tz
            expected_end = _dt(2026, 12, 8, 23, 59, 59, 999999, tzinfo=_tz(_td(hours=7)))
            self.assertIn("percentile_cont(0.95)", captured["sql"])
            self.assertIn(expected_end, captured["args"])
            row = res.json[0]
            self.assertEqual(row["p95"], 230.0)
            self.assertTrue(row["is_warning"])

            # Verify _fetch_export_records date_to includes full day as tz-aware datetime
            await main._fetch_export_records(box_id="BOX-001", date_from="2026-12-01", date_to="2026-12-08")
            self.assertIn(expected_end, captured["args"])

    # ------------------------------------------------------------------
    # 4. Maintenance: filter components, calibrate standard, work orders
    # ------------------------------------------------------------------
    async def test_04_maintenance_components_standard_and_work_orders(self):
        with patch.object(db, "_pool", None):
            st_res = await self.client.get("/api/maintenance/status")
            self.assertEqual(st_res.status, 200)
            f_data = st_res.json["filter"]
            for comp in ("hepa", "carbon", "uv"):
                self.assertIn(comp, f_data["components"])
                self.assertIn("hi", f_data["components"][comp])

            # Calibrate with standard: viewer & operator 403, engineer & admin 200
            for role, expected in (("viewer", 403), ("operator", 403), ("engineer", 200), ("admin", 200)):
                self._auth(role)
                cal_res = await self.client.post("/api/maintenance/calibrate/mq2", json_body={"standard": "Span-50ppm"})
                self.assertEqual(cal_res.status, expected)
                if expected == 200:
                    self.assertEqual(cal_res.json["standard"], "Span-50ppm")
                    self.assertEqual(main._MAINTENANCE_STATE["sensors"]["mq2"]["lastStandard"], "Span-50ppm")

            # Work orders: persist assignee, due_date, priority, notes, performed_by
            self._auth("operator")
            wo_forbidden = await self.client.post(
                "/api/maintenance/work-orders",
                json_body={"box_id": "BOX-001", "task_type": "PM", "title": "Test"},
            )
            self.assertEqual(wo_forbidden.status, 403)

            self._auth("engineer")
            wo_res = await self.client.post(
                "/api/maintenance/work-orders",
                json_body={
                    "box_id": "BOX-001",
                    "task_type": "CALIBRATION",
                    "title": "Quarterly Check",
                    "checklist": {"assignee": "eng_a", "due_date": "2026-12-31", "priority": "HIGH"},
                    "notes": "All good",
                },
            )
            self.assertEqual(wo_res.status, 200, wo_res.text)
            self.assertEqual(wo_res.json["performed_by"], "engineer")
            self.assertEqual(wo_res.json["checklist"]["assignee"], "eng_a")
            self.assertEqual(wo_res.json["checklist"]["due_date"], "2026-12-31")
            self.assertEqual(wo_res.json["checklist"]["priority"], "HIGH")
            self.assertEqual(wo_res.json["notes"], "All good")

    # ------------------------------------------------------------------
    # 5. Emissions year + flow, Training operator/flag, LINE test
    # ------------------------------------------------------------------
    async def test_05_emissions_training_and_line_test(self):
        mock_pool = _make_mock_pool()
        captured_insert = {}

        async def _fetchval(sql, *args):
            captured_insert["sql"] = sql
            captured_insert["args"] = args
            return 55

        async def _fetchrow(sql, *args):
            if "FROM users" in sql and args:
                id_map = {1: "admin", 2: "engineer", 3: "operator", 4: "viewer"}
                uname = id_map.get(args[0], str(args[0]))
                return {
                    "id": args[0] if isinstance(args[0], int) else 1,
                    "username": uname,
                    "role": uname,
                    "full_name": uname,
                    "site": "Main Plant",
                    "assigned_boxes": ["BOX-001", "BOX-002"],
                    "is_active": True,
                }
            if "FROM exhaust_stacks" in sql:
                return {"stack_id": "STACK-01", "flow_rate_m3_h": 12500.0, "is_verified_cems": True}
            if "FROM emission_permits" in sql:
                return {"permit_no": "P1", "max_annual_kg": 5000.0, "concentration_limit_mg_m3": 150.0}
            if "FROM stack_measurements" in sql:
                return None  # No measurement -> must preserve stack's 12500.0 flow_rate_m3_h
            if "INSERT INTO training_sessions" in sql:
                return {
                    "id": 77,
                    "label": "ETHANOL",
                    "started_at": datetime.now(timezone.utc),
                    "target_ppm": 50.0,
                    "liquid_volume": 1.0,
                    "volume_unit": "mL",
                    "chamber_volume_l": 5.0,
                    "operator": args[7],
                    "quality_flag": "OK",
                }
            if "UPDATE training_sessions SET quality_flag" in sql:
                return {"id": 77, "label": "ETHANOL", "quality_flag": args[1]}
            return None

        mock_pool.fetchval.side_effect = _fetchval
        mock_pool.fetchrow.side_effect = _fetchrow

        with patch.object(db, "_pool", mock_pool):
            # Emissions: upload for 2024
            self._auth("operator")
            em_403 = await self.client.post(
                "/api/emissions/stack-measurement",
                json_body={
                    "stack_id": "STACK-01", "pollutant": "Total VOCs (as Carbon)",
                    "concentration_mg_m3": 20.0, "verified_flow_m3_h": 12000.0,
                    "operating_hours_annual": 2000.0, "lab_cert_id": "CERT-2024", "is_accredited_lab": True,
                    "year": 2024,
                },
            )
            self.assertEqual(em_403.status, 403)

            self._auth("engineer")
            em_ok = await self.client.post(
                "/api/emissions/stack-measurement",
                json_body={
                    "stack_id": "STACK-01", "pollutant": "Total VOCs (as Carbon)",
                    "concentration_mg_m3": 20.0, "verified_flow_m3_h": 12000.0,
                    "operating_hours_annual": 2000.0, "lab_cert_id": "CERT-2024", "is_accredited_lab": True,
                    "year": 2024,
                },
            )
            self.assertEqual(em_ok.status, 200, em_ok.text)
            self.assertEqual(em_ok.json["year"], 2024)
            self.assertEqual(captured_insert["args"][1].year, 2024)

            # Yearly report with no measurement preserves configured flow_rate_m3_h
            rep_res = await self.client.get("/api/reports/yearly-emissions", params={"year": 2025, "stack_id": "STACK-01"})
            self.assertEqual(rep_res.status, 200)
            self.assertEqual(rep_res.json["calculation"]["flow_rate_m3_h"], 12500.0)

            # Training: create with operator, flag via PATCH & POST, viewer 403
            self._auth("viewer")
            tr_403 = await self.client.post("/api/training/sessions", json_body={"box_id": "BOX-001", "label": "ETHANOL"})
            self.assertEqual(tr_403.status, 403)

            self._auth("operator")
            tr_ok = await self.client.post(
                "/api/training/sessions",
                json_body={"box_id": "BOX-001", "label": "ETHANOL", "operator": "op_custom"},
            )
            self.assertEqual(tr_ok.status, 200, tr_ok.text)
            self.assertEqual(tr_ok.json["operator"], "op_custom")
            self.assertIsNone(tr_ok.json["sample_tag"])

            # Sample tag (e.g. "pilot") is stored in its own column and returned trimmed,
            # never replaced by the DB session id.
            tr_tag = await self.client.post(
                "/api/training/sessions",
                json_body={"box_id": "BOX-001", "label": "ETHANOL", "sample_tag": "  pilot  "},
            )
            self.assertEqual(tr_tag.status, 200, tr_tag.text)
            self.assertEqual(tr_tag.json["sample_tag"], "pilot")
            insert_calls = [
                c for c in mock_pool.fetchrow.call_args_list
                if "INSERT INTO training_sessions" in c.args[0]
            ]
            self.assertEqual(insert_calls[-1].args[9], "pilot")

            fl_patch = await self.client.patch("/api/training/sessions/77/flag", json_body={"is_suspect": True})
            self.assertEqual(fl_patch.status, 200)
            self.assertTrue(fl_patch.json["is_suspect"])
            self.assertEqual(fl_patch.json["quality_flag"], "SUSPECT")

            fl_post = await self.client.post("/api/training/sessions/77/flag", json_body={"quality_flag": "OK"})
            self.assertEqual(fl_post.status, 200)
            self.assertFalse(fl_post.json["is_suspect"])

        # LINE test endpoint: RBAC, 400 unconfigured, 502 error, 200 success
        with patch.object(db, "_pool", None):
            self.client.clear_auth_token()
            self.assertEqual((await self.client.post("/api/line/test", json_body={})).status, 401)
            self._auth("viewer")
            self.assertEqual((await self.client.post("/api/line/test", json_body={})).status, 403)
            self._auth("operator")
            self.assertEqual((await self.client.post("/api/line/test", json_body={})).status, 403)

            self._auth("admin")
            orig_line = dict(main._SYSTEM_CONFIG_STATE.get("lineConfig") or {})
            try:
                main._SYSTEM_CONFIG_STATE["lineConfig"] = {"token": "", "secret": "", "groupId": ""}
                r_400 = await self.client.post("/api/line/test", json_body={})
                self.assertEqual(r_400.status, 400)

                with patch("routers.line._send_line_push", side_effect=urllib.error.URLError("network down")):
                    r_502 = await self.client.post(
                        "/api/line/test", json_body={"token": "tok123", "groupId": "grp123"}
                    )
                    self.assertEqual(r_502.status, 502)

                with patch("routers.line._send_line_push", return_value=None) as mock_push:
                    r_200 = await self.client.post(
                        "/api/line/test", json_body={"token": "tok123", "groupId": "grp123"}
                    )
                    self.assertEqual(r_200.status, 200)
                    mock_push.assert_called_once()
            finally:
                main._SYSTEM_CONFIG_STATE["lineConfig"] = orig_line


if __name__ == "__main__":
    unittest.main()
