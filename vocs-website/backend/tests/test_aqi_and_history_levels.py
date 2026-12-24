"""Thai PM2.5 AQI, History critical level and out-of-range PM2.5 marks."""
import json
import os
import sys
import unittest
from pathlib import Path
from unittest.mock import AsyncMock, patch

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

os.environ["ENVIRONMENT"] = "development"

import db  # noqa: E402
import main  # noqa: E402
from routers.dashboard import _compute_pm25_aqi  # noqa: E402
from routers.exports import _pm25_range_note  # noqa: E402
from tests.asgi_client import ASGIClient  # noqa: E402

# The frontend test reads the same file, so both sides must give the same values.
CASES = json.loads((Path(__file__).parent / "fixtures" / "pm25_aqi_cases.json").read_text())


class ThaiAqiTests(unittest.TestCase):
    def test_shared_cases(self):
        for pm25, expected in CASES:
            with self.subTest(pm25=pm25):
                result = _compute_pm25_aqi(pm25)
                self.assertEqual(result["value"] if result else None, expected)
        self.assertIsNone(_compute_pm25_aqi(float("nan")))

    def test_levels(self):
        for pm25, level in ((15.0, 1), (25.0, 2), (35, 3), (75.0, 4), (75.1, 5)):
            self.assertEqual(_compute_pm25_aqi(pm25)["level"], level)


class HistoryLevelTests(unittest.IsolatedAsyncioTestCase):
    async def _trend(self, **values):
        row = {"timestamp": "2026-12-24 08:00", "sample_count": 10, "tvoc_max": 50.0, "tvoc_p95": 50.0,
               "pm25_max": 10.0, "pm25_max_in_range": 10.0, "eco2_max": 500.0, **values}
        pool = AsyncMock()
        pool.fetch.return_value = [row]
        limits = {"tvoc": {"warn": 220, "critical": 660}, "pm25": {"warn": 37.5, "critical": 75},
                  "eco2": {"warn": 1000, "critical": 2000}}
        with patch.object(db, "_pool", pool), patch.dict(main.THRESHOLDS, limits):
            res = await ASGIClient(main.app).get("/api/readings/trends")
        self.assertEqual(res.status, 200, res.text)
        self.assertIn("pm25_max_in_range", pool.fetch.call_args.args[0])
        return res.json[0]["is_warning"], res.json[0]["is_critical"]

    async def test_critical_uses_the_settings_limit(self):
        self.assertEqual(await self._trend(), (False, False))
        self.assertEqual(await self._trend(tvoc_max=659.0), (True, False))
        self.assertEqual(await self._trend(tvoc_max=660.0), (True, True))
        self.assertEqual(await self._trend(pm25_max=75.0, pm25_max_in_range=75.0), (True, True))

    async def test_impossible_pm25_is_not_critical(self):
        self.assertEqual(await self._trend(pm25_max=5000.0), (True, False))

    def test_export_note(self):
        self.assertEqual(_pm25_range_note(1000), "")
        self.assertEqual(_pm25_range_note(1000.1), "OUT_OF_SENSOR_RANGE")
        self.assertEqual(_pm25_range_note(None), "")


if __name__ == "__main__":
    unittest.main()
