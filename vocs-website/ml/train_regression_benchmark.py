"""
VOC / E-Nose — Physics-Informed Multi-Output Regression & TinyML Benchmark Suite
================================================================================
สคริปต์วิจัยหลักสำหรับ:
1. คำนวณความต้านทานจริงของเซนเซอร์ด้วยสมการฟิสิกส์วงจร:
   - MQ-2, MQ-3, MQ-8, MQ-135: ชดเชยตัวแบ่งแรงดัน 10kΩ/15kΩ (V_AOUT = V_ADC / 0.6, RL_eff = 7,142.86 Ω)
   - MiCS-6814 (CO, NO2, NH3): ชดเชยตัวต้านทาน Pull-up (100kΩ / 10kΩ / 100kΩ), แรงดันอ้างอิง V_DD (A3),
     และอิมพีแดนซ์ขาเข้า R_in = 6.0 MΩ ของ ADS1115 (ที่ GAIN_ONE ±4.096V)
2. สกัดฟีเจอร์เชิงฟิสิกส์ -ln(Rs / R_clean) ตามแบบจำลอง Power-Law ของเซนเซอร์กึ่งตัวนำโลหะออกไซด์
   โดยตัดปัญหา Overfitting กับอุณหภูมิ/ความชื้นห้อง (ไม่นำ temp/rh ดิบเป็นทางลัดจำแนกคลาส)
3. คำนวณความเข้มข้นคาดหวังเชิงทฤษฎี (Expected Ground-Truth Concentration, ppm / µg/m³)
   จากปริมาตรสารละลายไมโครปิเปตต์และปริมาตรกล่อง Chamber ตามกฎก๊าซอุดมคติ (Ideal Gas Law)
4. เปรียบเทียบโมเดล Multi-Output Regression 4 สถาปัตยกรรม ด้วย Leave-One-Session-Out / GroupKFold CV:
   - M1: Multi-Output Random Forest Regressor
   - M2: PCA + Multi-Output SVR (RBF Kernel — อ้างอิง Xu et al., IEEE Sensors J. 2022)
   - M3: Float32 Multi-Output MLP (ReLU Non-Negative Concentration Output)
   - M4: Full Int8 Quantized TinyML MLP + Parity Check + Export C++17 Header สำหรับ ESP32 / ESP32-S3
"""

import argparse
import json
import math
import os
import sys
import urllib.request
from typing import Dict, List, Optional, Tuple

import numpy as np
import pandas as pd
from export_csv import read_export_csv, usable_rows
from sklearn.decomposition import PCA
from sklearn.ensemble import RandomForestRegressor
from sklearn.metrics import f1_score, mean_absolute_error, mean_squared_error, r2_score
from sklearn.model_selection import GroupKFold, KFold
from sklearn.multioutput import MultiOutputRegressor
from sklearn.neural_network import MLPRegressor
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler
from sklearn.svm import SVR


# ======================================================================
# 1. CIRCUIT PHYSICS & THERMODYNAMIC CONSTANTS
# ======================================================================
VC_VOLTS = 5.0
VREF_VOLTS = 3.3
ADC_MAX = 4095.0
MQ_DIVIDER_TOTAL_OHMS = 25000.0
MQ_DIVIDER_GAIN = 15000.0 / MQ_DIVIDER_TOTAL_OHMS  # 0.6
RL_EFF_OHMS = (10000.0 * MQ_DIVIDER_TOTAL_OHMS) / (10000.0 + MQ_DIVIDER_TOTAL_OHMS)  # fallback 7142.857 Ω
MQ_BOARD_RL_OHMS = {
    "mq3": 8000.0,   # วัดจริง AOUT↔GND = 8.00 kΩ -> RL_eff = 6060.61 Ω
    "mq2": 990.0,    # วัดจริง AOUT↔GND = 0.99 kΩ -> RL_eff = 952.29 Ω
    "mq8": 980.0,    # วัดจริง AOUT↔GND = 0.98 kΩ -> RL_eff = 943.03 Ω
    "mq135": 980.0,  # วัดจริง AOUT↔GND = 0.98 kΩ -> RL_eff = 943.03 Ω
}

MICS_DEFAULT_RP_OHMS = {
    "mics_co": 100000.0,
    "no2": 10000.0,
    "nh3": 100000.0,
}
ADS1115_RIN_OHMS = 6000000.0  # 6.0 MΩ @ GAIN_ONE (±4.096V)
DEFAULT_VDD_MV = 3300.0
R_GAS_L_ATM_MOL_K = 0.082057

