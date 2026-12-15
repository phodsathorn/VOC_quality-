-- Migration 006: Hardware revision tagging (PROTO vs Rev A / ESP32-S3),
-- Model Registry (CORE_SPEC 12.2), flexible JSONB sensor payloads,
-- Ratiometric ADS1115 V_DD (A3), and Multi-Output Regression targets.

CREATE TABLE IF NOT EXISTS model_registry (
    id                  SERIAL PRIMARY KEY,
    model_ver           VARCHAR(50) UNIQUE NOT NULL,
    hw_rev              VARCHAR(30) NOT NULL DEFAULT 'PROTO',
    profile             VARCHAR(30) NOT NULL DEFAULT 'DUAL_CHAMBER',
    model_family        VARCHAR(40) NOT NULL DEFAULT 'TINYML_MLP_INT8',
    artifact_sha256     VARCHAR(64),
    feature_order       JSONB NOT NULL DEFAULT '[]'::jsonb,
    target_names        JSONB NOT NULL DEFAULT '[]'::jsonb,
    scaler              JSONB NOT NULL DEFAULT '{}'::jsonb,
    clean_baselines     JSONB NOT NULL DEFAULT '{}'::jsonb,
    metrics             JSONB,
    status              VARCHAR(20) NOT NULL DEFAULT 'DRAFT',
    approved_by         VARCHAR(50),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE devices ADD COLUMN IF NOT EXISTS hw_rev VARCHAR(30) NOT NULL DEFAULT 'PROTO';

ALTER TABLE sensor_readings ADD COLUMN IF NOT EXISTS hw_rev VARCHAR(30) NOT NULL DEFAULT 'PROTO';
ALTER TABLE sensor_readings ADD COLUMN IF NOT EXISTS pm10 NUMERIC(8, 2);
ALTER TABLE sensor_readings ADD COLUMN IF NOT EXISTS mics_vdd INTEGER;
ALTER TABLE sensor_readings ADD COLUMN IF NOT EXISTS raw_payload JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE sensor_readings ADD COLUMN IF NOT EXISTS cal_payload JSONB NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE training_sessions ADD COLUMN IF NOT EXISTS hw_rev VARCHAR(30) NOT NULL DEFAULT 'PROTO';
ALTER TABLE training_sessions ADD COLUMN IF NOT EXISTS target_concentrations JSONB NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE ai_predictions ADD COLUMN IF NOT EXISTS source VARCHAR(20) NOT NULL DEFAULT 'SERVER';
ALTER TABLE ai_predictions ADD COLUMN IF NOT EXISTS concentrations JSONB NOT NULL DEFAULT '{}'::jsonb;
