# Logbook: One-Click Web ML Training, 4-Model Benchmark (Cloud vs Edge ESP32 `.h`), and Minimalist `/data-collection` UI

- **Date:** 2026-12-16
- **Scope:** Backend ML training & Edge C99 export pipeline, FastAPI endpoints with RBAC, regression tests, and progressive-disclosure UI on `/data-collection`.

## 1. Summary of Changes

### Backend
- **Created `vocs-website/backend/ml_trainer.py`**:
  - Implemented top-level `VocPhysicsTransformer(BaseEstimator, TransformerMixin)` matching circuit constants in `ppmConverter.js` (`MQ_DIVIDER_GAIN=0.6`, `VC=5.0V`, `VREF=3.3V`, `ADC_MAX=4095`, `MQ_EFFECTIVE_RL_OHMS`, and MiCS-6814 `V_dd=3300mV` with channel pull-ups `100k/10k/100k Ω`).
  - Converts 7 gas channels (`mq2, mq3, mq135, mq8, mics_co, no2, nh3`) to `-ln(Rs / R_clean)` (clipped to `[-5, 5]`, with `R_clean` estimated from median `AMBIENT`/`CLEAN_AIR` rows or 10th percentile fallback) plus 5 environmental channels (`temp, rh, pm25, tvoc, eco2`).
  - Implemented `clean_sensor_dataframe(rows, trim_edge_frac=0.10)` filtering `quality_flag='OK'`, `is_valid=TRUE`, dropping nulls, `<= 0` ADC/mV, and rail-saturated readings (`mq* >= 4095`, `mics* >= 3300`), trimming 10% transition edges per `session_id` when `len >= 10`, and enforcing minimum viability (`>= 2` classes and `>= 6` clean rows).
  - Implemented `run_training_benchmark(rows, progress_cb)` evaluating 4 memory-safe (`n_jobs=1`) scikit-learn pipelines (`LogisticRegression`, `RandomForest`, `HistGradientBoosting`, `MLP`) using `GroupKFold` by `session_id` with safe fallback to `StratifiedKFold` or `small_dataset_fallback`.
  - Implemented pure-Python `generate_edge_header_c()` (zero TensorFlow dependency) exporting compact C99 `voc_edge_model.h` with `VOC_NUM_CLASSES`, `VOC_NUM_FEATURES`, `VOC_CLASS_NAMES`, `VOC_R_CLEAN`, `VOC_SCALER_MEAN`, `VOC_SCALER_SCALE`, `VOC_WEIGHTS`, `VOC_BIAS`, and inline `voc_edge_predict()`, plus exact Flash/RAM byte estimates.
  - Added FIFO-capped in-memory job store (`MAX_TRAINING_JOBS = 20`) to protect 512MB Render RAM.
- **Updated `vocs-website/backend/model_loader.py`**:
  - Added `get_model_meta_path()` and `get_model_meta()` (reading `model_meta.json` alongside `MODEL_PATH` without exposing absolute filesystem paths).
  - Ensured `load_model()` imports `ml_trainer` before `pickle.load` so `VocPhysicsTransformer` resolves reliably.
- **Updated `vocs-website/backend/main.py`**:
  - Added `POST /api/model/train` (RBAC: `admin`, `engineer`; 503 if DB pool unavailable; runs in `asyncio.to_thread` background task; returns HTTP `202`).
  - Added `GET /api/model/train/{job_id}` (RBAC: `admin`, `engineer`, `operator`; strict regex `job_id` validation).
  - Added `POST /api/model/train/{job_id}/activate` (RBAC: `admin`, `engineer`; atomic temp-file + `os.replace` persistence for `voc_model.pkl` and `model_meta.json`, reloads live model).
  - Added `GET /api/model/train/{job_id}/edge-header` (RBAC: `admin`, `engineer`; returns `text/x-chdr` attachment `voc_edge_model.h`).
  - Updated `GET /api/model/status` to include `"meta": get_model_meta()`.
- **Created `vocs-website/backend/tests/test_ml_training.py`**:
  - 9 unit & API tests covering RBAC boundaries (401/403/200), 503 DB guard, invalid/missing `job_id` (400/404), auto data cleaning, GroupKFold + small-dataset fallbacks, binary/multi-class C99 header generation, atomic activation in temp directory, and live `model_loader.predict()` round-trip.

### Frontend
- **Created `vocs-website/frontend/src/components/ModelTrainingCard.jsx`**:
  - Minimalist one-click training card with active Cloud model badge, role-aware primary CTA, 4-step live progress stepper (1.2s polling with unmount cleanup), cleaning summary pills, Winner + Edge ESP32 comparison cards, Activate on Cloud & Download ESP32 `.h` actions, inline error banner, and collapsed-by-default 4-model comparison table.
- **Updated `vocs-website/frontend/src/pages/DataCollection.jsx`**:
  - Reorganized into a calm top-to-bottom flow: Header → 2-card Acquisition → `<ModelTrainingCard />` → "Hardware & Research Tools (Advanced)" containing 3 collapsed-by-default accordions (3-Fan Relay Controller with live `IN1/IN2/IN3` pills, 8-Sensor Live Datasheet & R0 Calculator with quick Capture R0 button, and Paper & ML Research Workbook Tables).
- **Updated `vocs-website/frontend/src/locales/en.js` & `th.js`**:
  - Added 36 paired TH/EN i18n keys with full parity and clean language separation.

## 2. Issues Found & Root Cause Notes
- During initial E2E test execution (`test_04_full_e2e_train_poll_activate_predict_and_edge_header`), patching `get_pool()` with a minimal `_FakePool` lacking `fetchrow` caused `get_current_user_optional()` to catch an `AttributeError` and return `401`. Fixed by implementing `fetchrow` and `execute` on `_FakePool` in the test harness.

## 3. Verification & QA Gate
- **Backend Unit & API Tests**: `cd vocs-website/backend && ./venv/bin/python -m unittest discover -s tests` → **64/64 tests passed (OK)**.
- **Frontend Unit Tests**: `cd vocs-website/frontend && npm run test` → **27/27 tests passed** (including TH/EN locale parity).
- **Frontend Linter**: `cd vocs-website/frontend && npm run lint` → **0 errors** (0 warnings in `ModelTrainingCard.jsx`).
- **Frontend Production Build**: `cd vocs-website/frontend && npm run build` → **Succeeded (vite build)**.

## 4. Next Steps
- Hand off to `@architect` for diff audit, live browser visual inspection (1440×900), and final approval before any git commit/push.
