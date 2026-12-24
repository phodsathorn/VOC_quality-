"""
ml_trainer.py
-------------
Self-contained, 512MB-RAM-safe ML training, auto data cleaning, 4-model benchmark,
and pure-Python ESP32 C99 edge header exporter for the VOC sensor array.
"""
from __future__ import annotations

from collections import OrderedDict
from datetime import datetime, timezone
import math
import time
import uuid
import warnings
from typing import Any, Callable, Iterable, Optional

import numpy as np
import pandas as pd
from sklearn.base import BaseEstimator, TransformerMixin, clone
from sklearn.ensemble import HistGradientBoostingClassifier, RandomForestClassifier
from sklearn.exceptions import ConvergenceWarning
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import accuracy_score, f1_score
from sklearn.model_selection import GroupKFold, StratifiedKFold
from sklearn.neural_network import MLPClassifier
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler

from model_loader import FEATURE_COLS

# ── Circuit constants matching frontend/src/utils/ppmConverter.js ──────────
MQ_DIVIDER_GAIN = 0.6  # 15k / (10k + 15k)
MQ_VC = 5.0
MQ_VREF = 3.3
MQ_ADC_MAX = 4095.0
MQ_CHANNELS = ("mq2", "mq3", "mq135", "mq8")
MQ_EFFECTIVE_RL_OHMS = {
    "mq3": 6060.61,
    "mq2": 952.29,
    "mq8": 943.03,
    "mq135": 943.03,
}

MICS_VDD_MV = 3300.0
MICS_CHANNELS = ("mics_co", "no2", "nh3")
MICS_PULLUP_OHMS = {
    "mics_co": 100000.0,
    "no2": 10000.0,
    "nh3": 100000.0,
}

GAS_CHANNELS = ("mq2", "mq3", "mq135", "mq8", "mics_co", "no2", "nh3")
ENV_CHANNELS = ("temp", "rh", "pm25", "tvoc", "eco2")
CLEAN_AIR_LABELS = {"AMBIENT", "CLEAN_AIR"}

MAX_TRAINING_JOBS = 20
_TRAINING_JOBS: "OrderedDict[str, dict[str, Any]]" = OrderedDict()

TRAINING_DATA_SQL = """
SELECT
    sr.session_id,
    ts.label,
    COALESCE(ts.quality_flag, 'OK') AS quality_flag,
    sr.is_valid,
    sr.recorded_at,
    sr.temp, sr.rh, sr.pm25, sr.tvoc, sr.eco2,
    sr.mq2, sr.mq3, sr.mq135, sr.mq8, sr.mics_co, sr.no2, sr.nh3
FROM sensor_readings sr
JOIN training_sessions ts ON sr.session_id = ts.id
WHERE COALESCE(ts.quality_flag, 'OK') = 'OK'
  AND sr.is_valid = TRUE  -- a blank means the reading was never checked, not that it passed
  AND sr.session_id IS NOT NULL
  AND ts.label IS NOT NULL
  AND TRIM(ts.label) <> ''
ORDER BY sr.session_id, sr.recorded_at ASC
"""


def _mq_adc_to_rs(adc_arr: np.ndarray, channel: str) -> np.ndarray:
    """Convert raw 12-bit ESP32 ADC counts to MQ sensor resistance Rs (Ohms)."""
    rl_eff = MQ_EFFECTIVE_RL_OHMS[channel]
    v_aout = np.clip((adc_arr / MQ_ADC_MAX) * MQ_VREF / MQ_DIVIDER_GAIN, 0.01, 4.99)
    return rl_eff * (MQ_VC - v_aout) / v_aout


def _mics_mv_to_rs(mv_arr: np.ndarray, channel: str) -> np.ndarray:
    """Convert ADS1115 millivolts to MiCS-6814 channel resistance Rs (Ohms)."""
    r_pullup = MICS_PULLUP_OHMS[channel]
    v_mv = np.maximum(mv_arr, 1.0)
    denom = np.maximum(MICS_VDD_MV - v_mv, 1.0)
    return r_pullup * v_mv / denom


