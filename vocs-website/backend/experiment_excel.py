"""
experiment_excel.py
-------------------
สร้างไฟล์ Excel (.xlsx มาตรฐาน OpenXML พร้อมจัดสี ตาราง เส้นขอบ และฟอนต์ระดับงานวิจัย)
และไฟล์ CSV สำหรับเทรนโมเดล AI (ML Training Dataset) โดยไม่ต้องพึ่งพาไลบรารีภายนอก
- ใช้สมการฟิสิกส์วงจรจริง (ชดเชยตัวแบ่งแรงดัน 10kΩ/15kΩ ของ MQ และชดเชย R_in ของ ADS1115 สำหรับ MiCS-6814)
- ปฏิบัติตามกฎ Zero-Hardcode 100%: สร้างตารางจากข้อมูลทดลองจริงที่บันทึกไว้ในฐานข้อมูลเท่านั้น (ไม่สร้างข้อมูลจำลอง)
"""
import csv
import io
import zipfile
from typing import Any, Dict, List, Optional, Sequence, Tuple
from xml.sax.saxutils import escape


VC_VOLTS = 5.0
VREF_VOLTS = 3.3
ADC_MAX = 4095.0
MQ_DIVIDER_R1_OHMS = 10000.0
MQ_DIVIDER_R2_OHMS = 15000.0
MQ_DIVIDER_TOTAL_OHMS = MQ_DIVIDER_R1_OHMS + MQ_DIVIDER_R2_OHMS  # 25,000 Ω
MQ_DIVIDER_GAIN = MQ_DIVIDER_R2_OHMS / MQ_DIVIDER_TOTAL_OHMS  # 0.6
MQ_BOARD_RL_OHMS = 10000.0
RL_EFF_OHMS = (MQ_BOARD_RL_OHMS * MQ_DIVIDER_TOTAL_OHMS) / (
    MQ_BOARD_RL_OHMS + MQ_DIVIDER_TOTAL_OHMS
)  # 7142.857 Ω (ค่าเริ่มต้นทั่วไปเมื่อไม่ระบุช่อง)

# ค่าความต้านทานโหลดบนบอร์ดโมดูลจริง (วัดด้วยมัลติมิเตอร์ AOUT ↔ GND ขณะถอดลอยวันที่ 2026-12-14)
MQ_BOARD_RL_BY_KEY: Dict[str, float] = {
    "mq3": 8000.0,   # MQ-3: 8.00 kΩ -> RL_eff ≈ 6060.61 Ω
    "MQ-3": 8000.0,
    "mq2": 990.0,    # MQ-2: 0.99 kΩ (SMD 102) -> RL_eff ≈ 952.29 Ω
    "MQ-2": 990.0,
    "mq8": 980.0,    # MQ-8: 0.98 kΩ (SMD 102) -> RL_eff ≈ 943.03 Ω
    "MQ-8": 980.0,
    "mq135": 980.0,  # MQ-135: 0.98 kΩ (SMD 102) -> RL_eff ≈ 943.03 Ω
    "MQ-135": 980.0,
}


def get_mq_rl_eff(channel_or_rl: Any = RL_EFF_OHMS) -> float:
    if isinstance(channel_or_rl, str):
        rl_board = MQ_BOARD_RL_BY_KEY.get(channel_or_rl)
        if rl_board is None:
            low = channel_or_rl.lower()
            for k, v in MQ_BOARD_RL_BY_KEY.items():
                if k.lower() in low:
                    rl_board = v
                    break
        if rl_board is None:
            rl_board = MQ_BOARD_RL_OHMS
        return (rl_board * MQ_DIVIDER_TOTAL_OHMS) / (rl_board + MQ_DIVIDER_TOTAL_OHMS)
    try:
        num = float(channel_or_rl)
        return num if num > 0 else RL_EFF_OHMS
    except (TypeError, ValueError):
        return RL_EFF_OHMS

MICS_PULLUP_OHMS = {
    "mics_co": 100000.0,
    "no2": 10000.0,
    "nh3": 100000.0,
}
ADS1115_RIN_GAIN_ONE_OHMS = 6000000.0
DEFAULT_MICS_VDD_MV = 3300.0

MQ_SPECS = [
    ("MQ-3 (Alcohol)", "mq3", "MQ-3", 60.0),
    ("MQ-135 (NH3/VOC)", "mq135", "MQ-135", 3.6),
    ("MQ-2 (Combustibles)", "mq2", "MQ-2", 9.83),
    ("MQ-8 (Hydrogen)", "mq8", "MQ-8", 70.0),
]

