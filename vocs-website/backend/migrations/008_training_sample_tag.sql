-- 008_training_sample_tag.sql
-- Store the researcher's own run label (e.g. "pilot-run1") in its own column.
-- Before this, the label was only prefixed into `note` as "[tag] " and the
-- Data Collection page overwrote the input with "SMP-<id>" after each start,
-- so runs 2..N of a series lost the label.
ALTER TABLE training_sessions ADD COLUMN IF NOT EXISTS sample_tag VARCHAR(100);

-- Backfill from legacy "[tag] ..." notes, skipping the [AUTO-...] marker.
UPDATE training_sessions
SET sample_tag = substring(note FROM '^\s*\[([^\]]+)\]')
WHERE sample_tag IS NULL
  AND note ~ '^\s*\[[^\]]+\]'
  AND substring(note FROM '^\s*\[([^\]]+)\]') !~* '^AUTO-';