# น้ำมันสนต่อท้ายเสมอ เพื่อให้ลำดับ output 4 ตัวแรกตรงกับโมเดลและ header ที่สร้างไว้ก่อนหน้า
TARGET_NAMES = ["ALCOHOL_PPM", "THINNER_PPM", "AMMONIA_PPM", "POWDER_PM_UGM3", "TURPENTINE_PPM"]

CHEMICAL_SPECS = {
    "ALCOHOL": {"rho_g_ml": 0.885, "purity": 0.70, "mw": 46.07, "target_idx": 0},
    "ETHANOL": {"rho_g_ml": 0.885, "purity": 0.70, "mw": 46.07, "target_idx": 0},
    "THINNER": {"rho_g_ml": 0.867, "purity": 1.00, "mw": 92.14, "target_idx": 1},
    "AMMONIA": {"rho_g_ml": 0.960, "purity": 0.10, "mw": 17.03, "target_idx": 2},
    # ความถ่วงจำเพาะ 0.86, MW ~136 (C10H16) จาก NIOSH Pocket Guide npgd0648; purity 100% เป็นค่าสมมติ
    "TURPENTINE": {"rho_g_ml": 0.860, "purity": 1.00, "mw": 136.0, "target_idx": 4},
}


def mq_adc_to_rs(adc_series: np.ndarray, channel_key: str = "") -> np.ndarray:
    """แปลงค่า 12-bit ADC ของเซนเซอร์ MQ เป็นความต้านทานจริง Rs (Ω) หลังชดเชย Divider 10k/15k และ RL_board จริง"""
    rl_board = MQ_BOARD_RL_OHMS.get(channel_key.lower(), 10000.0)
    rl_eff = (rl_board * MQ_DIVIDER_TOTAL_OHMS) / (rl_board + MQ_DIVIDER_TOTAL_OHMS)
    adc_clamped = np.clip(np.asarray(adc_series, dtype=np.float64), 1.0, ADC_MAX)
    v_adc = (adc_clamped / ADC_MAX) * VREF_VOLTS
    v_aout = np.clip(v_adc / MQ_DIVIDER_GAIN, 0.02, VC_VOLTS - 0.01)
    return rl_eff * ((VC_VOLTS - v_aout) / v_aout)


def mics_mv_to_rs(
    mv_series: np.ndarray,
    rp_ohm: float,
    vdd_mv_series: Optional[np.ndarray] = None,
    rin_ohm: float = ADS1115_RIN_OHMS,
) -> np.ndarray:
    """แปลงค่า mV จาก ADS1115 เป็นความต้านทานจริง Rs (Ω) ของ MiCS-6814 พร้อมหักผล R_in"""
    mv_arr = np.asarray(mv_series, dtype=np.float64)
    if vdd_mv_series is None:
        vdd = np.full_like(mv_arr, DEFAULT_VDD_MV)
    else:
        vdd_raw = np.asarray(vdd_mv_series, dtype=np.float64)
        vdd = np.where((vdd_raw >= 2500.0) & (vdd_raw <= 3600.0), vdd_raw, DEFAULT_VDD_MV)
    vs = np.clip(mv_arr, 1.0, vdd - 5.0)
    g_eq = (vdd - vs) / (rp_ohm * vs)
    g_in = (1.0 / rin_ohm) if rin_ohm > 0 else 0.0
    g_sensor = np.maximum(g_eq - g_in, 1e-9)
    return 1.0 / g_sensor


def compute_ideal_gas_ppm(
    compound: str,
    liquid_ul: float,
    chamber_l: float,
    temp_c: float = 25.0,
    pressure_atm: float = 1.0,
) -> float:
    """คำนวณความเข้มข้นสมมูลเชิงทฤษฎี C_expected (ppm_v) ตามกฎของก๊าซอุดมคติ"""
    spec = CHEMICAL_SPECS.get(compound.upper())
    if not spec or liquid_ul <= 0 or chamber_l <= 0:
        return 0.0
    mass_mg = float(liquid_ul) * spec["rho_g_ml"] * spec["purity"]
    temp_k = float(temp_c) + 273.15
    ppm = (mass_mg * R_GAS_L_ATM_MOL_K * temp_k * 1000.0) / (spec["mw"] * float(chamber_l) * pressure_atm)
    return round(float(ppm), 3)