ML_HEADERS = [
    "sample_id", "timestamp", "run_id", "label", "stage", "elapsed_sec",
    "temp", "rh", "pm25", "pm10", "tvoc", "eco2",
    "mq2", "mq3", "mq135", "mq8", "mics_co", "no2", "nh3",
    "mq3_vout", "mq135_vout", "mq2_vout", "mq8_vout",
    "mq3_rs_rclean", "mq135_rs_rclean", "mq2_rs_rclean", "mq8_rs_rclean",
    "mq3_rs_r0", "mq135_rs_r0", "mq2_rs_r0", "mq8_rs_r0",
    "fan1_gpio25", "fan2_gpio26", "fan3_gpio4",
]


def adc_to_vadc(adc: float) -> float:
    """แปลงค่า 12-bit ADC เป็นแรงดันที่ขา ESP32 ADC (0–3.30V)"""
    if adc is None or adc <= 0:
        return 0.0
    return min((float(adc) / ADC_MAX) * VREF_VOLTS, VREF_VOLTS)


def adc_to_vout(adc: float) -> float:
    """
    แปลงค่า 12-bit ADC ย้อนผ่านตัวแบ่งแรงดัน 10kΩ/15kΩ (gain = 0.6)
    ให้เป็นแรงดันจริงที่ขา AOUT ของโมดูล MQ (0.01–4.99V)
    """
    if adc is None or adc <= 0:
        return 0.01
    v_adc = adc_to_vadc(adc)
    return round(min(v_adc / MQ_DIVIDER_GAIN, VC_VOLTS - 0.01), 3)


def vout_to_rs(vout: float, rl_eff: Any = RL_EFF_OHMS) -> float:
    """คำนวณความต้านทานเซนเซอร์ MQ (Rs, Ω) จากแรงดัน AOUT และ RL_eff = RL_board || 25kΩ"""
    if vout is None or vout <= 0.01:
        return 0.0
    eff = get_mq_rl_eff(rl_eff)
    clamped = min(float(vout), VC_VOLTS - 0.01)
    return round(eff * ((VC_VOLTS - clamped) / clamped), 1)


def mics_mv_to_rs(
    mv: Optional[float],
    channel_key: str = "mics_co",
    vdd_mv: float = DEFAULT_MICS_VDD_MV,
    rp_ohm: Optional[float] = None,
    rin_ohm: float = ADS1115_RIN_GAIN_ONE_OHMS,
) -> Optional[float]:
    """
    คำนวณความต้านทานเซนเซอร์ MiCS-6814 (Rs, Ω) ที่ชดเชย Input Impedance (R_in) ของ ADS1115 แล้ว:
      1 / Rs = (V_DD - V_s) / (R_p * V_s) - (1 / R_in)
    """
    if mv is None or mv <= 0:
        return None
    eff_vdd = float(vdd_mv) if (vdd_mv and 2500.0 <= float(vdd_mv) <= 3600.0) else DEFAULT_MICS_VDD_MV
    eff_rp = float(rp_ohm) if (rp_ohm and rp_ohm > 0) else MICS_PULLUP_OHMS.get(channel_key, 100000.0)
    vs = min(max(float(mv), 1.0), eff_vdd - 5.0)
    g_eq = (eff_vdd - vs) / (eff_rp * vs)
    g_in = (1.0 / float(rin_ohm)) if (rin_ohm and rin_ohm > 0) else 0.0
    g_sensor = max(g_eq - g_in, 1e-9)
    return round(1.0 / g_sensor, 1)


def _to_float(val: Any) -> Optional[float]:
    if val is None or val == "" or val == "—":
        return None
    try:
        return float(val)
    except (TypeError, ValueError):
        return None