class VocPhysicsTransformer(BaseEstimator, TransformerMixin):
    """
    Top-level scikit-learn transformer converting raw 12-channel sensor readings
    into physics-normalized features:
      [-ln(Rs/R_clean) for 7 gas channels (clipped [-5, 5])] + [temp, rh, pm25, tvoc, eco2]
    """

    def __init__(self) -> None:
        self.r_clean_: dict[str, float] = {}

    @staticmethod
    def _to_dataframe(X: Any) -> pd.DataFrame:
        if isinstance(X, pd.DataFrame):
            df = X.copy()
        else:
            df = pd.DataFrame(X, columns=FEATURE_COLS)
        for col in FEATURE_COLS:
            if col not in df.columns:
                df[col] = np.nan
        return df[FEATURE_COLS]

    @staticmethod
    def _channel_rs(series: pd.Series, channel: str) -> np.ndarray:
        vals = pd.to_numeric(series, errors="coerce").to_numpy(dtype=np.float64)
        rs = np.full(vals.shape, np.nan, dtype=np.float64)
        valid = np.isfinite(vals) & (vals > 0.0)
        if np.any(valid):
            if channel in MQ_EFFECTIVE_RL_OHMS:
                rs[valid] = _mq_adc_to_rs(vals[valid], channel)
            else:
                rs[valid] = _mics_mv_to_rs(vals[valid], channel)
        return rs

    def fit(self, X: Any, y: Any = None) -> "VocPhysicsTransformer":
        df = self._to_dataframe(X)
        clean_mask = None
        if y is not None:
            y_arr = np.asarray([str(v).strip().upper() for v in y])
            mask = np.isin(y_arr, list(CLEAN_AIR_LABELS))
            if np.any(mask):
                clean_mask = mask

        r_clean: dict[str, float] = {}
        for ch in GAS_CHANNELS:
            rs = self._channel_rs(df[ch], ch)
            ref_val = np.nan
            if clean_mask is not None:
                clean_rs = rs[clean_mask]
                clean_rs = clean_rs[np.isfinite(clean_rs) & (clean_rs > 0.0)]
                if clean_rs.size > 0:
                    ref_val = float(np.median(clean_rs))
            if not np.isfinite(ref_val):
                finite_rs = rs[np.isfinite(rs) & (rs > 0.0)]
                if finite_rs.size > 0:
                    ref_val = float(np.percentile(finite_rs, 10))
                else:
                    ref_val = 1000.0
            r_clean[ch] = max(ref_val, 1.0)

        self.r_clean_ = r_clean
        return self

    def transform(self, X: Any) -> np.ndarray:
        df = self._to_dataframe(X)
        n = len(df)
        out = np.zeros((n, len(FEATURE_COLS)), dtype=np.float64)

        for idx, ch in enumerate(GAS_CHANNELS):
            r_clean = max(float(self.r_clean_.get(ch, 1000.0)), 1.0)
            rs = self._channel_rs(df[ch], ch)
            # Missing or non-positive channel readings fall back to neutral response (0.0)
            valid = np.isfinite(rs) & (rs > 0.0)
            feat = np.zeros(n, dtype=np.float64)
            if np.any(valid):
                feat[valid] = np.clip(-np.log(np.maximum(rs[valid], 1.0) / r_clean), -5.0, 5.0)
            out[:, idx] = feat

        for offset, col in enumerate(ENV_CHANNELS):
            vals = pd.to_numeric(df[col], errors="coerce").to_numpy(dtype=np.float64)
            vals = np.where(np.isfinite(vals), vals, 0.0)
            out[:, len(GAS_CHANNELS) + offset] = vals

        return out