# ======================================================================
# 2. GROUND-TRUTH VECTOR & PHYSICS FEATURE EXTRACTION
# ======================================================================
def build_multi_output_targets(df: pd.DataFrame, default_chamber_l: float = 20.0) -> np.ndarray:
    """
    สร้างเมทริกซ์เป้าหมาย Y ขนาด (N, 5):
    [ALCOHOL_PPM, THINNER_PPM, AMMONIA_PPM, POWDER_PM_UGM3, TURPENTINE_PPM]
    """
    y = np.zeros((len(df), len(TARGET_NAMES)), dtype=np.float64)

    # หากชุดข้อมูลมีคอลัมน์เป้าหมายแยกไว้แล้ว ใช้โดยตรง (ไฟล์เก่ามี 4 คอลัมน์ ไม่มี TURPENTINE_PPM -> เป็น 0)
    if all(col.lower() in [c.lower() for c in df.columns] for col in TARGET_NAMES[:4]):
        col_map = {c.lower(): c for c in df.columns}
        for idx, t_name in enumerate(TARGET_NAMES):
            if t_name.lower() not in col_map:
                continue
            y[:, idx] = pd.to_numeric(df[col_map[t_name.lower()]], errors="coerce").fillna(0.0).to_numpy()
        return np.maximum(y, 0.0)

    for i, row in df.iterrows():
        pos = df.index.get_loc(i)
        raw_tc = row.get("target_concentrations")
        if isinstance(raw_tc, str) and raw_tc.strip().startswith("{"):
            try:
                tc = json.loads(raw_tc)
                y[pos, 0] = float(tc.get("ALCOHOL", tc.get("ALCOHOL_PPM", 0.0)) or 0.0)
                y[pos, 1] = float(tc.get("THINNER", tc.get("THINNER_PPM", 0.0)) or 0.0)
                y[pos, 2] = float(tc.get("AMMONIA", tc.get("AMMONIA_PPM", 0.0)) or 0.0)
                y[pos, 3] = float(tc.get("POWDER_PM", tc.get("POWDER_PM_UGM3", 0.0)) or 0.0)
                y[pos, 4] = float(tc.get("TURPENTINE", tc.get("TURPENTINE_PPM", 0.0)) or 0.0)
                continue
            except Exception:
                pass

        label = str(row.get("label", "AMBIENT") or "AMBIENT").strip().upper()
        stage = str(row.get("stage", "") or "").upper()
        if label in ("AMBIENT", "CLEAN", "CLEAN_AIR") or "1_BASELINE" in stage:
            continue

        temp_c = float(row.get("temp") if pd.notna(row.get("temp")) else 25.0)
        ch_l = float(row.get("chamber_volume_l") if pd.notna(row.get("chamber_volume_l")) and float(row.get("chamber_volume_l")) > 0 else default_chamber_l)
        target_ppm = float(row.get("target_ppm")) if pd.notna(row.get("target_ppm")) and str(row.get("target_ppm")) != "" else None
        liq_val = float(row.get("liquid_volume")) if pd.notna(row.get("liquid_volume")) and str(row.get("liquid_volume")) != "" else None
        vol_unit = str(row.get("volume_unit", "uL") or "uL").strip().lower()
        liq_ul = (liq_val * 1000.0 if vol_unit == "ml" else liq_val) if liq_val is not None else None

        if label in CHEMICAL_SPECS:
            t_idx = CHEMICAL_SPECS[label]["target_idx"]
            if target_ppm is not None and target_ppm > 0:
                y[pos, t_idx] = target_ppm
            elif liq_ul is not None and liq_ul > 0:
                y[pos, t_idx] = compute_ideal_gas_ppm(label, liq_ul, ch_l, temp_c=temp_c)
        elif "POWDER" in label or "DUST" in label:
            pm_val = float(row.get("pm25") if pd.notna(row.get("pm25")) else 0.0)
            y[pos, 3] = max(0.0, target_ppm if (target_ppm is not None and target_ppm > 0) else pm_val)
        if "MIX" in label:
            if "DUST" in label or "POWDER" in label:
                y[pos, 3] = max(0.0, float(row.get("pm25") or 0.0))
            if "THINNER" in label and y[pos, 1] == 0.0:
                y[pos, 1] = compute_ideal_gas_ppm("THINNER", 100.0, ch_l, temp_c=temp_c)
            if "ALCOHOL" in label and y[pos, 0] == 0.0:
                y[pos, 0] = compute_ideal_gas_ppm("ALCOHOL", 200.0, ch_l, temp_c=temp_c)

    return np.maximum(y, 0.0)