def get_default_experiment_sheets(
    persisted_state: Optional[Dict[str, Any]] = None,
    custom_records: Optional[Sequence[Sequence[Any]]] = None,
) -> List[Tuple[str, List[List[Any]]]]:
    """
    ประกอบข้อมูลทั้ง 5 ชีตจากข้อมูลจริงที่ผู้ใช้บันทึกใน persisted_state (Zero-Hardcode)
    หากยังไม่มีการบันทึกข้อมูล จะแสดงเฉพาะโครงตารางมาตรฐานพร้อมค่าว่าง ('—')
    """
    state = persisted_state or {}
    baseline = state.get("baselineData") if isinstance(state.get("baselineData"), dict) else {}
    single_runs = state.get("singleRuns") if isinstance(state.get("singleRuns"), list) else []
    mix_runs = state.get("mixRuns") if isinstance(state.get("mixRuns"), list) else []
    ml_frames = state.get("customMlFrames") if isinstance(state.get("customMlFrames"), list) else []

    # ─── Sheet 1: ตารางที่ 1 บันทึกค่าอากาศสะอาดพื้นฐาน (R0 Baseline in Clean Air) ───
    sheet1_rows: List[List[Any]] = [
        ["ตารางที่ 1: บันทึกค่าอากาศสะอาดพื้นฐาน (R0 Baseline in Clean Air) — ชดเชยตัวแบ่งแรงดัน 10kΩ/15kΩ และ ADS1115 R_in"],
        [
            "ลำดับ",
            "เซ็นเซอร์ (Sensor)",
            "แรงดันไฟฟ้า V_AOUT_clean (V)",
            "ค่าดิจิทัล Raw ADC (counts)",
            "ความต้านทาน R_clean (Ω)",
            "Clean Ratio จาก Datasheet",
            "ค่าความต้านทานอ้างอิง R0 (Ω)",
            "ค่าพารามิเตอร์วงจร",
            "สถานะสัญญาณ",
        ],
    ]
    r0_lookup: Dict[str, Optional[float]] = {}
    rclean_lookup: Dict[str, Optional[float]] = {}

    for idx, (display_name, key, short_name, ratio) in enumerate(MQ_SPECS, start=1):
        adc_val = _to_float(baseline.get(key))
        rl_board_ohm = MQ_BOARD_RL_BY_KEY.get(key, MQ_BOARD_RL_OHMS)
        rl_eff_ohm = get_mq_rl_eff(key)
        circuit_note = f"Divider 10k/15k (k=0.6), RL_board={rl_board_ohm/1000:.2f}kΩ, RL_eff={rl_eff_ohm:,.1f} Ω, Vc=5.0 V"
        if adc_val is not None and adc_val > 0:
            vout = adc_to_vout(adc_val)
            rclean = vout_to_rs(vout, key)
            r0 = round(rclean / ratio, 1) if rclean > 0 else None
            rclean_lookup[short_name] = rclean
            r0_lookup[short_name] = r0
            sheet1_rows.append([
                idx,
                display_name,
                vout,
                int(round(adc_val)),
                rclean,
                f"{ratio}",
                r0 if r0 is not None else "—",
                circuit_note,
                "บันทึกจริง (Captured)",
            ])
        else:
            rclean_lookup[short_name] = None
            r0_lookup[short_name] = None
            sheet1_rows.append([
                idx,
                display_name,
                "—",
                "—",
                "—",
                f"{ratio}",
                "—",
                circuit_note,
                "รอเก็บค่าจริง (Pending)",
            ])

    tvoc_b = _to_float(baseline.get("tvoc"))
    eco2_b = _to_float(baseline.get("eco2"))
    nh3_b = _to_float(baseline.get("nh3"))
    co_b = _to_float(baseline.get("mics_co"))
    no2_b = _to_float(baseline.get("no2"))
    vdd_b = _to_float(baseline.get("mics_vdd")) or DEFAULT_MICS_VDD_MV
    pm25_b = _to_float(baseline.get("pm25"))
    pm10_b = _to_float(baseline.get("pm10"))
    temp_b = _to_float(baseline.get("temp"))
    rh_b = _to_float(baseline.get("rh"))

    mics_has_base = any(v is not None and v > 0 for v in (nh3_b, co_b, no2_b))
    if mics_has_base:
        r0_co = mics_mv_to_rs(co_b, "mics_co", vdd_mv=vdd_b)
        r0_no2 = mics_mv_to_rs(no2_b, "no2", vdd_mv=vdd_b)
        r0_nh3 = mics_mv_to_rs(nh3_b, "nh3", vdd_mv=vdd_b)
        mics_r0_str = f"R0(CO)={r0_co or '—'}Ω, R0(NO2)={r0_no2 or '—'}Ω, R0(NH3)={r0_nh3 or '—'}Ω"
        mics_v0_str = f"NH3:{nh3_b or '—'} / CO:{co_b or '—'} / NO2:{no2_b or '—'} mV"
    else:
        mics_r0_str = "—"
        mics_v0_str = "—"

    sheet1_rows.extend([
        [
            5,
            "CCS811 (TVOC / eCO2)",
            "—",
            "Digital I2C",
            "—",
            "(Digital I2C)",
            f"TVOC = {tvoc_b} ppb" if tvoc_b is not None else "—",
            f"eCO2 = {eco2_b} ppm" if eco2_b is not None else "—",
            "บันทึกจริง (Captured)" if tvoc_b is not None else "รอเก็บค่าจริง (Pending)",
        ],
        [
            6,
            "MiCS-6814 (CO / NO2 / NH3)",
            mics_v0_str,
            "ADS1115 16-bit",
            mics_r0_str,
            "Pull-up (100k/10k/100k) + R_in=6MΩ",
            mics_r0_str,
            f"V_DD = {int(round(vdd_b))} mV",
            "บันทึกจริง (Captured)" if mics_has_base else "รอเก็บค่าจริง (Pending)",
        ],
        [
            7,
            "PMS5003 (Laser Dust)",
            "—",
            "UART2",
            "—",
            "(Laser Particle)",
            f"PM2.5 = {pm25_b} µg/m³" if pm25_b is not None else "—",
            f"PM10 = {pm10_b} µg/m³" if pm10_b is not None else "—",
            "บันทึกจริง (Captured)" if pm25_b is not None else "รอเก็บค่าจริง (Pending)",
        ],
        [
            8,
            "DHT22 (Temp / Humidity)",
            "—",
            "1-Wire GPIO 27",
            "—",
            "(อุณหภูมิ/ความชื้น)",
            f"T = {temp_b} °C" if temp_b is not None else "—",
            f"RH = {rh_b} %RH" if rh_b is not None else "—",
            "บันทึกจริง (Captured)" if temp_b is not None else "รอเก็บค่าจริง (Pending)",
        ],
    ])

    # ─── Sheet 2: ตารางที่ 2 บันทึกผลการตอบสนองต่อสารเดี่ยว ───
    sheet2_rows: List[List[Any]] = [
        ["ตารางที่ 2: บันทึกผลการตอบสนองต่อสารเดี่ยว (Single-Substance Test Sheet — ข้อมูลวัดจริง)"],
        [
            "การทดลอง (Run)",
            "ชนิดสารทดสอบ",
            "ปริมาณที่ใช้",
            "เซ็นเซอร์ (1-8)",
            "ค่าเริ่มต้น Baseline (t0)",
            "ค่าพีคสูงสุด (Peak Value)",
            "หน่วย (Unit)",
            "แรงดัน ณ จุดพีค V_AOUT (V)",
            "ความต้านทาน ณ จุดพีค Rs (Ω)",
            "เวลาตอบสนอง t90 (วินาที)",
            "เวลาคืนตัว t10 (นาที)",
            "อัตราส่วน Rs/R_clean",
            "อัตราส่วน Rs/R0",
            "ผลจำแนก AI (Prediction)",
        ],
    ]

    mq_ratios = {"MQ-3": 60.0, "MQ-135": 3.6, "MQ-2": 9.83, "MQ-8": 70.0}
    for run in single_runs:
        if not isinstance(run, dict):
            continue
        run_id = run.get("runId", "—")
        sub_name = run.get("substanceTh") or run.get("substanceEn") or "—"
        dose = run.get("dose") or run.get("doseEn") or "—"
        ai_pred = run.get("aiPred") or "—"
        for s in (run.get("sensors") or []):
            if not isinstance(s, dict):
                continue
            s_id = str(s.get("id", "—"))
            b_val = s.get("base")
            p_val = s.get("peak")
            unit = s.get("unit", "—")
            t90 = s.get("t90", "—")
            t10 = s.get("t10", "—")

            matched_mq = next((mk for mk in mq_ratios if mk in s_id), None)
            p_num = _to_float(p_val)
            b_num = _to_float(b_val)
            if matched_mq and p_num is not None and p_num > 0:
                vp = adc_to_vout(p_num)
                rsp = vout_to_rs(vp, matched_mq)
                rc = vout_to_rs(adc_to_vout(b_num), matched_mq) if (b_num is not None and b_num > 0) else rclean_lookup.get(matched_mq)
                rs_rc = round(rsp / rc, 4) if (rc and rc > 0) else "—"
                rs_r0 = round((rsp / rc) * mq_ratios[matched_mq], 2) if (rc and rc > 0) else "—"
                sheet2_rows.append([
                    run_id, sub_name, dose, s_id,
                    b_val if b_val is not None else "—",
                    p_val, unit, vp, rsp, t90, t10, rs_rc, rs_r0, ai_pred,
                ])
            else:
                sheet2_rows.append([
                    run_id, sub_name, dose, s_id,
                    b_val if b_val is not None else "—",
                    p_val if p_val is not None else "—",
                    unit, "—", "—", t90, t10, "—", "—", ai_pred,
                ])

    # ─── Sheet 3: ตารางที่ 3 สารผสมจำลองโรงงาน ───
    sheet3_rows: List[List[Any]] = [
        ["ตารางที่ 3: บันทึกผลการทดสอบสารผสมจำลองโรงงาน (Mixture Scenarios — ข้อมูลวัดจริง)"],
        [
            "การทดลอง",
            "ชนิดสารผสม",
            "สัดส่วนที่ใช้",
            "ค่าพีค PMS5003 (PM2.5 / PM10)",
            "ค่าพีค CCS811 (TVOC / eCO2)",
            "ค่าพีค MQ-135 / MQ-2 / MQ-3 / MQ-8 (ADC)",
            "ค่าพีค MiCS-6814 (CO / NO2 / NH3 mV)",
            "อุณหภูมิ / ความชื้น (DHT22)",
            "ผลการเปรียบเทียบกับสารเดี่ยว",
            "ผลการแจ้งเตือนของระบบ (Alert & Relay)",
        ],
    ]
    for mix in mix_runs:
        if not isinstance(mix, dict):
            continue
        sheet3_rows.append([
            mix.get("id", "—"),
            mix.get("nameTh") or mix.get("nameEn") or "—",
            mix.get("ratioTh") or mix.get("ratioEn") or "—",
            mix.get("pms", "—"),
            mix.get("ccs", "—"),
            mix.get("mq", "—"),
            mix.get("mics", "—"),
            mix.get("dht", "—"),
            mix.get("compareTh") or mix.get("compareEn") or "—",
            mix.get("alertTh") or mix.get("alertEn") or "—",
        ])

    # ─── Sheet 4: ตารางที่ 4 & 4.1 เมทริกซ์ตรวจสอบการคืนตัว (Dynamic Baseline Gate ±5%) ───
    sheet4_rows: List[List[Any]] = [
        ["ตารางที่ 4 & 4.1: เมทริกซ์ตรวจสอบเกตการคืนตัวสู่ Baseline (±5% Dynamic Baseline Gate — ข้อมูลวัดจริง)"],
        [
            "ลำดับ",
            "เซ็นเซอร์ (Sensor)",
            "หน่วยวัด",
            "ค่า Baseline เริ่มต้น (t0)",
            "ค่า Run 1",
            "ค่า Run 2",
            "ค่า Run 3",
            "ค่า Run 4",
            "เกณฑ์ตัดสิน (±5% / Threshold)",
            "ผลการตรวจสอบเกต",
        ],
    ]

    def _run_peak(r_idx: int, s_idx: int) -> Any:
        if r_idx < len(single_runs) and isinstance(single_runs[r_idx], dict):
            sensors_list = single_runs[r_idx].get("sensors") or []
            if s_idx < len(sensors_list) and isinstance(sensors_list[s_idx], dict):
                val = sensors_list[s_idx].get("peak")
                return val if (val is not None and val != "") else "—"
        return "—"

    for idx, (display_name, key, _, _) in enumerate(MQ_SPECS, start=1):
        b_adc = _to_float(baseline.get(key))
        if b_adc is not None and b_adc > 0:
            lo = int(round(b_adc * 0.95))
            hi = int(round(b_adc * 1.05))
            lim_str = f"{lo} – {hi} counts (±5%)"
            status_str = "มี Baseline (Baseline Set)"
            b_disp: Any = int(round(b_adc))
        else:
            lim_str = "±5% ของค่า t0"
            status_str = "รอเก็บค่าจริง (Pending)"
            b_disp = "—"
        sheet4_rows.append([
            idx, display_name, "ADC counts", b_disp,
            _run_peak(0, idx - 1), _run_peak(1, idx - 1), _run_peak(2, idx - 1), _run_peak(3, idx - 1),
            lim_str, status_str,
        ])

    sheet4_rows.extend([
        [
            5, "MiCS-6814 (NH3 / CO / NO2)", "mV", mics_v0_str,
            _run_peak(0, 4), _run_peak(1, 4), _run_peak(2, 4), _run_peak(3, 4),
            "±5% ของ V0", "มี Baseline" if mics_has_base else "รอเก็บค่าจริง",
        ],
        [
            6, "CCS811 (TVOC / eCO2)", "ppb / ppm",
            f"{tvoc_b} / {eco2_b}" if tvoc_b is not None else "—",
            _run_peak(0, 5), _run_peak(1, 5), _run_peak(2, 5), _run_peak(3, 5),
            "TVOC < 50 ppb", "มี Baseline" if tvoc_b is not None else "รอเก็บค่าจริง",
        ],
        [
            7, "PMS5003 (PM2.5 / PM10)", "µg/m³",
            f"{pm25_b} / {pm10_b}" if pm25_b is not None else "—",
            _run_peak(0, 6), _run_peak(1, 6), _run_peak(2, 6), _run_peak(3, 6),
            "PM2.5 < 15 µg/m³", "มี Baseline" if pm25_b is not None else "รอเก็บค่าจริง",
        ],
        [
            8, "DHT22 (Temp / RH)", "°C / %RH",
            f"{temp_b} / {rh_b}" if temp_b is not None else "—",
            _run_peak(0, 7), _run_peak(1, 7), _run_peak(2, 7), _run_peak(3, 7),
            "T ±1.5°C, RH ±5%", "มี Baseline" if temp_b is not None else "รอเก็บค่าจริง",
        ],
    ])

    # ─── Sheet 5: ML Training Dataset (เฉพาะข้อมูลที่บันทึกจริงเท่านั้น — ไม่มีข้อมูลสังเคราะห์) ───
    sheet5_rows: List[List[Any]] = [list(ML_HEADERS)]
    if custom_records:
        for r in custom_records:
            if isinstance(r, dict):
                sheet5_rows.append([r.get(h, "") for h in ML_HEADERS])
            else:
                sheet5_rows.append(list(r))
    elif ml_frames:
        for frame in ml_frames:
            if isinstance(frame, dict):
                sheet5_rows.append([frame.get(h, "") for h in ML_HEADERS])
            elif isinstance(frame, (list, tuple)):
                sheet5_rows.append(list(frame))

    return [
        ("1_R0_Baseline", sheet1_rows),
        ("2_Single_Substance", sheet2_rows),
        ("3_Mixture_Scenarios", sheet3_rows),
        ("4_Baseline_Gate_4_1", sheet4_rows),
        ("5_ML_Training_Dataset", sheet5_rows),
    ]


