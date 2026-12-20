-- 009_legacy_bootstrap_schema.sql
-- Schema that used to live inline in main.py::_init_db_tables() and ran on every startup.
-- Moved here verbatim (2026-12-20) so migrations/ is the single source of truth.
-- Every statement is idempotent (IF NOT EXISTS / ON CONFLICT), so applying it to a
-- database that already ran the old startup code changes nothing.
-- NOTE: it seeds the four default accounts. Change their passwords after first boot.
CREATE TABLE IF NOT EXISTS ota_firmwares (
    id SERIAL PRIMARY KEY,
    version VARCHAR(30) UNIQUE NOT NULL,
    filename VARCHAR(150) NOT NULL,
    size_bytes BIGINT NOT NULL,
    status VARCHAR(20) DEFAULT 'ACTIVE',
    release_notes TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS ota_reports (
    id BIGSERIAL PRIMARY KEY,
    box_id VARCHAR(50) NOT NULL,
    version VARCHAR(30) NOT NULL,
    status VARCHAR(20) NOT NULL,
    error_code INTEGER DEFAULT 0,
    error_detail TEXT,
    reported_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS system_logs (
    id BIGSERIAL PRIMARY KEY,
    category VARCHAR(30) NOT NULL,
    action VARCHAR(50) NOT NULL,
    status VARCHAR(20) DEFAULT 'INFO',
    detail TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW()
);
ALTER TABLE devices ADD COLUMN IF NOT EXISTS last_ota_status VARCHAR(50);
ALTER TABLE devices ADD COLUMN IF NOT EXISTS last_ota_error TEXT;
CREATE TABLE IF NOT EXISTS device_commands (
    id BIGSERIAL PRIMARY KEY, box_id VARCHAR(50) NOT NULL,
    action VARCHAR(50) NOT NULL, payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    status VARCHAR(20) NOT NULL DEFAULT 'PENDING', created_at TIMESTAMPTZ DEFAULT NOW(),
    completed_at TIMESTAMPTZ, result JSONB
);
CREATE TABLE IF NOT EXISTS sensor_calibrations (
    id BIGSERIAL PRIMARY KEY, box_id VARCHAR(50) NOT NULL,
    requested_at TIMESTAMPTZ DEFAULT NOW(), completed_at TIMESTAMPTZ,
    status VARCHAR(20) NOT NULL DEFAULT 'PENDING', baselines JSONB, detail TEXT
);
CREATE TABLE IF NOT EXISTS sensor_runtime (
    box_id VARCHAR(50) NOT NULL, sensor_id VARCHAR(30) NOT NULL,
    online_seconds BIGINT NOT NULL DEFAULT 0, last_seen TIMESTAMPTZ,
    last_device_uptime BIGINT, PRIMARY KEY (box_id, sensor_id)
);
CREATE TABLE IF NOT EXISTS sensor_status_logs (
    id BIGSERIAL PRIMARY KEY, box_id VARCHAR(50) NOT NULL,
    recorded_at TIMESTAMPTZ DEFAULT NOW(), device_uptime_sec BIGINT,
    statuses JSONB NOT NULL
);

INSERT INTO ota_firmwares (version, filename, size_bytes, status, release_notes)
VALUES ('1.0.2', 'firmware_1.0.2.bin', 1198560, 'ACTIVE', 'Production baseline firmware with I2C glitch filter and glassmorphism Web OTA')
ON CONFLICT (version) DO NOTHING;

-- Phase W1: Authentication, Role-based Access Control (RBAC) & Audit Trail
CREATE TABLE IF NOT EXISTS users (
    id SERIAL PRIMARY KEY,
    username VARCHAR(50) UNIQUE NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    full_name VARCHAR(100),
    role VARCHAR(20) NOT NULL CHECK (role IN ('operator', 'engineer', 'admin', 'viewer')),
    site VARCHAR(50) DEFAULT 'Main Plant',
    assigned_boxes TEXT[] DEFAULT '{}',
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW(),
    last_login TIMESTAMPTZ
);
ALTER TABLE devices ADD COLUMN IF NOT EXISTS device_token_hash VARCHAR(255);
ALTER TABLE devices ADD COLUMN IF NOT EXISTS site VARCHAR(50) DEFAULT 'Main Plant';
ALTER TABLE devices ADD COLUMN IF NOT EXISTS is_active BOOLEAN DEFAULT TRUE;

CREATE TABLE IF NOT EXISTS audit_events (
    id BIGSERIAL PRIMARY KEY,
    timestamp TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    user_id INTEGER REFERENCES users(id),
    username VARCHAR(50),
    role VARCHAR(20),
    ip_address VARCHAR(45),
    action VARCHAR(50) NOT NULL,
    resource_type VARCHAR(50) NOT NULL,
    resource_id VARCHAR(100),
    details JSONB NOT NULL DEFAULT '{}'::jsonb,
    status VARCHAR(20) NOT NULL DEFAULT 'SUCCESS'
);
CREATE INDEX IF NOT EXISTS idx_audit_events_time ON audit_events (timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_audit_events_user ON audit_events (username, timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_audit_events_resource ON audit_events (resource_type, resource_id);

INSERT INTO users (username, password_hash, full_name, role, site, assigned_boxes)
VALUES
    ('admin',    '$2b$12$R85.RR54e7FJqg1z0JZ4.Oh4wRYHhhbu517fTd34HgbxkTKiBsDHG', 'System Administrator',        'admin',    'Main Plant', '{}'),
    ('engineer', '$2b$12$2ftINa0VLTGA71xS9DCxLO0ylDOL8UQiTqEvRQLsmXk.htnupZxau', 'Process & Calibration Engineer', 'engineer', 'Main Plant', '{"BOX-001", "BOX-002"}'),
    ('operator', '$2b$12$LjHTu4H5PQJ5yC1f/SLp/e07AwdF2Gz8umgmuy2Q6AlbOt3iykH/C', 'Line Operator',                 'operator', 'Main Plant', '{"BOX-001", "BOX-002"}'),
    ('viewer',   '$2b$12$agntqqTS7JBX9YfHr7.6d.BQifYeiQGUQcGXFX8QO/JcvasLxCe8O', 'Safety & Compliance Auditor',   'viewer',   'Main Plant', '{}')
ON CONFLICT (username) DO UPDATE
SET assigned_boxes = EXCLUDED.assigned_boxes
WHERE users.assigned_boxes IS NULL OR users.assigned_boxes = '{}';

UPDATE users SET assigned_boxes = '{"BOX-001", "BOX-002"}' WHERE role IN ('operator', 'engineer') AND (assigned_boxes IS NULL OR assigned_boxes = '{}');

UPDATE devices SET device_token_hash = '$2b$12$R85.RR54e7FJqg1z0JZ4.Oh4wRYHhhbu517fTd34HgbxkTKiBsDHG' WHERE box_id = 'BOX-001' AND device_token_hash IS NULL;

-- Phase W2: Alert SLA & 5-Step Workflow Columns
ALTER TABLE alerts ADD COLUMN IF NOT EXISTS sla_deadline TIMESTAMPTZ;
ALTER TABLE alerts ADD COLUMN IF NOT EXISTS acknowledged_at TIMESTAMPTZ;
ALTER TABLE alerts ADD COLUMN IF NOT EXISTS acknowledged_by VARCHAR(50);
ALTER TABLE alerts ADD COLUMN IF NOT EXISTS acknowledged_role VARCHAR(20);
ALTER TABLE alerts ADD COLUMN IF NOT EXISTS in_progress_at TIMESTAMPTZ;
ALTER TABLE alerts ADD COLUMN IF NOT EXISTS in_progress_by VARCHAR(50);
ALTER TABLE alerts ADD COLUMN IF NOT EXISTS resolved_at TIMESTAMPTZ;
ALTER TABLE alerts ADD COLUMN IF NOT EXISTS resolved_by VARCHAR(50);
ALTER TABLE alerts ADD COLUMN IF NOT EXISTS resolution_note TEXT;
ALTER TABLE alerts ADD COLUMN IF NOT EXISTS evidence_url TEXT;
ALTER TABLE alerts ADD COLUMN IF NOT EXISTS verified_at TIMESTAMPTZ;
ALTER TABLE alerts ADD COLUMN IF NOT EXISTS verified_by VARCHAR(50);
ALTER TABLE alerts ADD COLUMN IF NOT EXISTS verification_note TEXT;
ALTER TABLE alerts ADD COLUMN IF NOT EXISTS source_screen VARCHAR(50) DEFAULT 'Web Dashboard';
ALTER TABLE alerts ADD COLUMN IF NOT EXISTS is_sla_breached BOOLEAN DEFAULT FALSE;
ALTER TABLE alerts ADD COLUMN IF NOT EXISTS escalated BOOLEAN DEFAULT FALSE;

-- Update existing Active alerts without deadline
UPDATE alerts SET sla_deadline = created_at + INTERVAL '5 minutes' WHERE sla_deadline IS NULL AND level IN ('Critical', 'High');
UPDATE alerts SET sla_deadline = created_at + INTERVAL '10 minutes' WHERE sla_deadline IS NULL AND level = 'Warning';

-- Phase W2: Maintenance Work Orders Table
CREATE TABLE IF NOT EXISTS maintenance_work_orders (
    id SERIAL PRIMARY KEY,
    box_id VARCHAR(50) NOT NULL,
    task_type VARCHAR(50) NOT NULL,
    title VARCHAR(150) NOT NULL,
    performed_by VARCHAR(50) NOT NULL,
    role VARCHAR(20) NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'COMPLETED',
    checklist JSONB NOT NULL DEFAULT '{}'::jsonb,
    notes TEXT,
    completed_at TIMESTAMPTZ DEFAULT NOW(),
    created_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_mwo_box_time ON maintenance_work_orders (box_id, completed_at DESC);

-- Phase W3 & H2: 5-Year Retention Downsampling, Provenance, Diagnostics & Export Audit
ALTER TABLE sensor_readings ADD COLUMN IF NOT EXISTS is_valid BOOLEAN DEFAULT TRUE;
ALTER TABLE sensor_readings ADD COLUMN IF NOT EXISTS validation_reason VARCHAR(100) DEFAULT 'PASS';
ALTER TABLE sensor_readings ADD COLUMN IF NOT EXISTS calibration_id VARCHAR(50);
ALTER TABLE sensor_readings ADD COLUMN IF NOT EXISTS firmware_ver VARCHAR(20) DEFAULT '1.0.0';
ALTER TABLE sensor_readings ADD COLUMN IF NOT EXISTS model_ver VARCHAR(20) DEFAULT 'v2.1';
ALTER TABLE sensor_readings ADD COLUMN IF NOT EXISTS seq_no BIGINT;
ALTER TABLE sensor_readings ADD COLUMN IF NOT EXISTS wifi_rssi INTEGER;
ALTER TABLE sensor_readings ADD COLUMN IF NOT EXISTS free_heap_kb INTEGER;
ALTER TABLE sensor_readings ADD COLUMN IF NOT EXISTS reset_reason VARCHAR(60);

CREATE TABLE IF NOT EXISTS sensor_readings_hourly (
    id            BIGSERIAL PRIMARY KEY,
    box_id        VARCHAR(20) NOT NULL,
    bucket_start  TIMESTAMPTZ NOT NULL,
    sample_count  INT NOT NULL,
    temp_avg      REAL, temp_min REAL, temp_max REAL,
    rh_avg        REAL, rh_min REAL, rh_max REAL,
    tvoc_avg      REAL, tvoc_min REAL, tvoc_max REAL,
    eco2_avg      REAL, eco2_min REAL, eco2_max REAL,
    pm25_avg      REAL, pm25_min REAL, pm25_max REAL,
    UNIQUE (box_id, bucket_start)
);
CREATE INDEX IF NOT EXISTS idx_readings_hourly_time ON sensor_readings_hourly (box_id, bucket_start DESC);

CREATE TABLE IF NOT EXISTS sensor_readings_daily (
    id            BIGSERIAL PRIMARY KEY,
    box_id        VARCHAR(20) NOT NULL,
    bucket_date   DATE NOT NULL,
    sample_count  INT NOT NULL,
    temp_avg      REAL, temp_min REAL, temp_max REAL,
    rh_avg        REAL, rh_min REAL, rh_max REAL,
    tvoc_avg      REAL, tvoc_min REAL, tvoc_max REAL,
    eco2_avg      REAL, eco2_min REAL, eco2_max REAL,
    pm25_avg      REAL, pm25_min REAL, pm25_max REAL,
    UNIQUE (box_id, bucket_date)
);
CREATE INDEX IF NOT EXISTS idx_readings_daily_date ON sensor_readings_daily (box_id, bucket_date DESC);

CREATE TABLE IF NOT EXISTS export_audit_records (
    id            BIGSERIAL PRIMARY KEY,
    export_id     VARCHAR(64) UNIQUE NOT NULL,
    exported_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    username      VARCHAR(50) NOT NULL,
    role          VARCHAR(20) NOT NULL,
    format        VARCHAR(10) NOT NULL,
    date_from     TIMESTAMPTZ,
    date_to       TIMESTAMPTZ,
    box_id        VARCHAR(20),
    record_count  INT NOT NULL,
    sha256_hash   VARCHAR(64) NOT NULL
);

-- Phase W4: Cryptographic OTA Signatures & Model Artifact Governance
ALTER TABLE ota_firmwares ADD COLUMN IF NOT EXISTS sha256_checksum VARCHAR(64);
ALTER TABLE ota_firmwares ADD COLUMN IF NOT EXISTS signature_ecdsa VARCHAR(256);
ALTER TABLE ota_firmwares ADD COLUMN IF NOT EXISTS signed_by VARCHAR(50);
ALTER TABLE ota_firmwares ADD COLUMN IF NOT EXISTS is_signed BOOLEAN DEFAULT FALSE;

CREATE TABLE IF NOT EXISTS model_governance_registry (
    id               SERIAL PRIMARY KEY,
    model_ver        VARCHAR(30) UNIQUE NOT NULL,
    sha256_hash      VARCHAR(64) NOT NULL,
    algorithm        VARCHAR(50) NOT NULL,
    dataset_version  VARCHAR(50) NOT NULL,
    accuracy         REAL NOT NULL,
    f1_score         REAL NOT NULL,
    status           VARCHAR(20) NOT NULL DEFAULT 'ACTIVE',
    approved_by      VARCHAR(50) NOT NULL,
    approved_at      TIMESTAMPTZ DEFAULT NOW(),
    signature        VARCHAR(256) NOT NULL
);

INSERT INTO model_governance_registry (model_ver, sha256_hash, algorithm, dataset_version, accuracy, f1_score, status, approved_by, signature)
VALUES
    ('v2.1', 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855', 'RandomForestClassifier (Ensemble 100-trees)', 'DATASET-2026-Q1', 0.942, 0.938, 'ACTIVE', 'admin', 'SIG_ECDSA_SHA256_ROOT_CERT_2026')
ON CONFLICT (model_ver) DO NOTHING;

-- Phase W5: Exhaust Stacks, Emission Permits & Annual Mass Reports
CREATE TABLE IF NOT EXISTS exhaust_stacks (
    stack_id            VARCHAR(30) PRIMARY KEY,
    name                VARCHAR(100) NOT NULL,
    process_type        VARCHAR(100) NOT NULL,
    flow_rate_m3_h      NUMERIC(12, 2) NOT NULL,
    diameter_m          NUMERIC(6, 2) NOT NULL,
    temp_c              NUMERIC(6, 2) DEFAULT 35.0,
    is_verified_cems    BOOLEAN DEFAULT FALSE,
    cems_calibrated_at  TIMESTAMPTZ,
    active              BOOLEAN DEFAULT TRUE
);

CREATE TABLE IF NOT EXISTS emission_permits (
    permit_no                   VARCHAR(50) PRIMARY KEY,
    pollutant                   VARCHAR(50) NOT NULL,
    max_annual_kg               NUMERIC(12, 2) NOT NULL,
    concentration_limit_mg_m3   NUMERIC(8, 2) NOT NULL,
    valid_until                 DATE NOT NULL,
    authority                   VARCHAR(100) DEFAULT 'Industrial Estate Authority / Dept of Industrial Works'
);

CREATE TABLE IF NOT EXISTS stack_measurements (
    id                      SERIAL PRIMARY KEY,
    stack_id                VARCHAR(30) REFERENCES exhaust_stacks(stack_id),
    sampled_at              TIMESTAMPTZ NOT NULL,
    pollutant               VARCHAR(50) NOT NULL,
    concentration_mg_m3     NUMERIC(10, 4) NOT NULL,
    verified_flow_m3_h      NUMERIC(12, 2) NOT NULL,
    operating_hours_annual  NUMERIC(10, 2) NOT NULL,
    lab_cert_id             VARCHAR(100),
    lab_certified_at        DATE,
    is_accredited_lab       BOOLEAN DEFAULT FALSE,
    created_at              TIMESTAMPTZ DEFAULT NOW()
);

INSERT INTO exhaust_stacks (stack_id, name, process_type, flow_rate_m3_h, diameter_m, temp_c, is_verified_cems, cems_calibrated_at, active)
VALUES
    ('STACK-01', 'Exhaust Stack 01 (Painting Booth A)', 'Automotive Primer Spraying', 12500.0, 0.85, 38.0, TRUE, NOW() - INTERVAL '30 days', TRUE),
    ('STACK-02', 'Exhaust Stack 02 (Drying Oven Line B)', 'Thermal Cure Oven', 8200.0, 0.65, 85.0, FALSE, NULL, TRUE)
ON CONFLICT (stack_id) DO NOTHING;

INSERT INTO emission_permits (permit_no, pollutant, max_annual_kg, concentration_limit_mg_m3, valid_until, authority)
VALUES
    ('PERMIT-IEAT-2026-VOC', 'Total VOCs (as Carbon)', 5000.0, 150.0, '2026-12-31', 'Industrial Estate Authority of Thailand (IEAT)'),
    ('PERMIT-DIW-2026-BENZENE', 'Benzene', 250.0, 5.0, '2026-12-31', 'Department of Industrial Works (DIW)')
ON CONFLICT (permit_no) DO NOTHING;

-- LINE Bot Device Pairing (Subscribers per Box ID)
CREATE TABLE IF NOT EXISTS line_subscribers (
    id SERIAL PRIMARY KEY,
    line_user_id VARCHAR(100) NOT NULL,
    box_id VARCHAR(50) NOT NULL,
    display_name VARCHAR(100) DEFAULT 'LINE User',
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE (line_user_id, box_id)
);
CREATE INDEX IF NOT EXISTS idx_line_sub_box ON line_subscribers (box_id, is_active);

-- Phase 2 Persistence: Maintenance & Sensor Calibration Health State Table
CREATE TABLE IF NOT EXISTS maintenance_state (
    key VARCHAR(50) PRIMARY KEY,
    state JSONB NOT NULL,
    updated_at TIMESTAMPTZ DEFAULT NOW()
);
            
