"""
test_ml_training.py
-------------------
Comprehensive unit & API regression tests for:
- Auto Data Cleaning & Physics Feature Transformer
- 4-Model Benchmark (GroupKFold + small-dataset fallbacks)
- Pure-Python ESP32 C99 Edge Header Export
- RBAC (anonymous 401, viewer 403, operator partial, admin/engineer full)
- Atomic Model Activation & live model_loader.predict() round-trip
"""
import asyncio
import os
import sys
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from unittest.mock import AsyncMock, patch

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))
os.environ["ENVIRONMENT"] = "development"

import main as backend_main
import routers.models as models_router_mod
import ml_trainer
import model_loader
from tests.asgi_client import ASGIClient


def _make_synthetic_rows(
    sessions_per_class: int = 3,
    rows_per_session: int = 12,
    classes: tuple[str, ...] = ("AMBIENT", "ALCOHOL", "THINNER"),
) -> list[dict]:
    """Generate realistic multi-session sensor_readings rows across gas classes."""
    profiles = {
        "AMBIENT": dict(temp=25.0, rh=55.0, pm25=10.0, tvoc=20.0, eco2=410.0, mq2=350, mq3=380, mq135=420, mq8=310, mics_co=1100, no2=190, nh3=980),
        "ALCOHOL": dict(temp=26.5, rh=58.0, pm25=14.0, tvoc=420.0, eco2=720.0, mq2=1450, mq3=2900, mq135=1150, mq8=820, mics_co=1500, no2=410, nh3=1250),
        "THINNER": dict(temp=27.2, rh=60.0, pm25=22.0, tvoc=850.0, eco2=1100.0, mq2=2400, mq3=2100, mq135=2200, mq8=1600, mics_co=1950, no2=780, nh3=1480),
    }
    rows = []
    sid = 100
    base_time = datetime(2026, 12, 15, 10, 0, 0, tzinfo=timezone.utc)
    for cls_name in classes:
        base = profiles[cls_name]
        for s_idx in range(sessions_per_class):
            sid += 1
            for r_idx in range(rows_per_session):
                jitter = (s_idx * 7 + r_idx * 3) % 19 - 9
                rows.append({
                    "session_id": sid,
                    "label": cls_name,
                    "quality_flag": "OK",
                    "is_valid": True,
                    "recorded_at": base_time + timedelta(seconds=r_idx * 2),
                    "temp": base["temp"] + (jitter * 0.05),
                    "rh": base["rh"] + (jitter * 0.1),
                    "pm25": max(1.0, base["pm25"] + jitter * 0.2),
                    "tvoc": max(1.0, base["tvoc"] + jitter * 1.5),
                    "eco2": max(400.0, base["eco2"] + jitter * 2.0),
                    "mq2": base["mq2"] + jitter * 4,
                    "mq3": base["mq3"] + jitter * 5,
                    "mq135": base["mq135"] + jitter * 4,
                    "mq8": base["mq8"] + jitter * 3,
                    "mics_co": base["mics_co"] + jitter * 4,
                    "no2": base["no2"] + jitter * 3,
                    "nh3": base["nh3"] + jitter * 4,
                })
    return rows


class _FakePool:
    def __init__(self, rows: list[dict]):
        self._rows = rows

    async def fetch(self, _sql: str, *_args):
        return self._rows

    async def fetchrow(self, sql: str, *args):
        if "FROM users" in sql:
            return {
                "is_active": True,
                "role": "admin",
                "site": "Main Plant",
                "assigned_boxes": ["BOX-001", "BOX-002"],
            }
        return None

    async def execute(self, _sql: str, *_args):
        return "OK"