def clean_sensor_dataframe(
    rows: Iterable[dict[str, Any]],
    trim_edge_frac: float = 0.10,
) -> tuple[pd.DataFrame, dict[str, Any]]:
    """
    Clean raw PostgreSQL sensor_readings + training_sessions rows:
    - Keeps quality_flag='OK' and is_valid=TRUE
    - Drops null feature rows, <= 0 MQ ADC / MiCS mV, and rail-saturated values
    - Trims first & last `trim_edge_frac` transition rows per session when len >= 10
    - Enforces minimum viability (>= 2 classes and >= 6 clean rows)
    """
    row_list = [dict(r) for r in rows]
    raw_rows = len(row_list)

    if raw_rows == 0:
        raise ValueError("No training data available in database (0 rows found).")

    df = pd.DataFrame(row_list)

    # Ensure required metadata columns exist
    for col in ("session_id", "label"):
        if col not in df.columns:
            df[col] = None
    if "quality_flag" not in df.columns:
        df["quality_flag"] = "OK"
    if "is_valid" not in df.columns:
        df["is_valid"] = None
    for col in FEATURE_COLS:
        if col not in df.columns:
            df[col] = np.nan

    # 1. Quality / validity / label / session_id checks
    q_ok = df["quality_flag"].fillna("OK").astype(str).str.strip().str.upper() == "OK"
    v_ok = df["is_valid"].eq(True)
    s_ok = df["session_id"].notna()
    lbl_series = df["label"].fillna("").astype(str).str.strip()
    l_ok = lbl_series != ""

    valid_mask = q_ok & v_ok & s_ok & l_ok

    # 2. Numeric feature non-null & physical rail checks
    for col in FEATURE_COLS:
        num = pd.to_numeric(df[col], errors="coerce")
        df[col] = num
        valid_mask &= num.notna() & np.isfinite(num)

    for ch in MQ_CHANNELS:
        valid_mask &= (df[ch] > 0) & (df[ch] < 4095)

    for ch in MICS_CHANNELS:
        valid_mask &= (df[ch] > 0) & (df[ch] < 3300)

    filtered_df = df.loc[valid_mask].copy()
    dropped_invalid = raw_rows - len(filtered_df)

    if filtered_df.empty:
        raise ValueError(
            f"All {raw_rows} rows were filtered out during data cleaning "
            "(check quality_flag, is_valid, null values, or sensor rail limits)."
        )

    filtered_df["label"] = filtered_df["label"].astype(str).str.strip().str.upper()

    # Preserve chronological order per session when recorded_at is available
    if "recorded_at" in filtered_df.columns:
        filtered_df = filtered_df.sort_values(
            by=["session_id", "recorded_at"], kind="mergesort"
        ).reset_index(drop=True)

    # 3. Trim transition edges per session_id
    trimmed_groups = []
    dropped_transition_edges = 0
    for _sid, group in filtered_df.groupby("session_id", sort=False):
        n = len(group)
        if n >= 10 and trim_edge_frac > 0:
            trim_n = int(n * trim_edge_frac)
            # Keep at least 1 row per session
            if trim_n > 0 and (n - 2 * trim_n) >= 1:
                trimmed_groups.append(group.iloc[trim_n : n - trim_n])
                dropped_transition_edges += 2 * trim_n
            else:
                trimmed_groups.append(group)
        else:
            trimmed_groups.append(group)

    clean_df = pd.concat(trimmed_groups, ignore_index=True)

    class_counts = {
        str(k): int(v)
        for k, v in clean_df["label"].value_counts().sort_index().items()
    }
    sessions_used = int(clean_df["session_id"].nunique())
    clean_rows = int(len(clean_df))

    cleaning_summary = {
        "raw_rows": raw_rows,
        "dropped_invalid": int(dropped_invalid),
        "dropped_transition_edges": int(dropped_transition_edges),
        "clean_rows": clean_rows,
        "sessions_used": sessions_used,
        "classes": class_counts,
    }

    if len(class_counts) < 2:
        raise ValueError(
            f"Insufficient distinct gas classes after cleaning: found {len(class_counts)} "
            f"({list(class_counts.keys())}), need at least 2 classes."
        )
    if clean_rows < 6:
        raise ValueError(
            f"Insufficient clean rows after cleaning: found {clean_rows}, need at least 6 rows."
        )

    return clean_df, cleaning_summary


