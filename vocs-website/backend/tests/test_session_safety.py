"""Safety rules for data-collection sessions (2026-12-20 manual clean-air test findings)."""
import os
import sys
import unittest
from datetime import datetime, timedelta, timezone
from unittest.mock import AsyncMock, patch

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from main import app  # noqa: E402
import core.state as state  # noqa: E402
from tests.asgi_client import ASGIClient  # noqa: E402


class TestSessionAlertMuteLimit(unittest.TestCase):
    def tearDown(self):
        state.set_experiment_alert_mute("BOX-T", False)

    def test_fresh_session_mutes_alerts(self):
        started = datetime.now(timezone.utc) - timedelta(minutes=10)
        self.assertTrue(state.is_experiment_alert_muted("BOX-T", has_active_session=True, session_started_at=started))

    def test_forgotten_session_does_not_silence_alerts_forever(self):
        started = datetime.now(timezone.utc) - timedelta(days=13)  # like session #1
        self.assertFalse(state.is_experiment_alert_muted("BOX-T", has_active_session=True, session_started_at=started))
        mute = state.get_experiment_mute_state("BOX-T", has_active_session=True, session_started_at=started)
        self.assertFalse(mute["muted"])
        self.assertTrue(mute["stale_session"])
        self.assertGreater(mute["session_age_sec"], 13 * 86400 - 5)

    def test_clean_air_session_end_restores_alerts_immediately(self):
        state._on_training_session_state_change("BOX-T", True, "Training Session: AMBIENT")
        state._on_training_session_state_change("BOX-T", False, "Post-Session Purge: AMBIENT")
        self.assertFalse(state.is_experiment_alert_muted("BOX-T"))

    def test_chemical_session_end_keeps_purge_grace(self):
        state._on_training_session_state_change("BOX-T", True, "Training Session: ALCOHOL")
        state._on_training_session_state_change("BOX-T", False, "Post-Session Purge: ALCOHOL")
        self.assertTrue(state.is_experiment_alert_muted("BOX-T"))


class TestIngestSessionTagging(unittest.IsolatedAsyncioTestCase):
    async def _ingest(self, open_session_id, sent_session_id):
        """open_session_id: the session the DB has open (None = none). Returns the session_id stored."""
        stored = {}

        async def fetchrow(sql, *args):
            if "FROM training_sessions" in sql:
                box, wanted = args[0], args[1]
                if open_session_id is None or (wanted is not None and wanted != open_session_id):
                    return None
                return {"id": open_session_id, "started_at": datetime.now(timezone.utc), "label": "AMBIENT"}
            if "INSERT INTO sensor_readings" in sql:
                stored["session_id"] = args[13]
                return {"id": 1}
            return None

        pool = AsyncMock()
        pool.fetchrow = AsyncMock(side_effect=fetchrow)
        pool.fetchval = AsyncMock(return_value=None)
        pool.fetch = AsyncMock(return_value=[])
        pool.execute = AsyncMock(return_value=None)
        body = {"box_id": "BOX-001", "temp": 30, "rh": 60, "pm25": 20, "tvoc": 10, "eco2": 450,
                "mq2": 380, "mq3": 400, "mq135": 460, "mq8": 730, "mics_co": 3000, "no2": 2200, "nh3": 1900,
                "firmware_ver": "1.3.0"}
        if sent_session_id is not None:
            body["session_id"] = sent_session_id
        client = ASGIClient(app)
        with patch("routers.ingest.get_pool", return_value=pool):
            res = await client.post("/api/ingest", json_body=body,
                                    headers={"X-Device-Token": "voc-device-box001-secret-token"})
        self.assertEqual(res.status, 200, res.text)
        # Session piggyback for firmware >= 1.4.0: the reply carries the session the frame joined.
        self.assertEqual(res.json["session_id"], stored.get("session_id") or 0)
        return stored.get("session_id")

    async def test_frame_after_stop_is_not_tagged_with_the_ended_session(self):
        # Firmware still sends session 8 for up to ~10 s after the user pressed stop.
        self.assertIsNone(await self._ingest(open_session_id=None, sent_session_id=8))

    async def test_frame_during_session_is_tagged(self):
        self.assertEqual(await self._ingest(open_session_id=9, sent_session_id=9), 9)
        self.assertEqual(await self._ingest(open_session_id=9, sent_session_id=None), 9)


if __name__ == "__main__":
    unittest.main()
