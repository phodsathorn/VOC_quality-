-- Ensure training_sessions exists and add operator and quality_flag columns
CREATE TABLE IF NOT EXISTS training_sessions (
    id               SERIAL PRIMARY KEY,
    box_id           VARCHAR(50) NOT NULL,
    label            VARCHAR(100) NOT NULL,
    note             TEXT DEFAULT '',
    target_ppm       NUMERIC(10, 2),
    liquid_volume    NUMERIC(10, 4),
    volume_unit      VARCHAR(20) DEFAULT 'uL',
    chamber_volume_l NUMERIC(10, 2),
    operator         VARCHAR(50),
    quality_flag     VARCHAR(20) NOT NULL DEFAULT 'OK',
    started_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    ended_at         TIMESTAMPTZ
);
ALTER TABLE training_sessions ADD COLUMN IF NOT EXISTS operator VARCHAR(50);
ALTER TABLE training_sessions ADD COLUMN IF NOT EXISTS quality_flag VARCHAR(20) NOT NULL DEFAULT 'OK';