def extract_physics_features(
    df: pd.DataFrame,
    rp_overrides: Optional[Dict[str, float]] = None,
) -> Tuple[np.ndarray, List[str], Dict[str, float]]:
    """
    สกัดฟีเจอร์เชิงฟิสิกส์ -ln(Rs / R_clean) + PM2.5 + TVOC (ตัด temp/rh ดิบออกเพื่อกัน Overfitting)
    คืนค่า (X, feature_names, clean_baselines_ohms)
    """
    rp = dict(MICS_DEFAULT_RP_OHMS)
    if rp_overrides:
        rp.update(rp_overrides)

    ambient_mask = df["label"].astype(str).str.upper().isin(["AMBIENT", "CLEAN", "CLEAN_AIR"])
    if "stage" in df.columns:
        ambient_mask = ambient_mask | df["stage"].astype(str).str.upper().str.contains("1_BASELINE")

    vdd_arr = df["mics_vdd"].to_numpy() if "mics_vdd" in df.columns else None

    rs_dict: Dict[str, np.ndarray] = {}
    for mq_col in ("mq2", "mq3", "mq135", "mq8"):
        if mq_col in df.columns:
            rs_dict[mq_col] = mq_adc_to_rs(df[mq_col].to_numpy(), mq_col)
    for mics_col in ("mics_co", "no2", "nh3"):
        if mics_col in df.columns:
            rs_dict[mics_col] = mics_mv_to_rs(df[mics_col].to_numpy(), rp[mics_col], vdd_mv_series=vdd_arr)

    # รองรับเซนเซอร์ชุดใหม่ Rev A (เช่น bme690_r1..bme690_r6 จากโหมด Multi-Step Heater)
    for col in sorted(df.columns):
        if col.startswith("bme690_r"):
            rs_dict[col] = np.clip(pd.to_numeric(df[col], errors="coerce").fillna(10000.0).to_numpy(), 10.0, 1e9)

    clean_baselines: Dict[str, float] = {}
    feat_cols: List[np.ndarray] = []
    feat_names: List[str] = []

    for key, rs_vals in rs_dict.items():
        base_pool = rs_vals[ambient_mask] if np.any(ambient_mask) else np.percentile(rs_vals, 90, keepdims=True)
        r_clean = float(np.median(base_pool)) if len(base_pool) > 0 else float(np.median(rs_vals))
        r_clean = max(r_clean, 1.0)
        clean_baselines[key] = round(r_clean, 2)
        # -ln(Rs / R_clean): 0 ในอากาศสะอาด, >0 เมื่อความต้านทานลดลงจากก๊าซรีดิวซ์, <0 เมื่อความต้านทานเพิ่มจากก๊าซออกซิไดซ์
        log_resp = -np.log(np.clip(rs_vals / r_clean, 1e-4, 1e4))
        feat_cols.append(log_resp)
        feat_names.append(f"neg_ln_{key}_ratio")

    for aux_col, scale in (("pm25", 100.0), ("pm10", 100.0), ("tvoc", 1000.0)):
        if aux_col in df.columns:
            vals = np.maximum(pd.to_numeric(df[aux_col], errors="coerce").fillna(0.0).to_numpy(), 0.0)
            feat_cols.append(np.log1p(vals / scale))
            feat_names.append(f"log1p_{aux_col}")

    x_mat = np.column_stack(feat_cols).astype(np.float64)
    return x_mat, feat_names, clean_baselines


# ======================================================================
# 3. TINYML INT8 QUANTIZATION & C++17 HEADER GENERATOR FOR ESP32 / ESP32-S3
# ======================================================================
def quantize_symmetric_int8(arr: np.ndarray) -> Tuple[np.ndarray, float]:
    max_abs = float(np.max(np.abs(arr)))
    scale = (max_abs / 127.0) if max_abs > 1e-12 else 1e-6
    q = np.clip(np.round(arr / scale), -127, 127).astype(np.int8)
    return q, scale