def _build_cv_splits(
    X: pd.DataFrame,
    y: np.ndarray,
    groups: np.ndarray,
) -> tuple[list[tuple[np.ndarray, np.ndarray]], str]:
    """Choose GroupKFold by session_id when feasible, else StratifiedKFold, else small fallback."""
    unique_sessions = np.unique(groups)
    if len(unique_sessions) >= 2:
        n_splits = min(5, len(unique_sessions))
        gkf = GroupKFold(n_splits=n_splits)
        candidate_splits = list(gkf.split(X, y, groups))
        if all(
            len(np.unique(y[train_idx])) >= 2 and len(test_idx) > 0
            for train_idx, test_idx in candidate_splits
        ):
            return candidate_splits, f"GroupKFold({n_splits})"

    _, counts = np.unique(y, return_counts=True)
    min_class_count = int(counts.min()) if counts.size > 0 else 0
    if min_class_count >= 2:
        n_splits = min(5, min_class_count)
        skf = StratifiedKFold(n_splits=n_splits, shuffle=True, random_state=42)
        return list(skf.split(X, y)), f"StratifiedKFold({n_splits})"

    all_idx = np.arange(len(y))
    return [(all_idx, all_idx)], "small_dataset_fallback"


def _c_float_array(values: Iterable[float]) -> str:
    return ", ".join(f"{float(v):.6f}f" for v in values)