def _col_letter(col_idx: int) -> str:
    """Convert 1-based column index to Excel column letter (A, B, ..., Z, AA, AB...)"""
    result = ""
    while col_idx > 0:
        col_idx, rem = divmod(col_idx - 1, 26)
        result = chr(65 + rem) + result
    return result


def build_xlsx_bytes(
    sheets_data: Optional[List[Tuple[str, List[List[Any]]]]] = None,
    persisted_state: Optional[Dict[str, Any]] = None,
) -> bytes:
    """สร้างไฟล์ .xlsx มาตรฐาน OpenXML (ZIP archive) พร้อม Styling ระดับงานวิจัย"""
    if sheets_data is None:
        sheets_data = get_default_experiment_sheets(persisted_state=persisted_state)

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        sheet_overrides = "".join(
            f'<Override PartName="/xl/worksheets/sheet{i}.xml" '
            f'ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
            for i in range(1, len(sheets_data) + 1)
        )
        content_types = f"""<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
  {sheet_overrides}
</Types>"""
        zf.writestr("[Content_Types].xml", content_types)

        rels_root = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>"""
        zf.writestr("_rels/.rels", rels_root)

        sheets_xml = "".join(
            f'<sheet name="{escape(name)}" sheetId="{i}" r:id="rId{i}"/>'
            for i, (name, _) in enumerate(sheets_data, start=1)
        )
        workbook_xml = f"""<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"
          xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>{sheets_xml}</sheets>