class TestMLTrainerCore(unittest.TestCase):
    def test_01_data_cleaning_filters_invalid_and_trims_edges(self):
        good_rows = _make_synthetic_rows(sessions_per_class=2, rows_per_session=10, classes=("AMBIENT", "ALCOHOL"))
        bad_rows = [
            # Suspect session
            {**good_rows[0], "quality_flag": "SUSPECT"},
            # Invalid reading
            {**good_rows[0], "is_valid": False},
            # Null feature
            {**good_rows[0], "tvoc": None},
            # Zero MQ ADC
            {**good_rows[0], "mq3": 0},
            # Rail-saturated MQ ADC
            {**good_rows[0], "mq2": 4095},
            # Zero MiCS mV
            {**good_rows[0], "mics_co": 0},
            # Rail-saturated MiCS mV
            {**good_rows[0], "no2": 3300},
        ]
        all_rows = good_rows + bad_rows
        clean_df, summary = ml_trainer.clean_sensor_dataframe(all_rows, trim_edge_frac=0.10)

        self.assertEqual(summary["raw_rows"], len(all_rows))
        self.assertEqual(summary["dropped_invalid"], len(bad_rows))
        # 4 sessions x 10 rows -> trim 1 from start & 1 from end per session = 8 dropped
        self.assertEqual(summary["dropped_transition_edges"], 8)
        self.assertEqual(summary["clean_rows"], 32)
        self.assertEqual(len(clean_df), 32)
        self.assertEqual(summary["sessions_used"], 4)
        self.assertEqual(summary["classes"], {"ALCOHOL": 16, "AMBIENT": 16})

    def test_02_data_cleaning_rejects_insufficient_classes(self):
        single_class = _make_synthetic_rows(sessions_per_class=2, rows_per_session=10, classes=("AMBIENT",))
        with self.assertRaises(ValueError) as ctx:
            ml_trainer.clean_sensor_dataframe(single_class)
        self.assertIn("at least 2 classes", str(ctx.exception))

    def test_03_benchmark_4_models_with_group_kfold_and_edge_header(self):
        rows = _make_synthetic_rows(sessions_per_class=3, rows_per_session=12, classes=("AMBIENT", "ALCOHOL", "THINNER"))
        stages = []
        result = ml_trainer.run_training_benchmark(rows, progress_cb=lambda s, p: stages.append((s, p)))

        self.assertTrue(result["cv_strategy"].startswith("GroupKFold("))
        self.assertEqual(len(result["models"]), 4)
        winners = [m for m in result["models"] if m["is_winner"]]
        self.assertEqual(len(winners), 1)
        self.assertEqual(result["winner"]["key"], winners[0]["key"])
        self.assertGreaterEqual(result["winner"]["macro_f1"], 80.0)
        self.assertEqual(result["edge_summary"]["model_name"], "LogisticRegression (Edge C99)")
        self.assertGreater(result["edge_summary"]["flash_bytes"], 0)
        self.assertGreater(result["edge_summary"]["ram_bytes"], 0)

        c_header = result["c_header"]
        self.assertIn("#ifndef VOC_EDGE_MODEL_H", c_header)
        self.assertIn("#define VOC_NUM_CLASSES 3", c_header)
        self.assertIn("VOC_WEIGHTS", c_header)
        self.assertIn("voc_edge_predict", c_header)
        self.assertTrue(any(s == "completed" and p == 100 for s, p in stages))

    def test_04_small_dataset_fallback_and_binary_edge_header(self):
        # 2 classes, 1 session per class, 4 rows each -> 8 clean rows, GroupKFold invalid (each fold has 1 class)
        rows = _make_synthetic_rows(sessions_per_class=1, rows_per_session=4, classes=("AMBIENT", "ALCOHOL"))
        result = ml_trainer.run_training_benchmark(rows)
        self.assertTrue(
            result["cv_strategy"].startswith("StratifiedKFold(")
            or result["cv_strategy"] == "small_dataset_fallback"
        )
        # Binary LogisticRegression must expand coef_ to 2 rows in C header
        self.assertIn("#define VOC_NUM_CLASSES 2", result["c_header"])
        self.assertIn("VOC_CLASS_NAMES", result["c_header"])
        self.assertIn("voc_edge_predict", result["c_header"])

    def test_05_very_small_dataset_hits_small_dataset_fallback(self):
        # 2 classes where one class has only 1 row (total 6 rows) -> triggers small_dataset_fallback
        rows_a = _make_synthetic_rows(sessions_per_class=1, rows_per_session=5, classes=("AMBIENT",))
        rows_b = _make_synthetic_rows(sessions_per_class=1, rows_per_session=1, classes=("ALCOHOL",))
        for r in rows_b:
            r["session_id"] = 999
        result = ml_trainer.run_training_benchmark(rows_a + rows_b)
        self.assertEqual(result["cv_strategy"], "small_dataset_fallback")