def simulate_int8_mlp_forward(
    x_raw: np.ndarray,
    scaler_mean: np.ndarray,
    scaler_scale: np.ndarray,
    mlp: MLPRegressor,
) -> Tuple[np.ndarray, Dict[str, object]]:
    """
    จำลองการคำนวณโครงข่าย MLP แบบ Quantized Int8 บนไมโครคอนโทรลเลอร์ (TFLite Micro Parity)
    และคืนค่าพารามิเตอร์สำหรับสร้างไฟล์ C++ Header
    """
    x_norm = (x_raw - scaler_mean) / np.where(scaler_scale == 0, 1.0, scaler_scale)
    a = x_norm
    q_layers = []

    for layer_idx, (w, b) in enumerate(zip(mlp.coefs_, mlp.intercepts_)):
        in_max = float(np.max(np.abs(a)))
        in_scale = (in_max / 127.0) if in_max > 1e-9 else (1.0 / 127.0)
        a_q = np.clip(np.round(a / in_scale), -127, 127).astype(np.int32)

        w_q, w_scale = quantize_symmetric_int8(w)
        eff_scale = in_scale * w_scale
        b_q = np.round(b / eff_scale).astype(np.int32)

        acc = (a_q @ w_q.astype(np.int32)) + b_q
        z = acc.astype(np.float64) * eff_scale
        # ชั้นซ่อนใช้ ReLU และชั้นเอาต์พุตบังคับค่าความเข้มข้น >= 0 ด้วย ReLU
        a = np.maximum(z, 0.0)

        q_layers.append({
            "layer": layer_idx,
            "in_dim": int(w.shape[0]),
            "out_dim": int(w.shape[1]),
            "in_scale": in_scale,
            "w_scale": w_scale,
            "w_int8": w_q,
            "b_int32": b_q,
        })

    artifact = {
        "scaler_mean": scaler_mean,
        "scaler_scale": np.where(scaler_scale == 0, 1.0, scaler_scale),
        "layers": q_layers,
    }
    return a, artifact