</workbook>"""
        zf.writestr("xl/workbook.xml", workbook_xml)

        wb_rels_items = "".join(
            f'<Relationship Id="rId{i}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet{i}.xml"/>'
            for i in range(1, len(sheets_data) + 1)
        )
        wb_rels_items += f'<Relationship Id="rId{len(sheets_data) + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>'
        workbook_rels = f"""<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  {wb_rels_items}
</Relationships>"""
        zf.writestr("xl/_rels/workbook.xml.rels", workbook_rels)

        styles_xml = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="4">
    <font><sz val="10"/><color rgb="FF131B2E"/><name val="Calibri"/></font>
    <font><b/><sz val="12"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>
    <font><b/><sz val="10"/><color rgb="FF004AC6"/><name val="Calibri"/></font>
    <font><b/><sz val="10"/><color rgb="FF047857"/><name val="Calibri"/></font>
  </fonts>
  <fills count="5">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF004AC6"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFE2E7FF"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFECFDF5"/></patternFill></fill>
  </fills>
  <borders count="2">
    <border><left/><right/><top/><bottom/><diagonal/></border>
    <border>
      <left style="thin"><color rgb="FFCBD5E1"/></left>
      <right style="thin"><color rgb="FFCBD5E1"/></right>
      <top style="thin"><color rgb="FFCBD5E1"/></top>
      <bottom style="thin"><color rgb="FFCBD5E1"/></bottom>
      <diagonal/>
    </border>
  </borders>
  <cellStyleXfs count="1">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0"/>
  </cellStyleXfs>
  <cellXfs count="5">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>
    <xf numFmtId="0" fontId="2" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1"/>
    <xf numFmtId="0" fontId="3" fillId="4" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>
  </cellXfs>
</styleSheet>"""
        zf.writestr("xl/styles.xml", styles_xml)

        for sheet_idx, (_, rows) in enumerate(sheets_data, start=1):
            max_cols = max((len(r) for r in rows), default=1)
            cols_xml = "".join(
                f'<col min="{c}" max="{c}" width="20" customWidth="1"/>'
                for c in range(1, max_cols + 1)
            )
            rows_xml_list = []
            has_title_banner = len(rows) > 1 and len(rows[0]) == 1

            for r_idx, row in enumerate(rows, start=1):
                cells_xml = []
                for c_idx, val in enumerate(row, start=1):
                    cell_ref = f"{_col_letter(c_idx)}{r_idx}"
                    if has_title_banner and r_idx == 1:
                        style_id = 1
                    elif (has_title_banner and r_idx == 2) or (not has_title_banner and r_idx == 1):
                        style_id = 2
                    else:
                        s_val = str(val)
                        style_id = 4 if ("PASS" in s_val or "Captured" in s_val or "ผ่าน" in s_val) else 3

                    if isinstance(val, (int, float)) and not isinstance(val, bool):
                        cells_xml.append(f'<c r="{cell_ref}" s="{style_id}"><v>{val}</v></c>')
                    else:
                        escaped_str = escape(str(val))
                        cells_xml.append(
                            f'<c r="{cell_ref}" s="{style_id}" t="inlineStr"><is><t>{escaped_str}</t></is></c>'
                        )
                row_height = ' ht="26" customHeight="1"' if r_idx <= 2 else ' ht="20" customHeight="1"'
                rows_xml_list.append(f'<row r="{r_idx}"{row_height}>{"".join(cells_xml)}</row>')

            sheet_xml = f"""<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <cols>{cols_xml}</cols>
  <sheetData>{"".join(rows_xml_list)}</sheetData>
</worksheet>"""
            zf.writestr(f"xl/worksheets/sheet{sheet_idx}.xml", sheet_xml)

    return buf.getvalue()


def build_ml_csv_string(
    sheets_data: Optional[List[Tuple[str, List[List[Any]]]]] = None,
    persisted_state: Optional[Dict[str, Any]] = None,
) -> str:
    """สร้างไฟล์ CSV (พร้อม UTF-8 BOM) จากข้อมูลที่บันทึกจริงเท่านั้น"""
    if sheets_data is None:
        sheets_data = get_default_experiment_sheets(persisted_state=persisted_state)
    ml_rows = dict(sheets_data).get("5_ML_Training_Dataset", [list(ML_HEADERS)])
    out = io.StringIO()
    out.write("\ufeff")  # UTF-8 BOM for Excel Thai compatibility
    writer = csv.writer(out)
    for row in ml_rows:
        writer.writerow(row)
    return out.getvalue()
