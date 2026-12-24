"""Threshold alerts: wording for falling-voltage channels, duration, acknowledged alerts, provisional MiCS limits."""
import os
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))
os.environ["ENVIRONMENT"] = "development"

from core import state
from core.mics_limits import provisional_limits_mv
from main import app  # noqa: F401  (loads the routers in the same order as production)
from routers import ingest

OPEN = ("Active", "Acknowledged", "In progress")
LIMITS = {
    "tvoc": {"warn": 200.0, "critical": 400.0, "duration": 15.0, "hyst": 20.0},
    "nh3": {"warn": 1000.0, "critical": 520.0, "duration": 15.0, "hyst": 40.0},
}
CLEAN = {"tvoc": 50.0, "nh3": 1900}


class FakeAlertTable:
    """Just enough of the alerts table for _auto_alert; honours the status list in each query."""

    def __init__(self):
        self.rows = []

    def _matching(self, sql, prefix):
        statuses = [s for s in OPEN if f"'{s}'" in sql.split("status", 1)[1] or f"'{s}'" in sql.split("WHERE", 1)[1]]
        return [r for r in self.rows if r["status"] in statuses and r["message"].startswith(prefix.rstrip("%"))]

    async def fetchrow(self, sql, *args):
        if "LIKE 'AI%'" in sql:
            rows = self._matching(sql, "AI%")
        else:
            rows = self._matching(sql, args[1])
        rows.sort(key=lambda r: (r["level"] == "Critical", r["id"]))
        return rows[-1] if rows else None

    async def execute(self, sql, *args):
        if "INSERT INTO alerts" in sql:
            level, message = (args[1], args[2]) if len(args) == 3 else ("High", args[1])
            self.rows.append({"id": len(self.rows) + 1, "level": level, "message": message, "status": "Active"})
        elif "SET level" in sql:
            row = self.rows[args[2] - 1]
            row["level"], row["message"] = args[0], args[1]
        elif "WHERE id" in sql:
            self.rows[args[0] - 1]["status"] = "Resolved"
        else:
            for row in self._matching(sql, args[1]):
                row["status"] = "Resolved"


class TestThresholdAlerts(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.table = FakeAlertTable()
        self.now = 1000.0
        for store in (state._last_alert_time, state._alert_condition_since, state._alcohol_confirmations):
            patcher = patch.dict(store, {}, clear=True)
            patcher.start()
            self.addCleanup(patcher.stop)
        limits = patch.object(ingest, "THRESHOLDS", LIMITS)
        limits.start()
        self.addCleanup(limits.stop)

    async def frames(self, seconds, ai=None, step=3.0, **values):
        """Send one frame every `step` seconds, covering `seconds` from the first to the last frame."""
        for i in range(int(seconds / step) + 1):
            with patch.object(ingest.time, "monotonic", return_value=self.now):
                await ingest._auto_alert(self.table, "BOX-T", 1, {**CLEAN, **values}, ai or {"prediction": "AMBIENT"})
            self.now += step

    async def test_falling_voltage_channel_says_below_the_limit(self):
        await self.frames(15, nh3=894)
        self.assertEqual(self.table.rows[0]["message"], "NH3 ต่ำกว่าเกณฑ์เตือน: 894 (เกณฑ์ 1000.0)")
        await self.frames(15, nh3=328)
        self.assertEqual(self.table.rows[0]["message"], "NH3 ต่ำกว่าเกณฑ์วิกฤต: 328 (เกณฑ์ 520.0)")
        self.assertEqual(self.table.rows[0]["level"], "Critical")

    async def test_rising_channel_keeps_its_wording(self):
        await self.frames(15, tvoc=203.0)
        self.assertEqual(self.table.rows[0]["message"], "TVOC สูงเกินปกติ: 203.0 (เกณฑ์ 200.0)")

    async def test_short_spike_does_not_alert_and_a_sustained_one_does(self):
        await self.frames(12, tvoc=900.0)
        await self.frames(0, tvoc=50.0)
        await self.frames(12, tvoc=900.0)
        self.assertEqual(self.table.rows, [])
        await self.frames(3, tvoc=900.0)
        self.assertEqual([r["level"] for r in self.table.rows], ["Critical"])

    async def test_a_data_gap_restarts_the_duration(self):
        await self.frames(0, tvoc=900.0)
        self.now += 600
        await self.frames(0, tvoc=900.0)
        self.assertEqual(self.table.rows, [])

    async def test_zero_duration_alerts_on_the_first_frame(self):
        with patch.dict(LIMITS["tvoc"], {"duration": 0}):
            await self.frames(0, tvoc=250.0)
        self.assertEqual(len(self.table.rows), 1)

    async def test_acknowledged_alert_is_not_duplicated_and_resolves_on_recovery(self):
        for status in ("Acknowledged", "In progress"):
            with self.subTest(status=status):
                self.table.rows.clear()
                await self.frames(90, tvoc=250.0)
                self.table.rows[0]["status"] = status
                await self.frames(120, tvoc=250.0)
                self.assertEqual(len(self.table.rows), 1)
                await self.frames(12, tvoc=50.0)
                self.assertEqual(self.table.rows[0]["status"], status)
                await self.frames(6, tvoc=50.0)
                self.assertEqual(self.table.rows[0]["status"], "Resolved")

    async def test_value_just_under_the_limit_does_not_resolve(self):
        await self.frames(15, tvoc=250.0)
        await self.frames(60, tvoc=195.0)
        self.assertEqual(self.table.rows[0]["status"], "Active")

    async def test_critical_after_acknowledged_warning_raises_a_new_alert(self):
        await self.frames(15, tvoc=250.0)
        self.table.rows[0]["status"] = "Acknowledged"
        await self.frames(30, tvoc=900.0)
        self.assertEqual([(r["level"], r["status"]) for r in self.table.rows],
                         [("Warning", "Acknowledged"), ("Critical", "Active")])
        await self.frames(18, tvoc=50.0)
        self.assertEqual({r["status"] for r in self.table.rows}, {"Resolved"})

    async def test_acknowledged_ai_alert_resolves_when_air_is_normal(self):
        danger = {"prediction": "THINNER", "confidence": 90, "is_dangerous": True}
        await self.frames(0, ai=danger)
        self.table.rows[0]["status"] = "Acknowledged"
        await self.frames(90, ai=danger)
        self.assertEqual(len(self.table.rows), 1)
        await self.frames(0)
        self.assertEqual(self.table.rows[0]["status"], "Resolved")


class TestProvisionalMicsLimits(unittest.TestCase):
    def test_limits_follow_the_clean_air_baseline(self):
        self.assertEqual(provisional_limits_mv("no2", 2680, 3300), {"warn": 2958, "critical": 3120, "provisional": True})
        self.assertEqual(provisional_limits_mv("mics", 2650, 3300), {"warn": 1666, "critical": 956, "provisional": True})
        low, high = (provisional_limits_mv("no2", v, 3300)["warn"] for v in (2590, 2770))
        self.assertLess(low, high)

    def test_direction_matches_each_gas(self):
        for field in ("mics", "nh3"):
            limits = provisional_limits_mv(field, 2000, 3300)
            self.assertTrue(limits["critical"] < limits["warn"] < 2000)
        no2 = provisional_limits_mv("no2", 2000, 3300)
        self.assertTrue(2000 < no2["warn"] < no2["critical"] < 3300)

    def test_reading_at_the_supply_rail_is_rejected(self):
        with self.assertRaises(ValueError):
            provisional_limits_mv("no2", 3300, 3300)


if __name__ == "__main__":
    unittest.main()
