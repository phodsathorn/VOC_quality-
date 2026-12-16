-- 007_ota_binary_persistence.sql
-- Persist OTA firmware .bin payloads in PostgreSQL BYTEA so 1-click Rollback and
-- Cloud Pull OTA survive ephemeral container restarts/redeploys on Render.
-- Also ensures maintenance_state.updated_at exists on older production schemas.

CREATE TABLE IF NOT EXISTS ota_firmwares (
    id              SERIAL PRIMARY KEY,
    version         VARCHAR(30) UNIQUE NOT NULL,
    filename        VARCHAR(255) NOT NULL,
    size_bytes      INTEGER NOT NULL,
    status          VARCHAR(20) DEFAULT 'ACTIVE',
    release_notes   TEXT,
    sha256_checksum VARCHAR(64),
    signature_ecdsa TEXT,
    signed_by       VARCHAR(100),
    is_signed       BOOLEAN DEFAULT FALSE,
    binary_data     BYTEA,
    created_at      TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS maintenance_state (
    key         VARCHAR(50) PRIMARY KEY,
    state       JSONB NOT NULL,
    updated_at  TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE ota_firmwares
    ADD COLUMN IF NOT EXISTS binary_data BYTEA;

ALTER TABLE maintenance_state
    ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();
