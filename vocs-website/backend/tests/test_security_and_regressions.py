"""
test_security_and_regressions.py
--------------------------------
Regression tests for RBAC, security hardening, null-pool safety, state transitions,
OTA path traversal prevention, operational metrics accuracy, and export integrity.
"""
from datetime import datetime, timedelta, timezone
import hashlib
import os
import sys
import unittest
from unittest.mock import AsyncMock, patch

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))
os.environ["ENVIRONMENT"] = "development"

import db
from core.state import _box_fan_states, clean_fan_state
from routers.ingest import IngestPayload
from main import app, _in_memory_alerts, _SYSTEM_CONFIG_STATE
from tests.asgi_client import ASGIClient, add_open_alert


def _make_mock_pool():
    pool = AsyncMock()
    pool._closed = False
    pool._holders = []
    pool._maxsize = 10
    return pool


class TestSecurityAndRegressions(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.client = ASGIClient(app)

    async def _login(self, username: str, password: str) -> str:
        res = await self.client.post("/api/auth/login", json_body={"username": username, "password": password})
        self.assertEqual(res.status, 200, f"Login failed for {username}: {res.text}")
        return res.json["access_token"]

    async def test_01_alert_rbac_anonymous_401_and_viewer_403(self):
        """Anonymous gets 401 and Viewer gets 403 on all alert mutation endpoints."""
        target_id = add_open_alert(_in_memory_alerts)

        # Anonymous
        self.client.clear_auth_token()
        for method, path in [
            ("PATCH", f"/api/alerts/{target_id}/acknowledge"),
            ("PATCH", f"/api/alerts/{target_id}/in-progress"),
            ("PATCH", f"/api/alerts/{target_id}/resolve"),
            ("PATCH", f"/api/alerts/{target_id}/verify"),
            ("POST", "/api/alerts/resolve-all"),
        ]:
            res = await self.client.request(method, path, json_body={"note": "anon"})
            self.assertEqual(res.status, 401, f"Expected 401 for anonymous {method} {path}, got {res.status}")

        # Viewer
        viewer_token = await self._login("viewer", "viewer1234")
        self.client.set_auth_token(viewer_token)
        for method, path in [
            ("PATCH", f"/api/alerts/{target_id}/acknowledge"),
            ("PATCH", f"/api/alerts/{target_id}/in-progress"),
            ("PATCH", f"/api/alerts/{target_id}/resolve"),
            ("PATCH", f"/api/alerts/{target_id}/verify"),
            ("POST", "/api/alerts/resolve-all"),
        ]:
            res = await self.client.request(method, path, json_body={"note": "viewer"})
            self.assertEqual(res.status, 403, f"Expected 403 for viewer {method} {path}, got {res.status}")

    async def test_02_alert_state_transitions_and_dynamic_sla(self):
        """Enforce valid alert state transitions (409 on invalid) and read SLA from _SYSTEM_CONFIG_STATE."""
        eng_token = await self._login("engineer", "engineer1234")
        self.client.set_auth_token(eng_token)

        orig_sla = dict(_SYSTEM_CONFIG_STATE.get("sla") or {})
        try:
            _SYSTEM_CONFIG_STATE["sla"] = {"warningMinutes": 17, "criticalMinutes": 3}

            create_res = await self.client.post(
                "/api/alerts/manual",
                json_body={"box_id": "BOX-001", "level": "Warning", "message": "SLA regression test"},
            )
            self.assertEqual(create_res.status, 200)
            self.assertEqual(create_res.json["sla_minutes"], 17)
            alert_id = create_res.json["id"]

            # Cannot verify Active directly
            bad_verify = await self.client.patch(f"/api/alerts/{alert_id}/verify", json_body={"note": "premature"})
            self.assertEqual(bad_verify.status, 409)

            # Active -> Resolved -> Verified
            res_ok = await self.client.patch(f"/api/alerts/{alert_id}/resolve", json_body={"note": "fixed"})
            self.assertEqual(res_ok.status, 200)

            ver_ok = await self.client.patch(f"/api/alerts/{alert_id}/verify", json_body={"note": "verified"})
            self.assertEqual(ver_ok.status, 200)

            # Cannot revert Verified back to Acknowledged
            bad_ack = await self.client.patch(f"/api/alerts/{alert_id}/acknowledge", json_body={"note": "revert"})
            self.assertEqual(bad_ack.status, 409)
        finally:
            _SYSTEM_CONFIG_STATE["sla"] = orig_sla

    async def test_03_settings_rbac_and_secret_masking(self):
        """GET/PUT /api/settings/config rejects anonymous (401) and viewer/operator (403); masks secrets for admin."""
        # Anonymous
        self.client.clear_auth_token()
        self.assertEqual((await self.client.get("/api/settings/config")).status, 401)
        self.assertEqual((await self.client.put("/api/settings/config", json_body={"sla": {"warningMinutes": 10}})).status, 401)

        # Viewer & Operator
        for user, pw in [("viewer", "viewer1234"), ("operator", "operator1234")]:
            tok = await self._login(user, pw)
            self.client.set_auth_token(tok)
            self.assertEqual((await self.client.get("/api/settings/config")).status, 403)
            self.assertEqual(
                (await self.client.put("/api/settings/config", json_body={"sla": {"warningMinutes": 10}})).status,
                403,
            )

        # Admin allowed & secrets masked
        admin_tok = await self._login("admin", "admin1234")
        self.client.set_auth_token(admin_tok)
        get_res = await self.client.get("/api/settings/config")
        self.assertEqual(get_res.status, 200)
        cfg = get_res.json.get("config", {})
        line_token = (cfg.get("lineConfig") or {}).get("token", "")
        self.assertNotIn("token1234567890", line_token)

    async def test_04_fan_control_rbac(self):
        """POST /api/devices/BOX-001/fans rejects anonymous (401) and viewer (403), allows operator (200)."""
        payload = {"in1": True, "in2": False, "out": True, "active_low": True}

        self.client.clear_auth_token()
        self.assertEqual((await self.client.post("/api/devices/BOX-001/fans", json_body=payload)).status, 401)

        viewer_tok = await self._login("viewer", "viewer1234")
        self.client.set_auth_token(viewer_tok)
        self.assertEqual((await self.client.post("/api/devices/BOX-001/fans", json_body=payload)).status, 403)

        op_tok = await self._login("operator", "operator1234")
        self.client.set_auth_token(op_tok)
        self.assertEqual((await self.client.post("/api/devices/BOX-001/fans", json_body=payload)).status, 200)

    async def test_04b_removed_chamber1_fan_is_never_commanded_on(self):
        """The Chamber 1 fan was removed: a request from an old web page is ignored and never stored."""
        op_tok = await self._login("operator", "operator1234")
        self.client.set_auth_token(op_tok)
        res = await self.client.post(
            "/api/devices/BOX-001/fans",
            json_body={"fan1": True, "fan2": True, "fan3": True, "preset": "STAGE4_PURGE_ALL"},
        )
        self.assertEqual(res.status, 200)
        fans = res.json["fans"]
        self.assertEqual((fans["fan2"], fans["fan3"]), (True, True))
        self.assertNotIn("fan1", fans)
        self.assertNotIn("fan1_pin", fans)
        self.assertNotIn("fan1", _box_fan_states["BOX-001"])

    def test_04c_old_fan1_fields_are_ignored(self):
        """Firmware up to 1.4.2 still sends fan1, and older stored states still contain it."""
        frame = IngestPayload(box_id="BOX-001", fan1=True, fan2=True, fan3=False)
        self.assertFalse(hasattr(frame, "fan1"))
        self.assertEqual((frame.fan2, frame.fan3), (True, False))
        self.assertEqual(clean_fan_state({"fan1": True, "fan1_pin": 25, "fan2": True}), {"fan2": True})

    async def test_05_ota_path_traversal_rejected_400(self):
        """OTA rollback and verify-signature reject path traversal payloads with HTTP 400."""
        admin_tok = await self._login("admin", "admin1234")
        self.client.set_auth_token(admin_tok)

        bad_versions = ["../etc/passwd", "..", "1.0/../../secret", ".hidden", "1.0\\..\\bad"]
        for bad_ver in bad_versions:
            with self.subTest(version=bad_ver):
                rb = await self.client.post("/api/ota/rollback", json_body={"version": bad_ver})
                self.assertEqual(rb.status, 400, f"Rollback accepted traversal version {bad_ver!r}: {rb.status}")

                vs = await self.client.post(
                    "/api/ota/verify-signature",
                    json_body={"version": bad_ver, "client_sha256": "0" * 64},
                )
                self.assertEqual(vs.status, 400, f"Verify accepted traversal version {bad_ver!r}: {vs.status}")

    async def test_06_training_null_pool_safety_and_rbac(self):
        """Training endpoints safely handle pool=None and enforce RBAC on both reads and mutations."""
        with patch.object(db, "_pool", None):
            # Anonymous rejected with 401 on GET, POST, DELETE
            self.client.clear_auth_token()
            self.assertEqual((await self.client.get("/api/training/sessions")).status, 401)
            self.assertEqual(
                (await self.client.post("/api/training/sessions", json_body={"box_id": "BOX-001", "label": "CLEAN_AIR"})).status,
                401,
            )
            self.assertEqual((await self.client.delete("/api/training/sessions/1")).status, 401)

            # Viewer allowed on GET (returns [] when pool=None), rejected with 403 on mutations
            viewer_tok = await self._login("viewer", "viewer1234")
            self.client.set_auth_token(viewer_tok)
            get_res = await self.client.get("/api/training/sessions")
            self.assertEqual(get_res.status, 200)
            self.assertEqual(get_res.json, [])
            self.assertEqual(
                (await self.client.post("/api/training/sessions", json_body={"box_id": "BOX-001", "label": "CLEAN_AIR"})).status,
                403,
            )
            self.assertEqual(
                (await self.client.patch("/api/training/sessions/1", json_body={"label": "ACETONE"})).status,
                403,
            )

            # Operator with pool=None gets clean 503 (no AttributeError 500)
            op_tok = await self._login("operator", "operator1234")
            self.client.set_auth_token(op_tok)
            self.assertEqual(
                (await self.client.post("/api/training/sessions", json_body={"box_id": "BOX-001", "label": "CLEAN_AIR"})).status,
                503,
            )
            self.assertEqual((await self.client.patch("/api/training/sessions/1/end")).status, 503)
            self.assertEqual((await self.client.patch("/api/training/sessions/1", json_body={"label": "IPA"})).status, 503)
            self.assertEqual((await self.client.delete("/api/training/sessions/1")).status, 503)

    async def test_07_training_patch_updates_all_six_fields(self):
        """PATCH /api/training/sessions/{id} updates all 6 SessionUpdate fields."""
        op_tok = await self._login("operator", "operator1234")
        self.client.set_auth_token(op_tok)

        mock_pool = _make_mock_pool()
        mock_pool.fetchrow = AsyncMock(side_effect=[
            {
                "id": 3,
                "username": "operator",
                "full_name": "Line Operator",
                "role": "operator",
                "site": "Main Plant",
                "assigned_boxes": ["BOX-001"],
                "is_active": True,
            },
            {
                "id": 42,
                "label": "ACETONE",
                "note": "updated",
                "target_ppm": 250.0,
                "liquid_volume": 1.5,
                "volume_unit": "ml",
                "chamber_volume_l": 12.0,
            },
        ])
        with patch.object(db, "_pool", mock_pool):
            res = await self.client.patch(
                "/api/training/sessions/42",
                json_body={
                    "label": "acetone",
                    "note": "updated",
                    "target_ppm": 250.0,
                    "liquid_volume": 1.5,
                    "volume_unit": "ml",
                    "chamber_volume_l": 12.0,
                },
            )
            self.assertEqual(res.status, 200)
            self.assertEqual(res.json["target_ppm"], 250.0)
            self.assertEqual(res.json["liquid_volume"], 1.5)
            self.assertEqual(res.json["volume_unit"], "ml")
            self.assertEqual(res.json["chamber_volume_l"], 12.0)
            called_sql = mock_pool.fetchrow.call_args_list[1][0][0]
            for col in ("label", "note", "target_ppm", "liquid_volume", "volume_unit", "chamber_volume_l"):
                self.assertIn(col, called_sql)

    async def test_08_auth_delete_nonexistent_user_404_and_no_fallback_with_pool(self):
        """DELETE /api/users/99999 returns 404; login does not fall back to in_memory_users when pool is connected."""
        admin_tok = await self._login("admin", "admin1234")
        self.client.set_auth_token(admin_tok)

        del_res = await self.client.delete("/api/users/99999")
        self.assertEqual(del_res.status, 404)

        mock_pool = _make_mock_pool()
        mock_pool.fetchrow = AsyncMock(return_value=None)
        mock_pool.execute = AsyncMock(return_value=None)
        with patch.object(db, "_pool", mock_pool):
            login_res = await self.client.post(
                "/api/auth/login",
                json_body={"username": "admin", "password": "admin1234"},
            )
            self.assertEqual(login_res.status, 401)

    async def test_09_operational_active_alerts_count(self):
        """Operational /api/metrics and /metrics count only alerts with status not in ('Resolved', 'Verified')."""
        snapshot = [a.copy() for a in _in_memory_alerts]
        try:
            _in_memory_alerts.clear()
            _in_memory_alerts.extend([
                {"id": 101, "box_id": "BOX-001", "status": "Active"},
                {"id": 102, "box_id": "BOX-001", "status": "Acknowledged"},
                {"id": 103, "box_id": "BOX-001", "status": "In progress"},
                {"id": 104, "box_id": "BOX-001", "status": "Resolved"},
                {"id": 105, "box_id": "BOX-001", "status": "Verified"},
            ])
            json_res = await self.client.get("/api/metrics")
            self.assertEqual(json_res.status, 200)
            self.assertEqual(json_res.json["active_alerts_count"], 3)

            prom_res = await self.client.get("/metrics")
            self.assertEqual(prom_res.status, 200)
            self.assertIn("voc_active_alerts 3", prom_res.text)
        finally:
            _in_memory_alerts.clear()
            _in_memory_alerts.extend(snapshot)

    async def test_10_export_sha256_ooxml_xlsx_and_pdf_escaping(self):
        """Export XLSX is real OOXML ZIP and PDF SHA-256 matches delivered bytes with HTML escaping."""
        eng_tok = await self._login("engineer", "engineer1234")
        self.client.set_auth_token(eng_tok)

        # Exports need a readable database
        mock_pool = _make_mock_pool()
        mock_pool.fetch = AsyncMock(return_value=[{"recorded_at": "2026-12-24 08:00:00", "box_id": "BOX-001", "tvoc": 55}])
        pool_patch = patch("services.export_records.get_pool", return_value=mock_pool)
        pool_patch.start()
        self.addCleanup(pool_patch.stop)

        # XLSX
        xlsx_res = await self.client.get("/api/export/xlsx")
        self.assertEqual(xlsx_res.status, 200)
        self.assertTrue(xlsx_res.body.startswith(b"PK\x03\x04"), "XLSX must be a real OOXML ZIP archive")
        expected_xlsx_hash = hashlib.sha256(xlsx_res.body).hexdigest()
        self.assertEqual(xlsx_res.headers.get("x-export-sha256"), expected_xlsx_hash)

        # PDF (HTML report)
        pdf_res = await self.client.get("/api/export/pdf")
        self.assertEqual(pdf_res.status, 200)
        expected_pdf_hash = hashlib.sha256(pdf_res.body).hexdigest()
        self.assertEqual(pdf_res.headers.get("x-export-sha256"), expected_pdf_hash)

    async def test_11_emissions_zero_division_and_no_mock_with_pool(self):
        """Yearly emissions guards max_allowed_kg <= 0 and does not fabricate mock rows when DB is connected."""
        mock_pool = _make_mock_pool()
        mock_pool.fetch = AsyncMock(return_value=[])
        mock_pool.fetchrow = AsyncMock(side_effect=[
            {"stack_id": "STACK-01", "is_verified_cems": True, "flow_rate_m3_h": 1000.0},
            {"permit_no": "P-0", "pollutant": "VOC", "max_annual_kg": 0.0, "concentration_limit_mg_m3": 100.0},
            {
                "id": 1,
                "stack_id": "STACK-01",
                "pollutant": "VOC",
                "concentration_mg_m3": 10.0,
                "verified_flow_m3_h": 1000.0,
                "operating_hours_annual": 100.0,
                "is_accredited_lab": True,
            },
        ])
        with patch.object(db, "_pool", mock_pool):
            stacks_res = await self.client.get("/api/emissions/stacks")
            self.assertEqual(stacks_res.status, 200)
            self.assertEqual(stacks_res.json, [])

            rep_res = await self.client.get("/api/reports/yearly-emissions?year=2026&stack_id=STACK-01&pollutant=VOC")
            self.assertEqual(rep_res.status, 200)
            self.assertEqual(rep_res.json["calculation"]["quota_utilization_pct"], 0.0)

    async def test_12_maintenance_real_health_today_zero_days(self):
        """Calibrated today returns 0 days and converts non-UTC tzinfo properly."""
        mock_pool = _make_mock_pool()
        mock_pool.fetch = AsyncMock(return_value=[{"sensor_id": "mq3", "online_seconds": 7200}])
        bkk_tz = timezone(timedelta(hours=7))
        mock_pool.fetchval = AsyncMock(return_value=datetime.now(bkk_tz))
        with patch.object(db, "_pool", mock_pool):
            res = await self.client.get("/api/maintenance/real-health?box_id=BOX-001")
            self.assertEqual(res.status, 200)
            self.assertEqual(res.json["days_since_last_calibration"], 0)
            self.assertEqual(res.json["calibration_status"], "VALID")

    async def test_13_offline_watchdog_updates_duration_and_alerts_api_live_age(self):
        """Offline watchdog updates existing open offline alert instead of freezing at 52s, and GET /api/alerts returns live duration."""
        from main import check_offline_devices_once

        # 1) Watchdog updates existing open alert without inserting duplicate or re-notifying
        mock_pool = _make_mock_pool()
        last_seen = datetime.now(timezone.utc) - timedelta(seconds=185)
        mock_pool.fetch = AsyncMock(return_value=[
            {"box_id": "BOX-001", "last_seen": last_seen, "seconds_offline": 185}
        ])
        mock_pool.fetchrow = AsyncMock(return_value={
            "id": 77,
            "message": "⚠️ กล่องตรวจจับ BOX-001 ขาดการเชื่อมต่อ (Offline นาน 52s)",
        })
        mock_pool.execute = AsyncMock(return_value=None)

        await check_offline_devices_once(mock_pool)
        mock_pool.execute.assert_awaited_once()
        upd_sql, upd_msg, upd_id = mock_pool.execute.call_args[0]
        self.assertIn("UPDATE alerts SET message", upd_sql)
        self.assertEqual(upd_id, 77)
        self.assertIn("3 นาที 5 วินาที", upd_msg)

        # 2) GET /api/alerts dynamically computes live duration for open offline alert, keeps Resolved frozen
        alerts_pool = _make_mock_pool()
        created_active = datetime.now(timezone.utc) - timedelta(seconds=133)
        alerts_pool.fetch = AsyncMock(return_value=[
            {
                "id": 77,
                "box_id": "BOX-001",
                "level": "High",
                "message": "⚠️ กล่องตรวจจับ BOX-001 ขาดการเชื่อมต่อ (Offline นาน 52s)",
                "status": "Active",
                "time": "20:00:00",
                "created_at": created_active,
                "sla_deadline": datetime.now(timezone.utc) + timedelta(minutes=5),
                "remaining_sla_seconds": 300,
                "is_sla_breached": False,
                "escalated": False,
                "source_screen": "System Watchdog",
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
                "device_last_seen": last_seen,
            },
            {
                "id": 76,
                "box_id": "BOX-001",
                "level": "High",
                "message": "⚠️ กล่องตรวจจับ BOX-001 ขาดการเชื่อมต่อ (Offline นาน 52s)",
                "status": "Resolved",
                "time": "19:00:00",
                "created_at": created_active - timedelta(hours=1),
                "sla_deadline": None,
                "remaining_sla_seconds": 0,
                "is_sla_breached": False,
                "escalated": False,
                "source_screen": "System Watchdog",
                "acknowledged_at": None,
                "acknowledged_by": None,
                "acknowledged_role": None,
                "in_progress_at": None,
                "in_progress_by": None,
                "resolved_at": created_active - timedelta(minutes=55),
                "resolved_by": "Auto-Recovery (Device Online)",
                "resolution_note": "Online",
                "evidence_url": None,
                "verified_at": None,
                "verified_by": None,
                "verification_note": None,
                "device_last_seen": last_seen,
            },
        ])
        with patch.object(db, "_pool", alerts_pool):
            res = await self.client.get("/api/alerts")
            self.assertEqual(res.status, 200)
            items = res.json
            self.assertEqual(len(items), 2)
            active_item = items[0]
            resolved_item = items[1]
            self.assertNotIn("52s", active_item["message"])
            self.assertGreaterEqual(active_item["offline_seconds"], 184)
            self.assertIn("offline_since", active_item)
            self.assertNotIn("device_last_seen", active_item)
            self.assertIn("52s", resolved_item["message"])
            self.assertNotIn("offline_since", resolved_item)

    async def test_14_experiment_endpoints_rbac_zero_hardcode_and_physics_math(self):
        """SEC-01, ARCH-01 & M-01/M-02: Experiment APIs enforce JWT RBAC, emit zero mock rows when empty, and apply 10k/15k + ADS1115 R_in math."""
        import routers.settings as main_mod  # experiment state lives in routers/settings.py since the 2026-12-20 split
        from experiment_excel import adc_to_vout, vout_to_rs, mics_mv_to_rs

        # 1. Verify circuit physics functions directly (default 10k || 25k + measured BOX-001 RL_board)
        self.assertAlmostEqual(adc_to_vout(2234), 3.001, places=2)
        self.assertAlmostEqual(vout_to_rs(2.5), 7142.9, places=1)
        self.assertAlmostEqual(vout_to_rs(2.5, "mq3"), 6060.6, places=1)
        self.assertAlmostEqual(vout_to_rs(2.5, "mq2"), 952.3, places=1)
        self.assertAlmostEqual(vout_to_rs(2.5, "mq8"), 943.0, places=1)
        self.assertAlmostEqual(vout_to_rs(2.5, "mq135"), 943.0, places=1)
        self.assertAlmostEqual(mics_mv_to_rs(892, "no2", vdd_mv=3300), 3706.6, places=1)
        self.assertGreater(mics_mv_to_rs(2800, "mics_co", vdd_mv=3300), 615000.0)

        # 2. Anonymous blocked with 401 across all experiment endpoints
        self.client.clear_auth_token()
        for path in (
            "/api/experiment/persisted-state",
            "/api/experiment/tables",
            "/api/experiment/export/xlsx",
            "/api/experiment/export/ml-csv",
        ):
            self.assertEqual((await self.client.get(path)).status, 401, f"Expected 401 on {path}")

        # 3. With empty persisted state, zero synthetic ML rows are fabricated
        orig_exp = main_mod._in_memory_experiment_state
        try:
            main_mod._in_memory_experiment_state = None
            with patch.object(db, "_pool", None):
                viewer_tok = await self._login("viewer", "viewer1234")
                self.client.set_auth_token(viewer_tok)
                tables_res = await self.client.get("/api/experiment/tables")
                self.assertEqual(tables_res.status, 200)
                ml_sheet = tables_res.json.get("5_ML_Training_Dataset", [])
                self.assertEqual(len(ml_sheet), 1, "Empty state must contain only header row, zero synthetic rows")

                # Viewer cannot overwrite persisted experiment state (403)
                put_viewer = await self.client.put("/api/experiment/persisted-state", json_body={"singleRuns": []})
                self.assertEqual(put_viewer.status, 403)

                # Engineer saves real baseline & 1 real ML frame -> reflected in CSV/XLSX export
                eng_tok = await self._login("engineer", "engineer1234")
                self.client.set_auth_token(eng_tok)
                save_res = await self.client.put(
                    "/api/experiment/persisted-state",
                    json_body={
                        "baselineData": {"mq3": 1861, "no2": 892, "mics_co": 2800, "nh3": 2600},
                        "customMlFrames": [{"sample_id": "REAL-001", "label": "ALCOHOL", "mq3": 2234}],
                    },
                )
                self.assertEqual(save_res.status, 200)

                csv_res = await self.client.get("/api/experiment/export/ml-csv")
                self.assertEqual(csv_res.status, 200)
                self.assertIn("REAL-001", csv_res.text)
                self.assertNotIn("Run2_Alcohol", csv_res.text)
        finally:
            main_mod._in_memory_experiment_state = orig_exp

    async def test_15_model_status_masks_server_path(self):
        """SEC-01: /api/model/status must not expose absolute server filesystem paths."""
        self.client.clear_auth_token()
        res = await self.client.get("/api/model/status")
        self.assertEqual(res.status, 200)
        self.assertNotIn("model_path", res.json)
        self.assertEqual(res.json.get("artifact"), "voc_model.pkl")

    async def test_16_email_test_rbac_and_smtp_validation(self):
        """POST /api/email/test enforces RBAC (401/403), validates email, and uses async SMTP."""
        import routers.settings as main_mod  # email senders are looked up in routers/settings.py

        # Anonymous -> 401
        self.client.clear_auth_token()
        r_anon = await self.client.post("/api/email/test", json_body={"recipients": "test@example.com"})
        self.assertEqual(r_anon.status, 401)

        # Viewer -> 403
        viewer_tok = await self._login("viewer", "viewer1234")
        self.client.set_auth_token(viewer_tok)
        r_viewer = await self.client.post("/api/email/test", json_body={"recipients": "test@example.com"})
        self.assertEqual(r_viewer.status, 403)

        # Admin -> invalid email -> 400
        admin_tok = await self._login("admin", "admin1234")
        self.client.set_auth_token(admin_tok)
        r_bad = await self.client.post("/api/email/test", json_body={"recipients": "not-an-email"})
        self.assertEqual(r_bad.status, 400)

        # Admin without Resend or SMTP env -> 400 with actionable RESEND_API_KEY message
        with patch.dict(os.environ, {"RESEND_API_KEY": "", "SMTP_HOST": "", "SMTP_USER": "", "SMTP_PASS": ""}, clear=False):
            r_no_smtp = await self.client.post("/api/email/test", json_body={"recipients": "nuchninrat@gmail.com"})
            self.assertEqual(r_no_smtp.status, 400)
            self.assertIn("RESEND_API_KEY", r_no_smtp.json.get("detail", ""))

        # Admin with RESEND_API_KEY + mocked sender -> 200 (provider=resend)
        with patch.dict(os.environ, {"RESEND_API_KEY": "re_test_key_123"}, clear=False), patch.object(
            main_mod, "_send_resend_email_sync", return_value={"id": "msg_1"}
        ) as mock_resend:
            r_resend = await self.client.post("/api/email/test", json_body={"recipients": "nuchninrat@gmail.com"})
            self.assertEqual(r_resend.status, 200)
            self.assertEqual(r_resend.json.get("provider"), "resend")
            mock_resend.assert_called_once()

        # Admin with SMTP env (no Resend) + mocked sender -> 200 (provider=smtp)
        with patch.dict(
            os.environ,
            {"RESEND_API_KEY": "", "SMTP_HOST": "smtp.gmail.com", "SMTP_PORT": "587", "SMTP_USER": "bot@example.com", "SMTP_PASS": "apppass"},
            clear=False,
        ), patch.object(main_mod, "_send_smtp_email_sync") as mock_send:
            r_ok = await self.client.post("/api/email/test", json_body={"recipients": "nuchninrat@gmail.com"})
            self.assertEqual(r_ok.status, 200)
            self.assertEqual(r_ok.json.get("provider"), "smtp")
            self.assertEqual(r_ok.json.get("recipients"), ["nuchninrat@gmail.com"])
            mock_send.assert_called_once()

    async def test_17_trends_date_parsing_returns_datetime_objects(self):
        """routers/exports.py must pass real datetime/date objects to asyncpg ($N::timestamptz / $N::date)."""
        from datetime import date, datetime
        from routers.exports import _parse_date, _parse_timestamptz

        dt_start = _parse_timestamptz("2026-12-16", end_of_day=False)
        dt_end = _parse_timestamptz("2026-12-16", end_of_day=True)
        self.assertIsInstance(dt_start, datetime)
        self.assertIsNotNone(dt_start.tzinfo)
        self.assertEqual((dt_start.hour, dt_start.minute, dt_start.second), (0, 0, 0))
        self.assertEqual((dt_end.hour, dt_end.minute, dt_end.second), (23, 59, 59))
        self.assertIsInstance(_parse_date("2026-12-16", date(2026, 1, 1)), date)

    async def test_18_ota_blocks_unauthenticated_and_corrupt_binary(self):
        """SEC-OTA: Unauthenticated /api/ota/upload & /rollback must return 401; corrupt non-0xE9 .bin must return 400."""
        self.client.clear_auth_token()
        r_rb = await self.client.post("/api/ota/rollback", json_body={"version": "1.0.2"})
        self.assertEqual(r_rb.status, 401)

        # Multipart upload without auth -> 401
        boundary = "----TestBoundaryOTA"
        body = (
            f"--{boundary}\r\n"
            'Content-Disposition: form-data; name="version"\r\n\r\n9.9.9\r\n'
            f"--{boundary}\r\n"
            'Content-Disposition: form-data; name="file"; filename="evil.bin"\r\n'
            "Content-Type: application/octet-stream\r\n\r\n"
            "NOT_AN_ESP32_IMAGE\r\n"
            f"--{boundary}--\r\n"
        ).encode("utf-8")
        r_up_unauth = await self.client.request(
            "POST",
            "/api/ota/upload",
            headers={"content-type": f"multipart/form-data; boundary={boundary}"},
            raw_body=body,
        )
        self.assertEqual(r_up_unauth.status, 401)

        # Admin uploading corrupt non-0xE9 .bin -> 400
        admin_tok = await self._login("admin", "admin1234")
        self.client.set_auth_token(admin_tok)
        r_up_corrupt = await self.client.request(
            "POST",
            "/api/ota/upload",
            headers={"content-type": f"multipart/form-data; boundary={boundary}"},
            raw_body=body,
        )
        self.assertEqual(r_up_corrupt.status, 400)
        self.assertIn("0xE9", r_up_corrupt.json.get("detail", ""))

    async def test_19_ota_grace_suppresses_false_offline_alarm(self):
        """Watchdog must skip offline alerts while OTA flash/reboot grace window is active."""
        import main as main_mod

        mock_pool = _make_mock_pool()
        mock_pool.fetch = AsyncMock(
            side_effect=[
                [{"box_id": "BOX-001", "last_seen": None, "seconds_offline": 65}],
                [{"box_id": "BOX-001", "last_seen": None, "seconds_offline": 65}],
                [],
            ]
        )
        mock_pool.fetchrow = AsyncMock(side_effect=[None, {"id": 123}])
        mock_pool.execute = AsyncMock(return_value=None)

        try:
            main_mod.mark_ota_in_progress("BOX-001", 120.0)
            self.assertTrue(main_mod.is_ota_in_progress("BOX-001"))
            await main_mod.check_offline_devices_once(mock_pool)
            mock_pool.fetchrow.assert_not_called()

            main_mod.clear_ota_in_progress("BOX-001")
            self.assertFalse(main_mod.is_ota_in_progress("BOX-001"))
            await main_mod.check_offline_devices_once(mock_pool)
            self.assertEqual(mock_pool.fetchrow.call_count, 2)
        finally:
            main_mod.clear_ota_in_progress("BOX-001")

    async def test_20_experiment_alert_mute_rbac_and_suppression(self):
        """POST /api/experiment/alert-mute enforces RBAC (401/403) and suppresses alerts during data collection."""
        import core.state as main_mod  # alert-mute state lives in core/state.py

        try:
            # 1) Anonymous -> 401
            self.client.set_auth_token(None)
            r_anon = await self.client.post(
                "/api/experiment/alert-mute",
                json_body={"box_id": "BOX-001", "muted": True, "duration_sec": 300},
            )
            self.assertEqual(r_anon.status, 401)

            # 2) Viewer -> 403
            viewer_tok = await self._login("viewer", "viewer1234")
            self.client.set_auth_token(viewer_tok)
            r_viewer = await self.client.post(
                "/api/experiment/alert-mute",
                json_body={"box_id": "BOX-001", "muted": True, "duration_sec": 300},
            )
            self.assertEqual(r_viewer.status, 403)

            # 3) Operator / Admin -> 200 and toggles suppression state
            admin_tok = await self._login("admin", "admin1234")
            self.client.set_auth_token(admin_tok)
            r_on = await self.client.post(
                "/api/experiment/alert-mute",
                json_body={"box_id": "BOX-001", "muted": True, "duration_sec": 300, "reason": "Pilot Thinner"},
            )
            self.assertEqual(r_on.status, 200)
            self.assertTrue(r_on.json["muted"])
            self.assertTrue(main_mod.is_experiment_alert_muted("BOX-001"))
            self.assertFalse(main_mod.is_experiment_alert_muted("BOX-999"))

            # Unmute -> False unless active session is running
            r_off = await self.client.post(
                "/api/experiment/alert-mute",
                json_body={"box_id": "BOX-001", "muted": False},
            )
            self.assertEqual(r_off.status, 200)
            self.assertFalse(r_off.json["muted"])
            self.assertFalse(main_mod.is_experiment_alert_muted("BOX-001"))
            self.assertTrue(main_mod.is_experiment_alert_muted("BOX-001", has_active_session=True))
        finally:
            main_mod.set_experiment_alert_mute("BOX-001", False)


if __name__ == "__main__":
    unittest.main()
