"""A missing AI result or value stays missing: nothing is invented in ingest, the dashboard, exports or training."""
import io
import os
import sys
import tempfile
import unittest
import zipfile
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import AsyncMock, MagicMock, patch

BACKEND = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND))
sys.path.insert(1, str(BACKEND.parent / "ml"))

os.environ["ENVIRONMENT"] = "development"

import db  # noqa: E402
import main  # noqa: E402
import ml_trainer  # noqa: E402
import model_loader  # noqa: E402
from core import state  # noqa: E402
from core.security import get_current_user  # noqa: E402
from routers import dashboard, ingest, settings  # noqa: E402
from tests.asgi_client import ASGIClient  # noqa: E402

SENSORS = ("mq2", "mq3", "mq135", "mq8", "mics_co", "no2", "nh3")
FRAME = {"box_id": "BOX-001", "temp": 28.5, "rh": 62.0, "pm25": 18.0, "tvoc": 85, "eco2": 450,
         "mq2": 1200, "mq3": 1400, "mq135": 1100, "mq8": 1500, "mics_co": 1150, "no2": 450, "nh3": 820}


class ModelTests(unittest.TestCase):
    def assert_no_result(self, result):
        self.assertIsNone(result["prediction"])
        self.assertIsNone(result["confidence"])
        self.assertIsNone(result["is_dangerous"])
        self.assertFalse(result["available"])

    def test_no_model_gives_no_result(self):
        with patch.object(model_loader, "_pipeline", None):
            self.assert_no_result(model_loader.predict(FRAME))

    def test_failed_prediction_gives_no_result(self):
        broken = MagicMock()
        broken.predict.side_effect = ValueError("bad input")
        with patch.object(model_loader, "_pipeline", broken):
            self.assert_no_result(model_loader.predict(FRAME))

    def test_broken_model_file_does_not_stop_the_server(self):
        with tempfile.TemporaryDirectory() as d:
            path = os.path.join(d, "voc_model.pkl")
            Path(path).write_bytes(b"not a pickle")
            with patch.object(model_loader, "MODEL_PATH", path), patch.object(model_loader, "_pipeline", object()):
                model_loader.load_model()
                self.assertFalse(model_loader.is_loaded())


class MissingValueApiTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.client = ASGIClient(main.app)
        user = {"id": 1, "username": "admin", "role": "admin", "assigned_boxes": [], "is_active": True}
        main.app.dependency_overrides[get_current_user] = lambda: user
        self.addCleanup(main.app.dependency_overrides.pop, get_current_user, None)

    async def _ingest(self):
        pool = AsyncMock(_closed=False)
        pool.fetchval.return_value = None
        pool.fetchrow.return_value = {"id": 999}
        with patch("routers.ingest.get_pool", return_value=pool):
            res = await self.client.post("/api/ingest", json_body=FRAME,
                                         headers={"X-Device-Token": "voc-device-box001-secret-token"})
        self.assertEqual(res.status, 200, res.text)
        return res.json, pool

    async def test_reading_is_stored_without_a_prediction_when_there_is_no_model(self):
        with patch.object(model_loader, "_pipeline", None):
            body, pool = await self._ingest()
        self.assertEqual(body["reading_id"], 999)
        self.assertIsNone(body["ai"]["prediction"])
        self.assertTrue(any("INTO sensor_readings" in c.args[0] for c in pool.fetchrow.await_args_list))
        self.assertFalse(any("INTO ai_predictions" in c.args[0] for c in pool.execute.await_args_list))

    async def test_a_box_that_sends_no_firmware_version_gets_none(self):
        _, pool = await self._ingest()
        stored = next(c.args for c in pool.fetchrow.await_args_list if "INTO sensor_readings" in c.args[0])
        self.assertNotIn("1.0.0", stored)

    async def test_open_ai_alert_is_not_closed_by_a_missing_result(self):
        pool = AsyncMock()
        pool.fetchrow.return_value = {"id": 5}
        with patch.object(ingest, "THRESHOLDS", {}):
            await ingest._auto_alert(pool, "BOX-T", 1, FRAME, {"prediction": None, "confidence": None})
            pool.execute.assert_not_awaited()
            await ingest._auto_alert(pool, "BOX-T", 1, FRAME, {"prediction": "AMBIENT", "confidence": 90, "is_dangerous": False})
            pool.execute.assert_awaited()

    async def _dashboard(self, predicted_seconds_before):
        now = datetime.now(timezone.utc)
        predicted_at = now - timedelta(seconds=predicted_seconds_before)

        async def fetchrow(sql, *args):
            if "FROM devices" in sql:
                return {"box_id": "BOX-001", "firmware": None, "model_ver": None, "last_seen": now}
            if "FROM sensor_readings" in sql:
                return {**{k: 900 for k in SENSORS}, "recorded_at": now}
            if "FROM ai_predictions" in sql:
                # What the WHERE clause does; without a time limit every stored row matches.
                if "predicted_at >=" in sql and predicted_at < args[1] - timedelta(seconds=5):
                    return None
                return {"prediction": "AMBIENT", "confidence": 91}
            return None

        pool = AsyncMock(_closed=False)
        pool.fetchrow.side_effect = fetchrow
        pool.fetchval.return_value = None
        pool.fetch.return_value = []
        with patch.object(db, "_pool", pool), patch.dict(state._box_experiment_extras, clear=True), \
                patch.dict(dashboard._dashboard_cache, clear=True):
            res = await self.client.get("/api/dashboard/latest")
        self.assertEqual(res.status, 200, res.text)
        return res.json

    async def test_dashboard_does_not_show_an_old_prediction_as_current(self):
        old = await self._dashboard(3600)
        self.assertIsNone(old["ai_detection"])
        self.assertEqual(old["compound_distribution"], [])
        current = await self._dashboard(3)
        self.assertEqual(current["ai_detection"]["prediction"], "AMBIENT")
        self.assertEqual(len(current["compound_distribution"]), 5)

    async def test_exports_leave_missing_values_blank(self):
        pool = AsyncMock(_closed=False)
        blank = {"recorded_at": "2026-12-24 08:00:00", "box_id": "BOX-001", "label": None, "is_valid": None,
                 "validation_reason": None, "calibration_id": None, "firmware_ver": None, "model_ver": None}
        pool.fetch.return_value = [blank]
        with patch.object(db, "_pool", pool):
            res = {f: await self.client.get(f"/api/export/{f}") for f in ("csv", "xlsx", "pdf")}
        sql = pool.fetch.await_args_list[0].args[0]
        for default in ("CAL-DEFAULT", "1.0.0", "v2.1", "PASS", "AMBIENT", "TRUE)"):
            self.assertNotIn(default, sql)
        self.assertIn("2026-12-24 08:00:00,BOX-001,,,,,,,,", res["csv"].text)
        book = zipfile.ZipFile(io.BytesIO(res["xlsx"].body))
        self.assertNotRegex(book.read("xl/worksheets/sheet2.xml").decode(), "PASS|FLAGGED")
        table = res["pdf"].text.split("<table>")[1]
        self.assertNotRegex(table, "VALID|FLAGGED|<td>(°C|%| ppb| ppm)</td>")

    async def test_experiment_tables_report_an_unreadable_database(self):
        pool = AsyncMock(_closed=False)
        pool.fetchrow.side_effect = ConnectionError("db is down")
        pool.execute.side_effect = ConnectionError("db is down")
        paths = ("persisted-state", "tables", "export/xlsx", "export/ml-csv")
        for name, broken, production in (("query", pool, False), ("no connection", None, True)):
            with patch.object(db, "_pool", broken), patch.object(settings, "IS_PRODUCTION", production), \
                    patch("routers.settings.get_pool", return_value=broken), \
                    patch("routers.experiment_exports.get_pool", return_value=broken):
                for path in paths:
                    with self.subTest(name=name, path=path):
                        self.assertEqual((await self.client.get(f"/api/experiment/{path}")).status, 503)
                with self.subTest(name=name, path="save"):
                    saved = await self.client.put("/api/experiment/persisted-state", json_body={"singleRuns": []})
                    self.assertEqual(saved.status, 503)


class TrainingTests(unittest.TestCase):
    def test_server_training_skips_readings_that_were_never_checked(self):
        self.assertNotIn("COALESCE(sr.is_valid", ml_trainer.TRAINING_DATA_SQL)
        good = {"session_id": 1, "quality_flag": "OK", "is_valid": True, "temp": 28, "rh": 60, "pm25": 5, "tvoc": 50,
                "eco2": 500, "mq2": 900, "mq3": 900, "mq135": 900, "mq8": 900, "mics_co": 900, "no2": 900, "nh3": 900}
        rows = [{**good, "label": label, "session_id": s} for s, label in ((1, "AMBIENT"), (2, "ALCOHOL")) for _ in range(5)]
        _, summary = ml_trainer.clean_sensor_dataframe(rows + [{**rows[0], "is_valid": None}, {**rows[0], "label": None}])
        self.assertEqual((summary["clean_rows"], summary["dropped_invalid"]), (10, 2))

    def test_offline_training_reads_the_export_and_leaves_out_blank_rows(self):
        from export_csv import read_export_csv, usable_rows
        text = ("# SENSOR DATA EXPORT\n# note\nlabel,is_valid,session_note\n"
                "ALCOHOL,True,dose #2\n,True,\nAMBIENT,,\nAMBIENT,False,\nAMBIENT,True,\n")
        df = usable_rows(read_export_csv(io.BytesIO(text.encode())))
        self.assertEqual(df["label"].tolist(), ["ALCOHOL", "AMBIENT"])
        self.assertEqual(df["session_note"].iloc[0], "dose #2")
        for script in ("train_model.py", "train_regression_benchmark.py"):
            source = (BACKEND.parent / "ml" / script).read_text()
            self.assertIn("usable_rows(df)", source)
            self.assertNotIn("pd.read_csv(", source)


if __name__ == "__main__":
    unittest.main()