def generate_edge_header_c(
    edge_pipeline: Pipeline,
    classes: list[str],
    meta: Optional[dict[str, Any]] = None,
) -> tuple[str, dict[str, int]]:
    """
    Pure-Python export of a compact C99 header (`voc_edge_model.h`) from the fitted
    LogisticRegression physics pipeline. Zero TensorFlow dependency.
    Returns (header_text, {"flash_bytes": ..., "ram_bytes": ...}).
    """
    meta = meta or {}
    physics: VocPhysicsTransformer = edge_pipeline.named_steps["physics"]
    scaler: StandardScaler = edge_pipeline.named_steps["scaler"]
    clf: LogisticRegression = edge_pipeline.named_steps["clf"]

    r_clean_vec = [float(physics.r_clean_[ch]) for ch in GAS_CHANNELS]
    mean_vec = [float(v) for v in scaler.mean_]
    scale_vec = [float(v) if float(v) != 0.0 else 1.0 for v in scaler.scale_]

    coef = np.asarray(clf.coef_, dtype=np.float64)
    intercept = np.asarray(clf.intercept_, dtype=np.float64)

    # Expand binary logistic regression (1 row) to uniform 2-class softmax form [-w, +w]
    if coef.shape[0] == 1 and len(classes) == 2:
        coef = np.vstack([-coef[0], coef[0]])
        intercept = np.array([-intercept[0], intercept[0]], dtype=np.float64)

    num_classes = len(classes)
    num_features = len(FEATURE_COLS)

    timestamp = meta.get("trained_at") or datetime.now(timezone.utc).isoformat()
    winner_name = meta.get("winner_name", "LogisticRegression")
    winner_f1 = meta.get("winner_macro_f1", 0.0)
    edge_f1 = meta.get("edge_macro_f1", 0.0)
    cv_strategy = meta.get("cv_strategy", "GroupKFold")

    class_names_c = ", ".join(f'"{str(c).replace(chr(34), "")}"' for c in classes)
    weight_rows_c = ",\n".join(
        f"    {{ {_c_float_array(coef[i])} }}" for i in range(num_classes)
    )

    header = f"""/*
 * voc_edge_model.h — Auto-generated Pure-C99 Edge AI Inference Model for ESP32
 * Generated at : {timestamp}
 * CV Strategy  : {cv_strategy}
 * Cloud Winner : {winner_name} (Macro-F1: {winner_f1:.2f}%)
 * Edge Model   : LogisticRegression C99 (Macro-F1: {edge_f1:.2f}%)
 *
 * Input raw[12] order:
 *   [0] temp (C), [1] rh (%RH), [2] pm25 (ug/m3), [3] tvoc (ppb), [4] eco2 (ppm),
 *   [5] mq2 (ADC), [6] mq3 (ADC), [7] mq135 (ADC), [8] mq8 (ADC),
 *   [9] mics_co (mV), [10] no2 (mV), [11] nh3 (mV)
 */
#ifndef VOC_EDGE_MODEL_H
#define VOC_EDGE_MODEL_H

#include <math.h>
#include <stddef.h>

#define VOC_NUM_CLASSES {num_classes}
#define VOC_NUM_FEATURES {num_features}

static const char* VOC_CLASS_NAMES[VOC_NUM_CLASSES] = {{ {class_names_c} }};

/* R_clean reference resistance (Ohms) for: mq2, mq3, mq135, mq8, mics_co, no2, nh3 */
static const float VOC_R_CLEAN[7] = {{ {_c_float_array(r_clean_vec)} }};

static const float VOC_SCALER_MEAN[VOC_NUM_FEATURES] = {{ {_c_float_array(mean_vec)} }};
static const float VOC_SCALER_SCALE[VOC_NUM_FEATURES] = {{ {_c_float_array(scale_vec)} }};

static const float VOC_WEIGHTS[VOC_NUM_CLASSES][VOC_NUM_FEATURES] = {{
{weight_rows_c}
}};

static const float VOC_BIAS[VOC_NUM_CLASSES] = {{ {_c_float_array(intercept)} }};

static inline float _voc_clampf(float v, float lo, float hi) {{
    return v < lo ? lo : (v > hi ? hi : v);
}}

static inline float _voc_mq_rs(float adc, float rl_eff) {{
    float v_aout = _voc_clampf((adc / 4095.0f) * 3.3f / 0.6f, 0.01f, 4.99f);
    return rl_eff * (5.0f - v_aout) / v_aout;
}}

static inline float _voc_mics_rs(float mv, float r_pullup) {{
    float v_mv = mv < 1.0f ? 1.0f : mv;
    float denom = 3300.0f - v_mv;
    if (denom < 1.0f) denom = 1.0f;
    return r_pullup * v_mv / denom;
}}

static inline int voc_edge_predict(const float raw[12], float *out_confidence) {{
    static const float mq_rl[4] = {{ 952.29f, 6060.61f, 943.03f, 943.03f }};
    static const float mics_rp[3] = {{ 100000.0f, 10000.0f, 100000.0f }};

    float x[VOC_NUM_FEATURES];
    for (int i = 0; i < 4; ++i) {{
        float adc = raw[5 + i];
        if (adc > 0.0f) {{
            float rs = _voc_mq_rs(adc, mq_rl[i]);
            x[i] = _voc_clampf(-logf((rs < 1.0f ? 1.0f : rs) / VOC_R_CLEAN[i]), -5.0f, 5.0f);
        }} else {{
            x[i] = 0.0f;
        }}
    }}
    for (int i = 0; i < 3; ++i) {{
        float mv = raw[9 + i];
        if (mv > 0.0f) {{
            float rs = _voc_mics_rs(mv, mics_rp[i]);
            x[4 + i] = _voc_clampf(-logf((rs < 1.0f ? 1.0f : rs) / VOC_R_CLEAN[4 + i]), -5.0f, 5.0f);
        }} else {{
            x[4 + i] = 0.0f;
        }}
    }}
    /* Environment channels: temp, rh, pm25, tvoc, eco2 */
    for (int i = 0; i < 5; ++i) {{
        x[7 + i] = raw[i];
    }}

    /* StandardScaler normalization */
    for (int j = 0; j < VOC_NUM_FEATURES; ++j) {{
        x[j] = (x[j] - VOC_SCALER_MEAN[j]) / VOC_SCALER_SCALE[j];
    }}

    /* Linear logits & numerically stable softmax */
    float logits[VOC_NUM_CLASSES];
    float max_logit = -1e30f;
    int best_idx = 0;
    for (int c = 0; c < VOC_NUM_CLASSES; ++c) {{
        float s = VOC_BIAS[c];
        for (int j = 0; j < VOC_NUM_FEATURES; ++j) {{
            s += VOC_WEIGHTS[c][j] * x[j];
        }}
        logits[c] = s;
        if (s > max_logit) {{
            max_logit = s;
            best_idx = c;
        }}
    }}

    float sum_exp = 0.0f;
    for (int c = 0; c < VOC_NUM_CLASSES; ++c) {{
        sum_exp += expf(logits[c] - max_logit);
    }}
    if (out_confidence != NULL) {{
        *out_confidence = (sum_exp > 0.0f) ? (100.0f / sum_exp) : 0.0f;
    }}
    return best_idx;
}}

#endif /* VOC_EDGE_MODEL_H */
"""

    # Exact static Flash footprint (const float arrays + class name strings + pointer table)
    float_count = (
        7  # VOC_R_CLEAN
        + num_features  # VOC_SCALER_MEAN
        + num_features  # VOC_SCALER_SCALE
        + (num_classes * num_features)  # VOC_WEIGHTS
        + num_classes  # VOC_BIAS
        + 4  # mq_rl
        + 3  # mics_rp
    )
    string_bytes = sum(len(str(c).encode("utf-8")) + 1 for c in classes) + (num_classes * 4)
    flash_bytes = int(float_count * 4 + string_bytes)
    # Stack RAM used during voc_edge_predict(): x[12] + logits[C] + scalars
    ram_bytes = int((num_features + num_classes + 8) * 4)

    return header, {"flash_bytes": flash_bytes, "ram_bytes": ram_bytes}


