"""Regression tests for real fiberglass Paint Arrestor filter health & diagnostics."""
from datetime import date
import os
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))
os.environ["ENVIRONMENT"] = "development"

import db
import main
from core.state import _MAINTENANCE_STATE
from services.maintenance_view import compute_fiberglass_filter_health
from tests.asgi_client import ASGIClient


class TestFiberglassFilterHealth(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.client = ASGIClient(main.app)
        self._orig_filter = dict(_MAINTENANCE_STATE["filter"])
        self._orig_sensors = {k: dict(v) for k, v in _MAINTENANCE_STATE["sensors"].items()}

    async def asyncTearDown(self):
        _MAINTENANCE_STATE["filter"].clear()
        _MAINTENANCE_STATE["filter"].update(self._orig_filter)
        for k, v in self._orig_sensors.items():
            _MAINTENANCE_STATE["sensors"][k] = dict(v)

    async def _auth(self, role: str):
        res = await self.client.post("/api/auth/login", json_body={"username": role, "password": f"{role}1234"})
        self.assertEqual(res.status, 200, f"Login failed for {role}: {res.text}")
        self.client.set_auth_token(res.json["access_token"])

    def test_01_unconfigured_filter_returns_null_not_mock_21(self):
        res = compute_fiberglass_filter_health(
            {"type": "fiberglass_paint_arrestor", "age": None, "replacedDate": None, "lifespan_days": 60}
        )
        self.assertFalse(res["configured"])
        self.assertIsNone(res["hi"])
        self.assertIsNone(res["rul"])
        self.assertEqual(res["status"], "UNCONFIGURED")
        self.assertEqual(res["data_source"], "UNCONFIGURED_NO_REPLACEMENT_DATE")

    def test_02_calendar_and_pm_loading_proxy_calculation(self):
        # 15 days into a 60-day cycle -> calendar_hi = 75%
        # Cumulative PM2.5 = 7200 out of 12000 budget -> pm_load_hi = 40% (limiting factor)
        res = compute_fiberglass_filter_health(
            {"replacedDate": "2026-12-01", "lifespan_days": 60, "pm_budget_ug_m3_h": 12000.0},
            pm_stats={
                "sample_count": 1200,
                "active_hours": 100.0,
                "avg_pm25": 72.0,
                "cumulative_pm25_ug_m3_h": 7200.0,
                "recent_24h_pm25": 20.0,
                "recent_24h_samples": 50,
            },
            today=date(2026, 12, 16),
        )
        self.assertTrue(res["configured"])
        self.assertEqual(res["age"], 15)
        self.assertEqual(res["calendar_hi"], 75.0)
        self.assertEqual(res["pm_load_hi"], 40.0)
        self.assertEqual(res["hi"], 40)
        self.assertEqual(res["limiting_factor"], "pm_loading")
        self.assertEqual(res["status"], "WARNING")
        self.assertEqual(res["data_source"], "REAL_PM_AND_CALENDAR")
        self.assertFalse(res["breakthrough_detected"])

    def test_03_breakthrough_detection_flags_critical(self):
        res = compute_fiberglass_filter_health(
            {"replacedDate": "2026-12-20", "lifespan_days": 60, "pm_budget_ug_m3_h": 12000.0},
            pm_stats={
                "sample_count": 100,
                "active_hours": 2.0,
                "avg_pm25": 48.0,
                "cumulative_pm25_ug_m3_h": 96.0,
                "recent_24h_pm25": 48.0,
                "recent_24h_samples": 40,
            },
            today=date(2026, 12, 22),
        )
        self.assertTrue(res["breakthrough_detected"])
        self.assertEqual(res["status"], "CRITICAL")

    def test_04_dp_sensor_ready_slot_overrides_when_clogged(self):
        res = compute_fiberglass_filter_health(
            {"replacedDate": "2026-12-20", "lifespan_days": 60, "dp_crit_pa": 250.0},
            dp_pa=250.0,
            today=date(2026, 12, 22),
        )
        self.assertEqual(res["dp_pa"], 250.0)
        self.assertEqual(res["dp_hi"], 0.0)
        self.assertEqual(res["hi"], 0)
        self.assertEqual(res["limiting_factor"], "dp_sensor")
        self.assertEqual(res["status"], "CRITICAL")

    async def test_05_replace_filter_api_validation_and_diagnostic_no_fake_dp(self):
        with patch.object(db, "_pool", None):
            # Viewer / operator forbidden
            await self._auth("operator")
            forbidden = await self.client.post("/api/maintenance/replace-filter", json_body={"lifespan_days": 45})
            self.assertEqual(forbidden.status, 403)

            # Engineer: invalid date -> 422
            await self._auth("engineer")
            bad = await self.client.post(
                "/api/maintenance/replace-filter",
                json_body={"replaced_date": "not-a-date"},
            )
            self.assertEqual(bad.status, 422)

            # Engineer: valid replacement -> 200 and HI=100%
            ok = await self.client.post(
                "/api/maintenance/replace-filter",
                json_body={"lifespan_days": 45},
            )
            self.assertEqual(ok.status, 200)
            f_out = ok.json["data"]["filter"]
            self.assertEqual(f_out["hi"], 100)
            self.assertEqual(f_out["lifespan"], 45)
            self.assertEqual(f_out["type"], "fiberglass_paint_arrestor")
            self.assertIsNone(f_out["components"]["carbon"]["hi"])
            self.assertEqual(f_out["components"]["carbon"]["status"], "NOT_INSTALLED")

            # Diagnostic must not report fake "22 Pa"
            diag = await self.client.post("/api/maintenance/diagnostic")
            self.assertEqual(diag.status, 200)
            dp_steps = [s for s in diag.json["steps"] if "Differential Pressure" in s["phase"]]
            self.assertEqual(len(dp_steps), 1)
            self.assertEqual(dp_steps[0]["status"], "UNAVAILABLE")
            self.assertNotIn("22 Pa", dp_steps[0]["detail"])

    async def test_05b_migration_sample_values_are_not_reported_as_records(self):
        """Migration 003 seeds ages/drift without any date; the live DB still holds them."""
        sensors = {**_MAINTENANCE_STATE["sensors"], "mq135": {"age": 320, "drift": 0.28, "noise": 0.16, "lastCalDaysAgo": 110}}
        with patch.object(db, "_pool", None), patch.dict(
            _MAINTENANCE_STATE, {"sensors": sensors, "filter": {"age": 95, "replacedDate": None}}
        ):
            st = await self.client.get("/api/maintenance/status")
        self.assertEqual(st.status, 200)
        mq135 = next(s for s in st.json["sensors"] if s["id"] == "mq135")
        self.assertFalse(mq135["calibrated"])
        for field in ("age", "drift", "noise", "lastCalDaysAgo", "nextCalDays"):
            self.assertIsNone(mq135[field], field)
        self.assertFalse(mq135["calOverdue"])
        self.assertIsNone(st.json["filter"]["hi"])
        self.assertEqual(st.json["filter"]["status"], "UNCONFIGURED")

    async def test_06_sensor_real_defaults_calibration_persistence_and_work_order_lifecycle(self):
        with patch.object(db, "_pool", None):
            # Reset mq135 to fresh default (no fake 320d / 28% drift)
            _MAINTENANCE_STATE["sensors"]["mq135"] = {
                "age": None,
                "drift": None,
                "noise": None,
                "lastCalDaysAgo": None,
                "lastCalDate": None,
                "lastCalibratedBy": None,
                "lastStandard": None,
            }
            st = await self.client.get("/api/maintenance/status")
            self.assertEqual(st.status, 200)
            mq135 = next(s for s in st.json["sensors"] if s["id"] == "mq135")
            self.assertFalse(mq135["calibrated"])
            self.assertIsNone(mq135["drift"])
            self.assertIsNone(mq135["lastCalDaysAgo"])

            # Calibrate persists lastCalDate & lastCalibratedBy
            await self._auth("engineer")
            cal = await self.client.post(
                "/api/maintenance/calibrate/mq135",
                json_body={"standard": "Zero-Air Baseline"},
            )
            self.assertEqual(cal.status, 200)
            mq135_after = next(s for s in cal.json["data"]["sensors"] if s["id"] == "mq135")
            self.assertTrue(mq135_after["calibrated"])
            self.assertEqual(mq135_after["lastCalibratedBy"], "engineer")
            self.assertEqual(mq135_after["lastStandard"], "Zero-Air Baseline")
            self.assertEqual(mq135_after["drift"], 0.0)

            # Preventive work order starts OPEN and transitions via PATCH
            wo_create = await self.client.post(
                "/api/maintenance/work-orders",
                json_body={
                    "box_id": "BOX-001",
                    "task_type": "preventive-maintenance",
                    "title": "Inspect fiberglass paint arrestor",
                },
            )
            self.assertEqual(wo_create.status, 200)
            self.assertEqual(wo_create.json["work_order_status"], "OPEN")
            wo_id = wo_create.json["work_order_id"]

            # Operator forbidden from PATCH
            await self._auth("operator")
            wo_forbid = await self.client.patch(
                f"/api/maintenance/work-orders/{wo_id}",
                json_body={"status": "COMPLETED"},
            )
            self.assertEqual(wo_forbid.status, 403)

            # Engineer invalid status -> 422
            await self._auth("engineer")
            wo_bad = await self.client.patch(
                f"/api/maintenance/work-orders/{wo_id}",
                json_body={"status": "INVALID"},
            )
            self.assertEqual(wo_bad.status, 422)

            # Engineer OPEN -> IN_PROGRESS -> COMPLETED
            wo_prog = await self.client.patch(
                f"/api/maintenance/work-orders/{wo_id}",
                json_body={"status": "IN_PROGRESS"},
            )
            self.assertEqual(wo_prog.status, 200)
            self.assertEqual(wo_prog.json["work_order_status"], "IN_PROGRESS")

            wo_done = await self.client.patch(
                f"/api/maintenance/work-orders/{wo_id}",
                json_body={"status": "COMPLETED"},
            )
            self.assertEqual(wo_done.status, 200)
            self.assertEqual(wo_done.json["work_order_status"], "COMPLETED")


if __name__ == "__main__":
    unittest.main()