def export_cpp_tinyml_header(
    out_path: str,
    feature_names: List[str],
    clean_baselines: Dict[str, float],
    q_artifact: Dict[str, object],
    model_id: str = "voc-tinyml-int8",
    aux_scales: Optional[Dict[str, float]] = None,
) -> None:
    """สร้างไฟล์ C++17 Header แบบ Zero-Dependency สำหรับฝังลง ESP32-WROOM-32 / ESP32-S3 ทันที"""
    mean = q_artifact["scaler_mean"]
    scale = q_artifact["scaler_scale"]
    layers = q_artifact["layers"]

    def _fmt_floats(vals) -> str:
        return ", ".join(f"{float(v):.6f}f" for v in vals)

    def _fmt_ints(vals) -> str:
        return ", ".join(str(int(v)) for v in vals.flatten())

    lines = [
        "#pragma once",
        "// Auto-generated by train_regression_benchmark.py — Quantized Int8 Multi-Output TinyML MLP",
        "#include <cmath>",
        "#include <cstdint>",
        "",
        "namespace voc_tinyml {",
        f"constexpr int INPUT_DIM = {len(feature_names)};",
        f"constexpr int OUTPUT_DIM = {len(TARGET_NAMES)};",
        f"// Feature Order: {', '.join(feature_names)}",
        f"// Output Order : {', '.join(TARGET_NAMES)}",
        f"constexpr float SCALER_MEAN[INPUT_DIM] = {{{_fmt_floats(mean)}}};",
        f"constexpr float SCALER_STD[INPUT_DIM]  = {{{_fmt_floats(scale)}}};",
        f'constexpr const char* MODEL_ID = "{model_id}";',
        "",
        "// R_clean (Ohm) per resistive channel, median of clean-air rows in the training set.",
        "// Feature i for a resistive channel = -ln(Rs / R_clean), same order as Feature Order.",
    ]
    rs_keys = [n[len("neg_ln_"):-len("_ratio")] for n in feature_names if n.startswith("neg_ln_")]
    lines.append(f"constexpr int RS_FEATURES = {len(rs_keys)};")
    lines.append(f"// Rs feature keys: {', '.join(rs_keys)}")
    lines.append(
        "constexpr float R_CLEAN_OHMS[RS_FEATURES] = {"
        + ", ".join(f"{float(clean_baselines[k]):.2f}f" for k in rs_keys)
        + "};"
    )
    scales = aux_scales or {"pm25": 100.0, "pm10": 100.0, "tvoc": 1000.0}
    for n in feature_names:
        if n.startswith("log1p_"):
            key = n[len("log1p_"):]
            lines.append(f"constexpr float AUX_SCALE_{key.upper()} = {float(scales[key]):.1f}f;  // feature = log1p(max({key},0) / scale)")
    lines.append("")

    for idx, lyr in enumerate(layers):
        lines.append(f"constexpr int L{idx}_IN = {lyr['in_dim']};")
        lines.append(f"constexpr int L{idx}_OUT = {lyr['out_dim']};")
        lines.append(f"constexpr float L{idx}_IN_SCALE = {lyr['in_scale']:.8f}f;")
        lines.append(f"constexpr float L{idx}_EFF_SCALE = {(lyr['in_scale'] * lyr['w_scale']):.8f}f;")
        lines.append(f"constexpr int8_t L{idx}_WEIGHTS[{lyr['in_dim'] * lyr['out_dim']}] = {{{_fmt_ints(lyr['w_int8'])}}};")
        lines.append(f"constexpr int32_t L{idx}_BIASES[{lyr['out_dim']}] = {{{_fmt_ints(lyr['b_int32'])}}};")
        lines.append("")

    lines.extend([
        "inline int8_t clampInt8(float x) {",
        "  int32_t v = static_cast<int32_t>(std::lround(x));",
        "  if (v < -127) return -127;",
        "  if (v > 127) return 127;",
        "  return static_cast<int8_t>(v);",
        "}",
        "",
        "inline void denseReluInt8(const float* inF, int inDim, int outDim, float inScale, float effScale,",
        "                          const int8_t* weights, const int32_t* biases, float* outF) {",
        "  int8_t inQ[64];",
        "  for (int i = 0; i < inDim; ++i) inQ[i] = clampInt8(inF[i] / inScale);",
        "  for (int j = 0; j < outDim; ++j) {",
        "    int32_t acc = biases[j];",
        "    for (int i = 0; i < inDim; ++i) {",
        "      acc += static_cast<int32_t>(inQ[i]) * static_cast<int32_t>(weights[i * outDim + j]);",
        "    }",
        "    float val = static_cast<float>(acc) * effScale;",
        "    outF[j] = (val > 0.0f) ? val : 0.0f;",
        "  }",
        "}",
        "",
        "inline void predictConcentrationsInt8(const float features[INPUT_DIM], float outConc[OUTPUT_DIM]) {",
        "  float bufA[64];",
        "  float bufB[64];",
        "  for (int i = 0; i < INPUT_DIM; ++i) {",
        "    bufA[i] = (features[i] - SCALER_MEAN[i]) / SCALER_STD[i];",
        "  }",
    ])

    src_buf, dst_buf = "bufA", "bufB"
    for idx in range(len(layers)):
        target_buf = "outConc" if idx == len(layers) - 1 else dst_buf
        lines.append(
            f"  denseReluInt8({src_buf}, L{idx}_IN, L{idx}_OUT, L{idx}_IN_SCALE, L{idx}_EFF_SCALE, L{idx}_WEIGHTS, L{idx}_BIASES, {target_buf});"
        )
        src_buf, dst_buf = dst_buf, src_buf

    lines.extend([
        "}",
        "} // namespace voc_tinyml",
        "",
    ])

    with open(out_path, "w", encoding="utf-8") as f:
        f.write("\n".join(lines))