def _build_model_specs() -> list[tuple[str, str, str, Pipeline]]:
    return [
        (
            "logistic_regression",
            "LogisticRegression",
            "Cloud + Edge",
            Pipeline([
                ("physics", VocPhysicsTransformer()),
                ("scaler", StandardScaler()),
                ("clf", LogisticRegression(max_iter=500, random_state=42)),
            ]),
        ),
        (
            "random_forest",
            "RandomForest",
            "Cloud",
            Pipeline([
                ("physics", VocPhysicsTransformer()),
                ("scaler", StandardScaler()),
                ("clf", RandomForestClassifier(n_estimators=60, max_depth=12, n_jobs=1, random_state=42)),
            ]),
        ),
        (
            "hist_gradient_boosting",
            "HistGradientBoosting",
            "Cloud",
            Pipeline([
                ("physics", VocPhysicsTransformer()),
                ("scaler", StandardScaler()),
                ("clf", HistGradientBoostingClassifier(max_iter=80, max_depth=8, random_state=42)),
            ]),
        ),
        (
            "mlp",
            "MLP",
            "Cloud",
            Pipeline([
                ("physics", VocPhysicsTransformer()),
                ("scaler", StandardScaler()),
                ("clf", MLPClassifier(hidden_layer_sizes=(32, 16), max_iter=250, early_stopping=False, random_state=42)),
            ]),
        ),
    ]


