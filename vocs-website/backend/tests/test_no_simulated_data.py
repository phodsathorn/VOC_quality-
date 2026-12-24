"""An unreadable database must be reported, never replaced by sample or empty data, and exports claim no certification."""
import io
import os
import sys
import unittest
import zipfile
from datetime import datetime, timezone
from pathlib import Path
from unittest.mock import AsyncMock, patch

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

os.environ["ENVIRONMENT"] = "development"

import db  # noqa: E402
import main  # noqa: E402
from core import state  # noqa: E402
from core.security import get_current_user  # noqa: E402
from routers import dashboard  # noqa: E402
from tests.asgi_client import ASGIClient, add_open_alert  # noqa: E402

READS = (
    "/api/readings/trends",
    "/api/air-quality/daily",
    "/api/dashboard/history",
    "/api/export/csv",
    "/api/export/xlsx",
    "/api/export/pdf",
    "/api/devices",
    "/api/emissions/stacks",
    "/api/emissions/permits",
    "/api/model/metadata",
)
CLAIMS = ("17025", "VERIFIED", "CERTIFICATE", "ACCREDIT", "COMPLIANT", "COMPLIANCE")


def _broken_pool():
    pool = AsyncMock()
    pool._closed = False
    for name in ("fetch", "fetchrow", "fetchval", "execute"):
        getattr(pool, name).side_effect = ConnectionError("db is down")
    return pool


class NoSimulatedDataTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.client = ASGIClient(main.app)
        self._as("admin")
        self.addCleanup(main.app.dependency_overrides.pop, get_current_user, None)

    def _as(self, role, boxes=()):
        user = {"id": 1, "username": role, "role": role, "assigned_boxes": list(boxes), "is_active": True}
        main.app.dependency_overrides[get_current_user] = lambda: user

    async def test_no_connection_is_reported(self):
        with patch.object(db, "_pool", None):
            for path in (*READS, "/api/reports/yearly-emissions"):
                with self.subTest(path=path):
                    self.assertEqual((await self.client.get(path)).status, 503)

    async def test_failed_query_is_reported(self):
        paths = [*READS, "/api/alerts", "/api/alerts/summary", "/api/alerts/resolve-all/count",
                  "/api/line/subscribers", "/api/export/history"]
        with patch.object(db, "_pool", _broken_pool()):
            for path in paths:
                with self.subTest(path=path):
                    res = await self.client.get(path)
                    self.assertEqual(res.status, 503)
                    self.assertEqual(res.json, {"detail": "Database unavailable"})

    async def test_lab_result_is_not_accepted_without_a_database(self):
        body = {"stack_id": "STACK-01", "pollutant": "VOC", "concentration_mg_m3": 1.0, "verified_flow_m3_h": 1.0,
                "operating_hours_annual": 1.0, "lab_cert_id": "X", "is_accredited_lab": False}
        with patch.object(db, "_pool", None):
            res = await self.client.post("/api/emissions/stack-measurement", json_body=body)
        self.assertEqual(res.status, 503)

    async def test_bad_date_is_a_client_error(self):
        with patch.object(db, "_pool", AsyncMock(_closed=False)):
            for path in ("/api/readings/trends", "/api/export/csv"):
                self.assertEqual((await self.client.get(f"{path}?date_from=yesterday")).status, 422)

    def test_no_sample_alerts_or_people_at_start(self):
        source = Path(state.__file__).read_text()
        self.assertNotIn("285 ppb", source)
        self.assertNotIn("Somchai", source)

    async def test_exports_claim_no_certification_and_keep_missing_values_blank(self):
        pool = AsyncMock(_closed=False)
        pool.fetch.return_value = [{"recorded_at": "2026-12-24 08:00:00", "box_id": "BOX-001", "label": "AMBIENT",
                                    "is_valid": True, "validation_reason": "PASS", "tvoc": 55, "pm25": None}]
        with patch.object(db, "_pool", pool):
            texts = {f: (await self.client.get(f"/api/export/{f}")) for f in ("csv", "xlsx", "pdf")}
        book = zipfile.ZipFile(io.BytesIO(texts["xlsx"].body))
        sheets = [book.read(n).decode() for n in book.namelist() if "worksheets" in n]
        for name, text in {"csv": texts["csv"].text, "pdf": texts["pdf"].text, "xlsx": "".join(sheets)}.items():
            for claim in CLAIMS:
                self.assertNotIn(claim, text.upper(), f"{name}: {claim}")
            self.assertIn("Not laboratory results", text, name)
        self.assertIn("<v>55.0</v>", sheets[1])
        self.assertNotIn("<v>0.0</v>", sheets[1])

    async def test_pm10_is_never_derived_from_pm25(self):
        now = datetime.now(timezone.utc)

        async def fetchrow(sql, *args):
            if "FROM devices" in sql:
                return {"box_id": "BOX-001", "firmware": "1.4.3", "model_ver": "v", "last_seen": now}
            if "FROM sensor_readings" in sql:
                return {**{k: None for k in ("mq2", "mq3", "mq135", "mq8", "mics_co", "no2", "nh3")},
                        "recorded_at": now, "pm25": 20.0, "pm10": self.pm10}
            return None

        pool = AsyncMock(_closed=False)
        pool.fetchrow.side_effect = fetchrow
        pool.fetchval.return_value = None
        pool.fetch.return_value = []
        for self.pm10, expected in ((None, None), (31.0, 31.0)):
            with patch.object(db, "_pool", pool), patch.dict(state._box_experiment_extras, clear=True), \
                    patch.dict(dashboard._dashboard_cache, clear=True):
                res = await self.client.get("/api/dashboard/latest")
            self.assertEqual(res.status, 200, res.text)
            self.assertEqual(res.json["environment"]["pm10"], expected)

    async def test_resolve_all_count_uses_the_same_boxes_as_resolve_all(self):
        saved = list(main._in_memory_alerts)
        self.addCleanup(lambda: main._in_memory_alerts.__setitem__(slice(None), saved))
        main._in_memory_alerts.clear()
        for box in ("BOX-001", "BOX-001", "BOX-002"):
            add_open_alert(main._in_memory_alerts, box)
        with patch.object(db, "_pool", None):
            for role, boxes, expected in (("admin", (), 3), ("operator", ("BOX-001",), 2), ("operator", (), 0)):
                self._as(role, boxes)
                self.assertEqual((await self.client.get("/api/alerts/resolve-all/count")).json, {"count": expected})
            self._as("viewer")
            self.assertEqual((await self.client.get("/api/alerts/resolve-all/count")).status, 403)
            self._as("operator", ("BOX-001",))
            closed = await self.client.post("/api/alerts/resolve-all", json_body={})
        self.assertEqual(closed.json["resolved_count"], 2)


if __name__ == "__main__":
    unittest.main()