# ======================================================================
# 4. BENCHMARK EVALUATION (R2, RMSE, MAE, LOD & PRESENCE F1)
# ======================================================================
def evaluate_predictions(y_true: np.ndarray, y_pred: np.ndarray, blank_mask: np.ndarray) -> Dict[str, object]:
    y_pred_nonneg = np.maximum(y_pred, 0.0)
    per_target = {}
    r2_list, rmse_list, mae_list, f1_list = [], [], [], []

    for k, name in enumerate(TARGET_NAMES):
        yt = y_true[:, k]
        yp = y_pred_nonneg[:, k]
        rmse = float(math.sqrt(mean_squared_error(yt, yp)))
        mae = float(mean_absolute_error(yt, yp))
        r2 = float(r2_score(yt, yp)) if np.std(yt) > 1e-9 else 0.0

        blank_preds = yp[blank_mask] if np.any(blank_mask) else np.array([0.0])
        lod_3sigma = float(max(float(np.mean(blank_preds) + 3.0 * np.std(blank_preds)), 1.0))

        present_true = (yt > 0.0).astype(int)
        present_pred = (yp > lod_3sigma).astype(int)
        f1 = float(f1_score(present_true, present_pred, zero_division=0))

        per_target[name] = {
            "r2": round(r2, 4),
            "rmse": round(rmse, 3),
            "mae": round(mae, 3),
            "lod_3sigma": round(lod_3sigma, 3),
            "presence_f1": round(f1, 4),
        }
        r2_list.append(r2)
        rmse_list.append(rmse)
        mae_list.append(mae)
        f1_list.append(f1)

    return {
        "macro_r2": round(float(np.mean(r2_list)), 4),
        "macro_rmse": round(float(np.mean(rmse_list)), 3),
        "macro_mae": round(float(np.mean(mae_list)), 3),
        "macro_presence_f1": round(float(np.mean(f1_list)), 4),
        "targets": per_target,
    }


