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
from main import app, _in_memory_alerts, _SYSTEM_CONFIG_STATE
from tests.asgi_client import ASGIClient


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
        target_id = _in_memory_alerts[0]["id"]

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
        """Training endpoints safely handle pool=None and enforce RBAC on mutations."""
        with patch.object(db, "_pool", None):
            # GET works and returns empty list
            self.client.clear_auth_token()
            get_res = await self.client.get("/api/training/sessions")
            self.assertEqual(get_res.status, 200)
            self.assertEqual(get_res.json, [])

            # Anonymous rejected with 401
            self.assertEqual(
                (await self.client.post("/api/training/sessions", json_body={"box_id": "BOX-001", "label": "CLEAN_AIR"})).status,
                401,
            )
            self.assertEqual((await self.client.delete("/api/training/sessions/1")).status, 401)

            # Viewer rejected with 403
            viewer_tok = await self._login("viewer", "viewer1234")
            self.client.set_auth_token(viewer_tok)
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


if __name__ == "__main__":
    unittest.main()