class TestMLTrainingAPI(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.client = ASGIClient(backend_main.app)
        ml_trainer._TRAINING_JOBS.clear()

    async def _login_token(self, username: str, password: str) -> str:
        res = await self.client.post(
            "/api/auth/login",
            json_body={"username": username, "password": password},
        )
        self.assertEqual(res.status, 200, f"Login failed for {username}: {res.text}")
        return res.json["access_token"]

    async def test_01_rbac_boundaries_on_ml_training_endpoints(self):
        # Seed a dummy completed job so 404 doesn't mask 401/403
        job = ml_trainer.create_training_job()
        job["status"] = "completed"
        job["stage"] = "completed"
        job["progress"] = 100
        job["_c_header"] = "/* stub */"
        jid = job["job_id"]

        # 1. Anonymous -> 401 on all 4 endpoints
        self.client.clear_auth_token()
        self.assertEqual((await self.client.post("/api/model/train", json_body={})).status, 401)
        self.assertEqual((await self.client.get(f"/api/model/train/{jid}")).status, 401)
        self.assertEqual((await self.client.post(f"/api/model/train/{jid}/activate", json_body={})).status, 401)
        self.assertEqual((await self.client.get(f"/api/model/train/{jid}/edge-header")).status, 401)

        # 2. Viewer -> 403 on all 4 endpoints
        viewer_tok = await self._login_token("viewer", "viewer1234")
        self.client.set_auth_token(viewer_tok)
        self.assertEqual((await self.client.post("/api/model/train", json_body={})).status, 403)
        self.assertEqual((await self.client.get(f"/api/model/train/{jid}")).status, 403)
        self.assertEqual((await self.client.post(f"/api/model/train/{jid}/activate", json_body={})).status, 403)
        self.assertEqual((await self.client.get(f"/api/model/train/{jid}/edge-header")).status, 403)

        # 3. Operator -> 403 on /train, /activate, /edge-header; 200 on GET /train/{job_id}
        op_tok = await self._login_token("operator", "operator1234")
        self.client.set_auth_token(op_tok)
        self.assertEqual((await self.client.post("/api/model/train", json_body={})).status, 403)
        self.assertEqual((await self.client.get(f"/api/model/train/{jid}")).status, 200)
        self.assertEqual((await self.client.post(f"/api/model/train/{jid}/activate", json_body={})).status, 403)
        self.assertEqual((await self.client.get(f"/api/model/train/{jid}/edge-header")).status, 403)

    async def test_02_train_returns_503_when_db_unavailable(self):
        eng_tok = await self._login_token("engineer", "engineer1234")
        self.client.set_auth_token(eng_tok)
        with patch.object(models_router_mod, "get_pool", new=AsyncMock(return_value=None)):
            res = await self.client.post("/api/model/train", json_body={})
        self.assertEqual(res.status, 503)

    async def test_03_invalid_and_missing_job_id_handling(self):
        admin_tok = await self._login_token("admin", "admin1234")
        self.client.set_auth_token(admin_tok)

        bad_res = await self.client.get("/api/model/train/bad$id!!")
        self.assertEqual(bad_res.status, 400)

        missing_res = await self.client.get("/api/model/train/nonexistent123")
        self.assertEqual(missing_res.status, 404)

    async def test_04_full_e2e_train_poll_activate_predict_and_edge_header(self):
        admin_tok = await self._login_token("admin", "admin1234")
        self.client.set_auth_token(admin_tok)

        rows = _make_synthetic_rows(sessions_per_class=3, rows_per_session=12, classes=("AMBIENT", "ALCOHOL", "THINNER"))
        fake_pool = _FakePool(rows)

        orig_model_path = model_loader.MODEL_PATH
        orig_pipeline = model_loader._pipeline
        with tempfile.TemporaryDirectory() as tmpdir:
            temp_model_path = os.path.join(tmpdir, "voc_model.pkl")
            model_loader.MODEL_PATH = temp_model_path
            try:
                with patch.object(models_router_mod, "get_pool", new=AsyncMock(return_value=fake_pool)):
                    start_res = await self.client.post("/api/model/train", json_body={})
                self.assertEqual(start_res.status, 202, start_res.text)
                job_id = start_res.json["job_id"]

                # Poll until completed (max 15s)
                final_job = None
                for _ in range(150):
                    poll_res = await self.client.get(f"/api/model/train/{job_id}")
                    self.assertEqual(poll_res.status, 200)
                    final_job = poll_res.json
                    if final_job["status"] in ("completed", "failed"):
                        break
                    await asyncio.sleep(0.05)

                self.assertIsNotNone(final_job)
                self.assertEqual(final_job["status"], "completed", f"Job failed: {final_job.get('error')}")
                self.assertEqual(len(final_job["models"]), 4)
                self.assertIsNotNone(final_job["winner"])
                self.assertIsNotNone(final_job["edge_summary"])

                # Download ESP32 C99 header
                hdr_res = await self.client.get(f"/api/model/train/{job_id}/edge-header")
                self.assertEqual(hdr_res.status, 200)
                self.assertIn("VOC_NUM_CLASSES", hdr_res.text)
                self.assertIn("VOC_WEIGHTS", hdr_res.text)
                self.assertIn("voc_edge_predict", hdr_res.text)

                # Activate winning model atomically in temp directory
                act_res = await self.client.post(f"/api/model/train/{job_id}/activate", json_body={})
                self.assertEqual(act_res.status, 200, act_res.text)
                self.assertEqual(act_res.json["status"], "activated")
                self.assertTrue(act_res.json["loaded"])
                self.assertTrue(os.path.exists(temp_model_path))
                self.assertTrue(os.path.exists(os.path.join(tmpdir, "model_meta.json")))

                # Verify /api/model/status includes meta and never leaks absolute paths
                status_res = await self.client.get("/api/model/status")
                self.assertEqual(status_res.status, 200)
                self.assertTrue(status_res.json["loaded"])
                self.assertEqual(status_res.json["artifact"], "voc_model.pkl")
                self.assertEqual(status_res.json["meta"]["job_id"], job_id)
                self.assertNotIn(tmpdir, status_res.text)

                # Verify live model_loader.predict() works on raw sensor dict AND partial dict
                pred_res = model_loader.predict({
                    "temp": 26.5, "rh": 58.0, "pm25": 14.0, "tvoc": 420.0, "eco2": 720.0,
                    "mq2": 1450, "mq3": 2900, "mq135": 1150, "mq8": 820,
                    "mics_co": 1500, "no2": 410, "nh3": 1250,
                })
                self.assertTrue(pred_res["available"])
                self.assertIn("prediction", pred_res)
                self.assertGreaterEqual(pred_res["confidence"], 0.0)

                partial_res = model_loader.predict({"tvoc": 250, "mq3": 1500})
                self.assertTrue(partial_res["available"])
                self.assertIn("prediction", partial_res)
            finally:
                model_loader.MODEL_PATH = orig_model_path
                model_loader._pipeline = orig_pipeline


if __name__ == "__main__":
    unittest.main()