def run_benchmark(
    df: pd.DataFrame,
    hw_rev: str = "PROTO",
    chamber_l: float = 20.0,
    out_dir: str = ".",
    model_id: str = "voc-tinyml-int8",
) -> Dict[str, object]:
    if "hw_rev" in df.columns and hw_rev:
        sub = df[df["hw_rev"].astype(str).str.upper() == hw_rev.upper()].copy()
        if len(sub) > 0:
            df = sub.reset_index(drop=True)

    x_mat, feat_names, clean_baselines = extract_physics_features(df)
    y_mat = build_multi_output_targets(df, default_chamber_l=chamber_l)
    blank_mask = np.all(y_mat == 0.0, axis=1)

    # GroupKFold / Leave-One-Session-Out CV เพื่อป้องกัน Temporal Data Leakage 100%
    if "session_id" in df.columns and df["session_id"].notna().all() and df["session_id"].nunique() >= 3:
        groups = df["session_id"].to_numpy()
        n_splits = min(int(df["session_id"].nunique()), 5)
        splitter = GroupKFold(n_splits=n_splits).split(x_mat, y_mat, groups=groups)
        cv_strategy = f"GroupKFold_by_session(k={n_splits})"
    else:
        n_splits = min(max(2, len(df) // 10), 5)
        splitter = KFold(n_splits=n_splits, shuffle=True, random_state=42).split(x_mat)
        cv_strategy = f"KFold(k={n_splits})_WARNING_collect_multiple_sessions"

    oof_rf = np.zeros_like(y_mat)
    oof_svr = np.zeros_like(y_mat)
    oof_mlp_f32 = np.zeros_like(y_mat)
    oof_mlp_i8 = np.zeros_like(y_mat)

    for train_idx, test_idx in splitter:
        x_tr, x_te = x_mat[train_idx], x_mat[test_idx]
        y_tr = y_mat[train_idx]

        # M1: Multi-Output Random Forest
        m1 = Pipeline([
            ("scaler", StandardScaler()),
            ("reg", MultiOutputRegressor(RandomForestRegressor(n_estimators=150, max_depth=12, random_state=42))),
        ])
        m1.fit(x_tr, y_tr)
        oof_rf[test_idx] = np.maximum(m1.predict(x_te), 0.0)

        # M2: PCA + Multi-Output SVR (RBF)
        n_comp = min(x_tr.shape[1], max(2, x_tr.shape[0] - 1), 6)
        m2 = Pipeline([
            ("scaler", StandardScaler()),
            ("pca", PCA(n_components=n_comp, random_state=42)),
            ("reg", MultiOutputRegressor(SVR(kernel="rbf", C=50.0, epsilon=1.0))),
        ])
        m2.fit(x_tr, y_tr)
        oof_svr[test_idx] = np.maximum(m2.predict(x_te), 0.0)

        # M3: Float32 Multi-Output MLP
        scaler = StandardScaler().fit(x_tr)
        mlp = MLPRegressor(
            hidden_layer_sizes=(32, 16),
            activation="relu",
            max_iter=800,
            random_state=42,
        )
        mlp.fit(scaler.transform(x_tr), y_tr)
        oof_mlp_f32[test_idx] = np.maximum(mlp.predict(scaler.transform(x_te)), 0.0)

        # M4: Full Int8 Quantized TinyML MLP
        pred_i8, _ = simulate_int8_mlp_forward(x_te, scaler.mean_, scaler.scale_, mlp)
        oof_mlp_i8[test_idx] = pred_i8

    # Fit final TinyML model on full dataset for C++17 ESP32 export & Parity verification
    full_scaler = StandardScaler().fit(x_mat)
    full_mlp = MLPRegressor(hidden_layer_sizes=(32, 16), activation="relu", max_iter=1000, random_state=42)
    full_mlp.fit(full_scaler.transform(x_mat), y_mat)
    f32_full = np.maximum(full_mlp.predict(full_scaler.transform(x_mat)), 0.0)
    i8_full, q_art = simulate_int8_mlp_forward(x_mat, full_scaler.mean_, full_scaler.scale_, full_mlp)
    parity_max_diff = float(np.max(np.abs(f32_full - i8_full)))
    parity_mean_diff = float(np.mean(np.abs(f32_full - i8_full)))

    os.makedirs(out_dir, exist_ok=True)
    header_path = os.path.join(out_dir, "voc_tinyml_int8_model.h")
    export_cpp_tinyml_header(header_path, feat_names, clean_baselines, q_art, model_id=model_id)

    report = {
        "hw_rev": hw_rev,
        "n_samples": int(len(df)),
        "features": feat_names,
        "targets": TARGET_NAMES,
        "clean_baselines_ohms": clean_baselines,
        "cv_strategy": cv_strategy,
        "models": {
            "M1_RandomForest": evaluate_predictions(y_mat, oof_rf, blank_mask),
            "M2_PCA_SVR": evaluate_predictions(y_mat, oof_svr, blank_mask),
            "M3_MLP_Float32": evaluate_predictions(y_mat, oof_mlp_f32, blank_mask),
            "M4_TinyML_MLP_Int8": evaluate_predictions(y_mat, oof_mlp_i8, blank_mask),
        },
        "quantization_parity": {
            "float32_vs_int8_mean_abs_diff": round(parity_mean_diff, 4),
            "float32_vs_int8_max_abs_diff": round(parity_max_diff, 4),
            "exported_cpp_header": header_path,
        },
    }

    # Parity vectors: a few real rows with the Python int8 output, for the C++ host test.
    pick = np.linspace(0, len(x_mat) - 1, num=min(8, len(x_mat))).astype(int)
    report["parity_vectors"] = [
        {"features": [round(float(v), 6) for v in x_mat[i]], "int8_pred": [round(float(v), 4) for v in i8_full[i]]}
        for i in pick
    ]
    report["model_id"] = model_id

    report_path = os.path.join(out_dir, "regression_benchmark_report.json")
    with open(report_path, "w", encoding="utf-8") as f:
        json.dump(report, f, indent=2, ensure_ascii=False)

    return report


def main() -> None:
    parser = argparse.ArgumentParser(description="VOC Multi-Output Regression & TinyML Benchmark")
    parser.add_argument("csv_path", nargs="?", default=None, help="Path to local training CSV")
    parser.add_argument("--hw-rev", default="PROTO", help="Hardware revision filter (PROTO or REVA)")
    parser.add_argument("--chamber-l", type=float, default=20.0, help="Total chamber volume in liters")
    parser.add_argument("--out-dir", default=".", help="Directory for benchmark artifacts")
    args = parser.parse_args()

    df = None
    if args.csv_path and os.path.exists(args.csv_path):
        df = read_export_csv(args.csv_path)
    else:
        csv_url = os.getenv("CSV_URL", "https://voc-backend-api.onrender.com/api/export/csv")
        token = os.getenv("VOC_AUTH_TOKEN", "")
        req = urllib.request.Request(csv_url, method="GET")
        if token:
            req.add_header("Authorization", f"Bearer {token}")
        with urllib.request.urlopen(req, timeout=15) as resp:
            df = read_export_csv(resp)

    df = usable_rows(df)
    if len(df) < 10:
        print("ERROR: At least 10 valid labeled readings are required to run the regression benchmark.")
        sys.exit(1)

    report = run_benchmark(df, hw_rev=args.hw_rev, chamber_l=args.chamber_l, out_dir=args.out_dir)
    print(json.dumps(report, indent=2, ensure_ascii=False))


if __name__ == "__main__":
    main()
