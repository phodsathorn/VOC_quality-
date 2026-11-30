-- Migration 004: Training & Experiment Sessions

CREATE TABLE IF NOT EXISTS training_sessions (
    id               SERIAL PRIMARY KEY,
    box_id           VARCHAR(50) NOT NULL,
    label            VARCHAR(100) NOT NULL,
    note             TEXT DEFAULT '',
    target_ppm       NUMERIC(10, 2),
    liquid_volume    NUMERIC(10, 4),
    volume_unit      VARCHAR(20) DEFAULT 'uL',
    chamber_volume_l NUMERIC(10, 2),
    started_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    ended_at         TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_training_sessions_box_time
    ON training_sessions (box_id, started_at DESC);

ALTER TABLE sensor_readings ADD COLUMN IF NOT EXISTS session_id INTEGER;
CREATE INDEX IF NOT EXISTS idx_sensor_readings_session_id
    ON sensor_readings (session_id);