def run_training_benchmark(
    rows: Iterable[dict[str, Any]],
    progress_cb: Optional[Callable[[str, int], None]] = None,
) -> dict[str, Any]:
    """
    Synchronous training & 4-model benchmark pipeline.
    Always invoke via `asyncio.to_thread(...)` from FastAPI endpoints.
    """
    def _report(stage: str, progress: int) -> None:
        if progress_cb is not None:
            progress_cb(stage, progress)

    _report("cleaning", 20)
    clean_df, cleaning_summary = clean_sensor_dataframe(rows, trim_edge_frac=0.10)

    _report("features", 40)
    X = clean_df[FEATURE_COLS].copy()
    y = clean_df["label"].to_numpy()
    groups = clean_df["session_id"].to_numpy()
    splits, cv_strategy = _build_cv_splits(X, y, groups)

    model_specs = _build_model_specs()
    results: list[dict[str, Any]] = []
    pipelines_by_key: dict[str, Pipeline] = {}

    progress_milestones = [55, 68, 80, 90]
    with warnings.catch_warnings():
        warnings.simplefilter("ignore", ConvergenceWarning)
        warnings.simplefilter("ignore", UserWarning)

        for idx, (key, name, target, base_pipe) in enumerate(model_specs):
            _report("benchmarking", progress_milestones[idx])
            t0 = time.perf_counter()
            y_true_all: list[Any] = []
            y_pred_all: list[Any] = []

            for train_idx, test_idx in splits:
                fold_pipe = clone(base_pipe)
                fold_pipe.fit(X.iloc[train_idx], y[train_idx])
                preds = fold_pipe.predict(X.iloc[test_idx])
                y_true_all.extend(y[test_idx])
                y_pred_all.extend(preds)

            elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 1)
            acc = round(float(accuracy_score(y_true_all, y_pred_all)) * 100.0, 2)
            macro_f1 = round(float(f1_score(y_true_all, y_pred_all, average="macro", zero_division=0)) * 100.0, 2)

            results.append({
                "key": key,
                "name": name,
                "accuracy": acc,
                "macro_f1": macro_f1,
                "train_time_ms": elapsed_ms,
                "target": target,
                "is_winner": False,
            })
            pipelines_by_key[key] = base_pipe

        # Winner selection: highest macro_f1, tie-break by accuracy, then fastest train_time_ms
        best_idx = max(
            range(len(results)),
            key=lambda i: (results[i]["macro_f1"], results[i]["accuracy"], -results[i]["train_time_ms"]),
        )
        results[best_idx]["is_winner"] = True
        winner = dict(results[best_idx])

        # Fit winning pipeline AND LogisticRegression edge pipeline on full clean dataset
        winner_pipeline = clone(pipelines_by_key[winner["key"]])
        winner_pipeline.fit(X, y)

        if winner["key"] == "logistic_regression":
            edge_pipeline = winner_pipeline
        else:
            edge_pipeline = clone(pipelines_by_key["logistic_regression"])
            edge_pipeline.fit(X, y)

    lr_result = next(r for r in results if r["key"] == "logistic_regression")
    edge_classes = [str(c) for c in edge_pipeline.named_steps["clf"].classes_]
    trained_at = datetime.now(timezone.utc).isoformat()

    c_header, edge_footprint = generate_edge_header_c(
        edge_pipeline,
        edge_classes,
        meta={
            "trained_at": trained_at,
            "winner_name": winner["name"],
            "winner_macro_f1": winner["macro_f1"],
            "edge_macro_f1": lr_result["macro_f1"],
            "cv_strategy": cv_strategy,
        },
    )

    edge_summary = {
        "model_name": "LogisticRegression (Edge C99)",
        "accuracy": lr_result["accuracy"],
        "macro_f1": lr_result["macro_f1"],
        "flash_bytes": edge_footprint["flash_bytes"],
        "ram_bytes": edge_footprint["ram_bytes"],
    }

    _report("completed", 100)
    return {
        "cleaning_summary": cleaning_summary,
        "cv_strategy": cv_strategy,
        "models": results,
        "winner": winner,
        "edge_summary": edge_summary,
        "winner_pipeline": winner_pipeline,
        "edge_pipeline": edge_pipeline,
        "c_header": c_header,
        "classes": [str(c) for c in winner_pipeline.named_steps["clf"].classes_],
        "trained_at": trained_at,
    }


def create_training_job() -> dict[str, Any]:
    """Register a new queued training job with FIFO eviction at MAX_TRAINING_JOBS."""
    while len(_TRAINING_JOBS) >= MAX_TRAINING_JOBS:
        _TRAINING_JOBS.popitem(last=False)

    job_id = uuid.uuid4().hex[:12]
    job = {
        "job_id": job_id,
        "status": "queued",
        "stage": "queued",
        "progress": 5,
        "cleaning_summary": None,
        "cv_strategy": None,
        "models": [],
        "winner": None,
        "edge_summary": None,
        "activated": False,
        "error": None,
        "created_at": datetime.now(timezone.utc).isoformat(),
        "completed_at": None,
        # Internal artifacts (omitted from public status JSON)
        "_winner_pipeline": None,
        "_c_header": None,
        "_classes": [],
    }
    _TRAINING_JOBS[job_id] = job
    return job


def get_training_job(job_id: str) -> Optional[dict[str, Any]]:
    return _TRAINING_JOBS.get(job_id)


def serialize_training_job(job: dict[str, Any]) -> dict[str, Any]:
    """Return JSON-safe public status payload without internal pipeline objects."""
    return {
        "job_id": job["job_id"],
        "status": job["status"],
        "stage": job["stage"],
        "progress": job["progress"],
        "cleaning_summary": job["cleaning_summary"],
        "cv_strategy": job["cv_strategy"],
        "models": job["models"],
        "winner": job["winner"],
        "edge_summary": job["edge_summary"],
        "activated": job["activated"],
        "error": job["error"],
        "created_at": job["created_at"],
        "completed_at": job["completed_at"],
    }
