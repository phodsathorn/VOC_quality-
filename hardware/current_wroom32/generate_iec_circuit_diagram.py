"""Generate a classic black-and-white IEC/IEEE full-wired electrical schematic diagram (SVG).
Style matches traditional textbook/CAD schematics: crisp black lines on white background,
standard IEC resistor rectangles, capacitor parallel plates, diode triangles, switch/contact symbols,
IC blocks with pin numbers, continuous power/ground rails, and junction dots at every T-intersection.
"""
from __future__ import annotations

import argparse
from pathlib import Path
import sys
from xml.sax.saxutils import escape

OUT_DIR = Path(__file__).resolve().parent
TOOLS_DIR = OUT_DIR.parent / "tools"
if str(TOOLS_DIR) not in sys.path:
    sys.path.insert(0, str(TOOLS_DIR))

from cli_check import write_or_check  # noqa: E402
from firmware_pins import CURRENT_WROOM32_PINS, assert_firmware_pins  # noqa: E402

SVG_NAME = "VOC_WROOM32_IEC_Circuit_Diagram.svg"
INO_PATH = OUT_DIR.parent / "firmware/voc_esp32/voc_esp32.ino"
W, H = 2200, 1380


def build_svg() -> tuple[str, int]:
    # This drawing still shows the 3-fan harness; IN1/GPIO 25 is no longer in the firmware.
    pins = {**assert_firmware_pins(INO_PATH, CURRENT_WROOM32_PINS), "FAN_INTAKE": 25}

    el: list[str] = []

    def line(x1, y1, x2, y2, w=1.6, dash=None):
        d = f' stroke-dasharray="{dash}"' if dash else ""
        el.append(f'<line x1="{x1}" y1="{y1}" x2="{x2}" y2="{y2}" stroke="#111" stroke-width="{w}" stroke-linecap="square"{d}/>')

    def poly(pts, w=1.6, fill="none", dash=None):
        p = " ".join(f"{x},{y}" for x, y in pts)
        d = f' stroke-dasharray="{dash}"' if dash else ""
        el.append(f'<polyline points="{p}" stroke="#111" stroke-width="{w}" fill="{fill}" stroke-linejoin="miter" stroke-linecap="square"{d}/>')

    def rect(x, y, w, h, sw=1.8, fill="#fff", dash=None):
        d = f' stroke-dasharray="{dash}"' if dash else ""
        el.append(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" stroke="#111" stroke-width="{sw}" fill="{fill}"{d}/>')

    def circle(cx, cy, r, sw=1.6, fill="#fff"):
        el.append(f'<circle cx="{cx}" cy="{cy}" r="{r}" stroke="#111" stroke-width="{sw}" fill="{fill}"/>')

    def dot(x, y):
        el.append(f'<circle cx="{x}" cy="{y}" r="3.4" fill="#111"/>')

    def txt(x, y, s, size=11, anchor="start", bold=False):
        fw = ' font-weight="bold"' if bold else ""
        el.append(f'<text x="{x}" y="{y}" font-family="Arial, Helvetica, sans-serif" font-size="{size}" text-anchor="{anchor}" fill="#111"{fw}>{escape(str(s))}</text>')

    def resistor_h(cx, cy, ref, val, w=38, h=13):
        """Horizontal IEC rectangular resistor centered at (cx, cy)."""
        rect(cx - w / 2, cy - h / 2, w, h, sw=1.6, fill="#fff")
        if ref:
            txt(cx, cy - h / 2 - 5, ref, 10, "middle")
        if val:
            txt(cx, cy + h / 2 + 12, val, 10, "middle")

    def resistor_v(cx, cy, ref, val, w=13, h=38, label_side="right"):
        """Vertical IEC rectangular resistor centered at (cx, cy)."""
        rect(cx - w / 2, cy - h / 2, w, h, sw=1.6, fill="#fff")
        dx = (w / 2 + 5) if label_side == "right" else -(w / 2 + 5)
        anc = "start" if label_side == "right" else "end"
        if ref:
            txt(cx + dx, cy - 3, ref, 10, anc)
        if val:
            txt(cx + dx, cy + 10, val, 10, anc)

    def cap_v(cx, cy, ref, val, gap=7, plate=18, label_side="right"):
        """Vertical capacitor centered at (cx, cy). Erase wire gap and draw two parallel horizontal plates."""
        el.append(f'<rect x="{cx - 4}" y="{cy - gap/2}" width="8" height="{gap}" fill="#fff" stroke="none"/>')
        line(cx - plate / 2, cy - gap / 2, cx + plate / 2, cy - gap / 2, 2.0)
        line(cx - plate / 2, cy + gap / 2, cx + plate / 2, cy + gap / 2, 2.0)
        dx = (plate / 2 + 5) if label_side == "right" else -(plate / 2 + 5)
        anc = "start" if label_side == "right" else "end"
        if ref:
            txt(cx + dx, cy - 3, ref, 10, anc)
        if val:
            txt(cx + dx, cy + 10, val, 10, anc)

    def diode_h(cx, cy, ref, val, dir_right=True):
        """Horizontal diode centered at (cx, cy) with wire passing through."""
        s = 9
        if dir_right:
            pts = [(cx - s, cy - s), (cx - s, cy + s), (cx + s, cy), (cx - s, cy - s)]
            line(cx + s, cy - s, cx + s, cy + s, 2.0)
        else:
            pts = [(cx + s, cy - s), (cx + s, cy + s), (cx - s, cy), (cx + s, cy - s)]
            line(cx - s, cy - s, cx - s, cy + s, 2.0)
        poly(pts, 1.6, fill="#fff")
        line(cx - s - 4, cy, cx + s + 4, cy, 1.4)
        if ref:
            txt(cx, cy - s - 6, ref, 10, "middle")
        if val:
            txt(cx, cy + s + 13, val, 10, "middle")

    def diode_v_up(cx, cy, ref, val):
        """Vertical diode pointing UP (flyback diode across relay coil)."""
        s = 8
        pts = [(cx - s, cy + s), (cx + s, cy + s), (cx, cy - s), (cx - s, cy + s)]
        poly(pts, 1.5, fill="#fff")
        line(cx - s, cy - s, cx + s, cy - s, 1.8)
        line(cx, cy - s - 4, cx, cy + s + 4, 1.3)
        if ref:
            txt(cx + s + 4, cy - 2, ref, 9, "start")
        if val:
            txt(cx + s + 4, cy + 9, val, 9, "start")

    def switch_h(x1, y, x2, ref, val=""):
        """Horizontal single-pole switch between (x1, y) and (x2, y)."""
        el.append(f'<rect x="{x1}" y="{y-4}" width="{x2-x1}" height="8" fill="#fff" stroke="none"/>')
        circle(x1, y, 2.5, 1.5, "#fff")
        circle(x2, y, 2.5, 1.5, "#fff")
        line(x1 + 2, y - 1, x2 - 4, y - 14, 1.8)
        txt((x1 + x2) / 2, y - 19, ref, 10, "middle")
        if val:
            txt((x1 + x2) / 2, y + 15, val, 10, "middle")

    def switch_v_no(x, y1, y2, label_txt=""):
        """Vertical normally-open relay contact between (x, y1) and (x, y2)."""
        el.append(f'<rect x="{x-4}" y="{y1}" width="8" height="{y2-y1}" fill="#fff" stroke="none"/>')
        circle(x, y1, 2.4, 1.5, "#fff")
        circle(x, y2, 2.4, 1.5, "#fff")
        line(x - 1, y1 + 2, x - 13, y2 - 3, 1.7)
        if label_txt:
            txt(x + 7, (y1 + y2) / 2 + 4, label_txt, 10, "start")

    def fuse_h(cx, cy, ref, val, w=36, h=13):
        """Horizontal IEC fuse symbol (rectangle with center line passing through)."""
        rect(cx - w / 2, cy - h / 2, w, h, sw=1.6, fill="#fff")
        line(cx - w / 2, cy, cx + w / 2, cy, 1.5)
        txt(cx, cy - h / 2 - 5, ref, 10, "middle")
        txt(cx, cy + h / 2 + 12, val, 10, "middle")

    def gnd_symbol(x, y):
        """Standard earth/chassis ground symbol below (x, y)."""
        line(x, y, x, y + 14, 1.8)
        line(x - 14, y + 14, x + 14, y + 14, 2.2)
        line(x - 9, y + 19, x + 9, y + 19, 1.8)
        line(x - 4, y + 24, x + 4, y + 24, 1.6)

    def battery_v(x, y_top, y_bot, ref, val):
        """Vertical DC battery symbol on wire x between y_top and y_bot."""
        cy = (y_top + y_bot) / 2
        el.append(f'<rect x="{x-6}" y="{cy-12}" width="12" height="24" fill="#fff" stroke="none"/>')
        line(x - 14, cy - 10, x + 14, cy - 10, 1.8)
        line(x - 8, cy - 4, x + 8, cy - 4, 2.8)
        line(x - 14, cy + 4, x + 14, cy + 4, 1.8)
        line(x - 8, cy + 10, x + 8, cy + 10, 2.8)
        txt(x - 18, cy - 13, "+", 12, "end", bold=True)
        txt(x - 18, cy + 16, "-", 12, "end", bold=True)
        txt(x + 18, cy - 3, ref, 11, "start", bold=True)
        txt(x + 18, cy + 11, val, 10, "start")

    # ─── Title & Main Rails ──────────────────────────────────────────────────
    txt(40, 32, "CIRCUIT DIAGRAM — ESP32-WROOM-32 VOC / E-NOSE EXPERIMENTAL SYSTEM (WITH 3-FAN ACTIVE-LOW/HIGH-Z RELAY CONTROL)", 15, "start", bold=True)
    txt(
        40,
        50,
        f"Standard IEC Schematic: MiCS-6814 3.3V Pull-ups (100k/10k/100k) + A3 VDD Ref, 4x MQ Dividers (10k/15k), Dual I2C Buses, "
        f"PMS5003 UART2, DHT22, 3x 5V DC Fans via Active-LOW Opto Relays (GPIO {pins['FAN_INTAKE']}, {pins['FAN_EXHAUST']}, {pins['FAN_AUX']})",
        11,
        "start",
    )

    Y_5V = 85
    Y_3V3 = 135
    Y_GND = 1300

    # Draw Main Horizontal Power & Ground Bus Lines
    line(330, Y_5V, 2140, Y_5V, 2.0)
    txt(338, Y_5V - 7, "+5.0V RAIL (5V_SYS)", 11, "start", bold=True)

    line(390, Y_3V3, 1650, Y_3V3, 1.8)
    txt(398, Y_3V3 - 7, "+3.3V SENSOR RAIL (3V3_SENS)", 11, "start", bold=True)

    line(50, Y_GND, 2140, Y_GND, 2.2)
    txt(58, Y_GND - 8, "0V / COMMON GND BUS", 11, "start", bold=True)
    gnd_symbol(330, Y_GND)
    gnd_symbol(1120, Y_GND)
    gnd_symbol(1900, Y_GND)

    # ─── SECTION 1: Power Supply (Left: x = 50..410) ─────────────────────────
    X_BAT = 50
    line(X_BAT, 220, X_BAT, Y_GND)
    battery_v(X_BAT, 360, 460, "BT1", "18650 x2 (7.4V)")
    rect(X_BAT - 28, 250, 56, 46, 1.6, "#fff")
    txt(X_BAT, 270, "BMS 2S", 10, "middle", bold=True)
    txt(X_BAT, 284, "3A Prot.", 9, "middle")

    line(X_BAT, 220, 215, 220)
    diode_h(110, 220, "VD1", "1N5822", dir_right=True)
    switch_h(155, 220, 195, "S1", "MAIN SW")
    dot(215, 220)

    rect(235, 195, 78, 50, 1.8, "#fff")
    txt(274, 216, "U2 LM2596", 10, "middle", bold=True)
    txt(274, 231, "BUCK 5.0V", 10, "middle")
    txt(240, 208, "IN", 8, "start")
    txt(308, 208, "OUT", 8, "end")
    txt(274, 242, "GND", 8, "middle")
    line(215, 220, 235, 220)
    line(274, 245, 274, Y_GND)
    dot(274, Y_GND)

    line(313, 220, 385, 220)
    fuse_h(348, 220, "FU1", "3A")
    line(385, 220, 385, Y_5V)
    dot(385, Y_5V)

    line(330, Y_5V, 330, 360)
    cap_v(330, 310, "C1", "100u/10V")
    line(330, 360, 330, Y_GND)
    dot(330, Y_5V)
    dot(330, Y_GND)

    line(215, 220, 215, 430)
    line(215, 430, 235, 430)
    rect(235, 405, 78, 50, 1.8, "#fff")
    txt(274, 426, "U3 LM2596", 10, "middle", bold=True)
    txt(274, 441, "REG 3.3V", 10, "middle")
    txt(240, 418, "IN", 8, "start")
    txt(308, 418, "OUT", 8, "end")
    txt(274, 452, "GND", 8, "middle")
    line(274, 455, 274, Y_GND)

    line(313, 430, 390, 430)
    line(390, 430, 390, Y_3V3)
    dot(390, Y_3V3)

    line(390, 430, 390, Y_GND)
    dot(390, 430)
    cap_v(390, 510, "C2", "100u/10V")
    dot(390, Y_GND)

    # ─── SECTION 2: MiCS-6814 (3.3V Pull-ups 100k/10k/100k + A3 Ref) & 4x MQ (10k/15k) ───
    rect(455, 215, 92, 230, 1.8, "#fff")
    txt(501, 238, "U4 MiCS-6814", 10, "middle", bold=True)
    txt(501, 252, "(CJMCU-6814)", 9, "middle")
    txt(462, 275, "VCC", 9, "start")
    txt(462, 435, "GND", 9, "start")

    line(435, Y_5V, 435, 272)
    line(435, 272, 455, 272)
    dot(435, Y_5V)
    line(435, 432, 455, 432)
    line(435, 432, 435, Y_GND)
    dot(435, Y_GND)

    mics_channels = [
        ("CO", 285, "R1", "100k 1%", 580, "C3", "100n", "A0", 2),
        ("NO2", 345, "R2", "10k 1%", 625, "C4", "100n", "A1", 3),
        ("NH3", 405, "R3", "100k 1%", 670, "C5", "100n", "A2", 4),
    ]

    rect(760, 215, 130, 240, 1.8, "#fff")
    txt(825, 238, "IC2 ADS1115", 11, "middle", bold=True)
    txt(825, 253, "16-Bit ADC (GAIN_ONE)", 9, "middle")
    txt(825, 266, "(Addr: 0x48)", 9, "middle")

    line(825, Y_3V3, 825, 215)
    dot(825, Y_3V3)
    txt(825, 228, "VDD", 9, "middle")
    txt(833, 210, "8", 9, "start")

    # GND and ADDR tied to Common GND; A3 tied to +3.3V sensor rail for live VDD reference
    line(805, 455, 805, 495)
    line(845, 455, 845, 495)
    line(805, 495, 845, 495)
    dot(805, 495)
    line(805, 495, 805, Y_GND)
    dot(805, Y_GND)
    txt(805, 448, "GND", 9, "middle")
    txt(845, 448, "ADDR", 9, "middle")
    txt(766, 441, "A3(3V3)", 8.5, "start", bold=True)
    line(742, Y_3V3, 742, 438)
    dot(742, Y_3V3)
    line(742, 438, 760, 438)

    for ch_name, y_ch, rp_ref, rp_val, x_rp, c_ref, c_val, ads_pin, pin_no in mics_channels:
        txt(541, y_ch + 3, ch_name, 9, "end", bold=True)
        line(547, y_ch, 760, y_ch)
        # Per-channel pull-up resistor to +3.3V sensor rail
        line(x_rp, Y_3V3, x_rp, y_ch)
        dot(x_rp, Y_3V3)
        dot(x_rp, y_ch)
        resistor_v(x_rp, 185, rp_ref, rp_val, w=10, h=26)
        # 100nF anti-aliasing / charge-bucket capacitor to GND
        x_cap = 712
        dot(x_cap, y_ch)
        line(x_cap, y_ch, x_cap, y_ch + 44)
        cap_v(x_cap, y_ch + 22, c_ref, c_val, gap=5, plate=13)
        line(692, y_ch + 44, x_cap, y_ch + 44)
        dot(692, y_ch + 44)
        txt(755, y_ch - 4, str(pin_no), 9, "end")
        txt(766, y_ch + 3, ads_pin, 9, "start", bold=True)

    line(692, 329, 692, Y_GND)
    dot(692, Y_GND)

    Y_ADS_SDA = 310
    Y_ADS_SCL = 350
    txt(884, Y_ADS_SDA + 3, "SDA", 9, "end", bold=True)
    txt(896, Y_ADS_SDA - 4, "9", 9, "start")
    txt(884, Y_ADS_SCL + 3, "SCL", 9, "end", bold=True)
    txt(896, Y_ADS_SCL - 4, "10", 9, "start")

    line(890, Y_ADS_SDA, 1040, Y_ADS_SDA)
    line(890, Y_ADS_SCL, 1040, Y_ADS_SCL)

    line(945, Y_3V3, 945, Y_ADS_SDA)
    dot(945, Y_3V3)
    dot(945, Y_ADS_SDA)
    resistor_v(945, 210, "R15", "4.7k")

    line(995, Y_3V3, 995, Y_ADS_SCL)
    dot(995, Y_3V3)
    dot(995, Y_ADS_SCL)
    resistor_v(995, 210, "R16", "4.7k")

    # ─── Bottom 4 Analog Sensors: MQ-2, MQ-3, MQ-8, MQ-135 ───────────────────
    mq_sensors = [
        ("U5 MQ-2", "Flammable/Smoke", 600, "R7", "10k", "R8", "15k", "C6", "100n", f"GPIO {pins['MQ2_PIN']} (ADC1_5)", str(pins["MQ2_PIN"])),
        ("U6 MQ-3", "Alcohol/Solvent", 760, "R9", "10k", "R10", "15k", "C7", "100n", f"GPIO {pins['MQ3_PIN']} / VP (ADC1_0)", str(pins["MQ3_PIN"])),
        ("U7 MQ-8", "Hydrogen (H2)", 920, "R11", "10k", "R12", "15k", "C8", "100n", f"GPIO {pins['MQ8_PIN']} (ADC1_6)", str(pins["MQ8_PIN"])),
        ("U8 MQ-135", "NH3/Benzene/Air", 1080, "R13", "10k", "R14", "15k", "C9", "100n", f"GPIO {pins['MQ135_PIN']} / VN (ADC1_3)", str(pins["MQ135_PIN"])),
    ]

    line(435, 272, 435, 1065)
    dot(435, 272)

    for u_name, sub_txt, y_mq, r1_ref, r1_val, r2_ref, r2_val, c_ref, c_val, esp_label, esp_pin in mq_sensors:
        rect(465, y_mq - 32, 105, 68, 1.8, "#fff")
        txt(517, y_mq - 12, u_name, 10, "middle", bold=True)
        txt(517, y_mq + 2, sub_txt, 8.5, "middle")
        txt(471, y_mq - 16, "VCC", 8.5, "start")
        txt(471, y_mq + 26, "GND", 8.5, "start")
        txt(564, y_mq + 3, "AOUT", 8.5, "end", bold=True)

        line(435, y_mq - 18, 465, y_mq - 18)
        if y_mq < 1080:
            dot(435, y_mq - 18)

        line(450, y_mq + 24, 465, y_mq + 24)
        dot(450, y_mq + 24)

        line(570, y_mq, 1040, y_mq)
        resistor_h(645, y_mq, r1_ref, r1_val)

        x_r2 = 730
        dot(x_r2, y_mq)
        line(x_r2, y_mq, x_r2, y_mq + 85)
        resistor_v(x_r2, y_mq + 42, r2_ref, r2_val)

        x_c = 815
        dot(x_c, y_mq)
        line(x_c, y_mq, x_c, y_mq + 85)
        cap_v(x_c, y_mq + 42, c_ref, c_val)

        line(700, y_mq + 85, x_c, y_mq + 85)
        dot(x_r2, y_mq + 85)
        if y_mq < 1080:
            dot(700, y_mq + 85)

    line(450, 624, 450, Y_GND)
    dot(450, Y_GND)
    line(700, 685, 700, Y_GND)
    dot(700, Y_GND)

    # ─── SECTION 3: Center IC1 ESP32-WROOM-32 (x = 1040..1260, y = 215..1160)
    rect(1040, 215, 220, 945, 2.2, "#fff")
    txt(1150, 248, "IC1 ESP32-WROOM-32", 13, "middle", bold=True)
    txt(1150, 266, "(38-Pin + IO Expansion)", 10, "middle")

    line(1150, Y_5V, 1150, 215)
    dot(1150, Y_5V)
    txt(1150, 230, "VIN (5V)", 10, "middle", bold=True)
    txt(1158, 209, "VIN", 9, "start")

    line(1110, Y_5V, 1110, 200)
    dot(1110, Y_5V)
    cap_v(1110, 165, "C10", "100n", label_side="left")
    line(1080, 200, 1110, 200)
    line(1080, 200, 1080, Y_GND)
    dot(1080, Y_GND)

    line(1150, 1160, 1150, Y_GND)
    dot(1150, Y_GND)
    txt(1150, 1150, "VSS / GND", 10, "middle", bold=True)
    txt(1158, 1173, "GND", 9, "start")

    txt(1033, Y_ADS_SDA - 4, str(pins["ADS_SDA_PIN"]), 10, "end", bold=True)
    txt(1048, Y_ADS_SDA + 4, f"GPIO {pins['ADS_SDA_PIN']} (I2C2_SDA)", 10, "start")
    txt(1033, Y_ADS_SCL - 4, str(pins["ADS_SCL_PIN"]), 10, "end", bold=True)
    txt(1048, Y_ADS_SCL + 4, f"GPIO {pins['ADS_SCL_PIN']} (I2C2_SCL)", 10, "start")

    for _, _, y_mq, _, _, _, _, _, _, esp_label, esp_pin in mq_sensors:
        txt(1033, y_mq - 4, esp_pin, 10, "end", bold=True)
        txt(1048, y_mq + 4, esp_label, 10, "start")

    # ─── SECTION 4: Right-Center Digital Sensors (CCS811, DHT22, PMS5003) ────
    Y_CCS_SDA = 290
    Y_CCS_SCL = 330
    txt(1267, Y_CCS_SDA - 4, str(pins["CCS_SDA_PIN"]), 10, "start", bold=True)
    txt(1252, Y_CCS_SDA + 4, f"(I2C1_SDA) GPIO {pins['CCS_SDA_PIN']}", 10, "end")
    txt(1267, Y_CCS_SCL - 4, str(pins["CCS_SCL_PIN"]), 10, "start", bold=True)
    txt(1252, Y_CCS_SCL + 4, f"(I2C1_SCL) GPIO {pins['CCS_SCL_PIN']}", 10, "end")

    line(1260, Y_CCS_SDA, 1450, Y_CCS_SDA)
    line(1260, Y_CCS_SCL, 1450, Y_CCS_SCL)

    line(1335, Y_3V3, 1335, Y_CCS_SDA)
    dot(1335, Y_3V3)
    dot(1335, Y_CCS_SDA)
    resistor_v(1335, 205, "R17", "4.7k")

    line(1385, Y_3V3, 1385, Y_CCS_SCL)
    dot(1385, Y_3V3)
    dot(1385, Y_CCS_SCL)
    resistor_v(1385, 205, "R18", "4.7k")

    rect(1450, 245, 135, 145, 1.8, "#fff")
    txt(1517, 268, "IC3 CCS811", 11, "middle", bold=True)
    txt(1517, 283, "TVOC / eCO2 (0x5B/0x5A)", 9, "middle")
    txt(1456, Y_CCS_SDA + 4, "SDA", 9, "start", bold=True)
    txt(1456, Y_CCS_SCL + 4, "SCL", 9, "start", bold=True)
    txt(1456, 368, "WAKE", 9, "start")
    txt(1517, 258, "VCC", 9, "middle")
    txt(1517, 383, "GND", 9, "middle")

    line(1517, Y_3V3, 1517, 245)
    dot(1517, Y_3V3)

    line(1450, 365, 1425, 365)
    line(1425, 365, 1425, 415)
    line(1517, 390, 1517, 415)
    line(1425, 415, 1517, 415)
    dot(1517, 415)
    line(1517, 415, 1517, Y_GND)
    dot(1517, Y_GND)

    # 4B) U9 DHT22 on GPIO 27
    Y_DHT = 505
    txt(1267, Y_DHT - 4, str(pins["DHT_PIN"]), 10, "start", bold=True)
    txt(1252, Y_DHT + 4, f"(DHT_DATA) GPIO {pins['DHT_PIN']}", 10, "end")
    line(1260, Y_DHT, 1450, Y_DHT)

    line(1360, Y_3V3, 1360, Y_DHT)
    dot(1360, Y_3V3)
    dot(1360, Y_DHT)
    resistor_v(1360, 445, "R19", "4.7k")

    rect(1450, 465, 135, 95, 1.8, "#fff")
    txt(1517, 488, "U9 DHT22", 11, "middle", bold=True)
    txt(1517, 502, "Temp & Humidity", 9, "middle")
    txt(1456, Y_DHT + 4, "DATA", 9, "start", bold=True)
    txt(1456, 482, "VCC (3.3V)", 9, "start")
    txt(1456, 548, "GND", 9, "start")

    line(1360, 400, 1450, 400)
    dot(1360, 400)
    line(1450, 400, 1450, 478)
    line(1450, 545, 1517, 545)
    dot(1517, 545)

    # 4C) U10 PMS5003 on UART2
    Y_PMS_SET = 640
    Y_PMS_RX = 680
    Y_PMS_TX = 720
    txt(1267, Y_PMS_SET - 4, str(pins["PMS_SET_PIN"]), 10, "start", bold=True)
    txt(1252, Y_PMS_SET + 4, f"(PMS_SET) GPIO {pins['PMS_SET_PIN']}", 10, "end")
    txt(1267, Y_PMS_RX - 4, str(pins["PMS_TX"]), 10, "start", bold=True)
    txt(1252, Y_PMS_RX + 4, f"(UART2_TX) GPIO {pins['PMS_TX']}", 10, "end")
    txt(1267, Y_PMS_TX - 4, str(pins["PMS_RX"]), 10, "start", bold=True)
    txt(1252, Y_PMS_TX + 4, f"(UART2_RX) GPIO {pins['PMS_RX']}", 10, "end")

    line(1260, Y_PMS_SET, 1450, Y_PMS_SET)
    line(1260, Y_PMS_RX, 1450, Y_PMS_RX)
    line(1260, Y_PMS_TX, 1450, Y_PMS_TX)

    rect(1450, 600, 150, 165, 1.8, "#fff")
    txt(1525, 623, "U10 PMS5003", 11, "middle", bold=True)
    txt(1525, 637, "Laser PM2.5 Sensor", 9, "middle")
    txt(1456, Y_PMS_SET + 4, "PIN3 SET", 9, "start")
    txt(1456, Y_PMS_RX + 4, "PIN4 RXD", 9, "start", bold=True)
    txt(1456, Y_PMS_TX + 4, "PIN5 TXD", 9, "start", bold=True)
    txt(1594, 625, "PIN1 VCC(5V)", 9, "end")
    txt(1594, 750, "PIN2 GND", 9, "end")

    line(1600, 622, 1625, 622)
    line(1625, Y_5V, 1625, 622)
    dot(1625, Y_5V)
    line(1600, 747, 1625, 747)
    line(1625, 747, 1625, Y_GND)
    dot(1625, Y_GND)

    # ─── SECTION 5: 3-Channel Active-LOW Opto Relay Control & 3x 5V Fans ────
    relay_channels = [
        (str(pins["FAN_INTAKE"]), f"(FAN_INTAKE) GPIO {pins['FAN_INTAKE']}", 860, "R20", "1k", "OK1", "PC817", "K1A (IN1)", "VD2", "1N4148", "K1A-NO1", "M1", "Intake Fan (5V)", "Draws air into Sensor Box"),
        (str(pins["FAN_EXHAUST"]), f"(FAN_EXHAUST) GPIO {pins['FAN_EXHAUST']}", 1000, "R21", "1k", "OK2", "PC817", "K1B (IN2)", "VD3", "1N4148", "K1B-NO2", "M2", "Exhaust Fan (5V)", "Vents air from Sensor Box"),
        (str(pins["FAN_AUX"]), f"(FAN_AUX) GPIO {pins['FAN_AUX']}", 1140, "R22", "1k", "OK3", "PC817", "K2 (IN3)", "VD4", "1N4148", "K2-NO3", "M3", "Sample Chamber Fan (5V)", "Pushes sample -> Intake tube"),
    ]

    # Dashed enclosure for active-LOW opto-isolated Relay Modules
    rect(1330, 800, 445, 465, 1.4, "none", dash="6,4")
    txt(1340, 816, "OPTO RELAY MODULES (ACTIVE-LOW: LOW=ON, HIGH-Z INPUT=OFF)", 9.5, "start", bold=True)
    txt(1340, 1256, "Verify floating IN <=3.6V for 3.3V GPIO safety, or feed opto VCC from 3.3V (JD-VCC).", 8.5, "start")

    for pin_no, pin_lbl, y_rel, r_ref, r_val, opto_ref, opto_val, k_ref, d_ref, d_val, sw_lbl, m_ref, m_title, m_sub in relay_channels:
        txt(1267, y_rel - 4, pin_no, 10, "start", bold=True)
        txt(1252, y_rel + 4, pin_lbl, 10, "end", bold=True)

        # Active-LOW optocoupler input: GPIO sinks current through R and opto LED cathode to turn relay ON;
        # High-Z INPUT opens cathode path to guarantee relay OFF with zero 5V->3.3V leakage.
        line(1260, y_rel, 1452, y_rel)
        resistor_h(1378, y_rel, r_ref, r_val)

        # Optocoupler block (LED on left tied to +5V/opto-VCC anode, phototransistor on right driving coil)
        cx_q, cy_q = 1478, y_rel
        rect(cx_q - 26, cy_q - 22, 54, 44, 1.6, "#fff")
        # LED symbol (pointing down/right: anode up to +5V opto rail, cathode to GPIO IN)
        line(cx_q - 14, cy_q - 22, cx_q - 14, cy_q - 10, 1.4)
        poly([(cx_q - 20, cy_q - 10), (cx_q - 8, cy_q - 10), (cx_q - 14, cy_q + 2), (cx_q - 20, cy_q - 10)], 1.4, "#fff")
        line(cx_q - 20, cy_q + 2, cx_q - 8, cy_q + 2, 1.7)
        line(cx_q - 14, cy_q + 2, cx_q - 14, cy_q, 1.4)
        line(cx_q - 26, cy_q, cx_q - 14, cy_q, 1.4)
        # Optical coupling arrows
        line(cx_q - 5, cy_q - 6, cx_q + 3, cy_q - 3, 1.1)
        line(cx_q - 5, cy_q + 1, cx_q + 3, cy_q + 4, 1.1)
        # Phototransistor inside optocoupler driving coil low-side
        line(cx_q + 8, cy_q - 11, cx_q + 8, cy_q + 11, 2.0)
        line(cx_q + 8, cy_q - 5, cx_q + 18, cy_q - 14, 1.5)
        line(cx_q + 8, cy_q + 5, cx_q + 18, cy_q + 14, 1.5)
        poly([(cx_q + 13, cy_q + 13), (cx_q + 18, cy_q + 14), (cx_q + 16, cy_q + 8)], 1.3, "#111")
        txt(cx_q - 22, cy_q + 33, f"{opto_ref} {opto_val} (LOW=ON)", 8.5, "middle")

        # Opto LED anode up to relay +5V / opto VCC rail at y_top_k
        y_top_k = y_rel - 48
        line(cx_q - 14, cy_q - 22, cx_q - 14, y_top_k)
        dot(cx_q - 14, y_top_k)

        # Phototransistor emitter down to local GND rail at y_rel + 48
        x_coil = cx_q + 18
        line(x_coil, cy_q + 14, x_coil, y_rel + 48)
        line(x_coil, y_rel + 48, 1680, y_rel + 48)
        dot(1680, y_rel + 48)

        # Collector up to Relay Coil K and Flyback Diode VD (connected to +5V feeder at y_top_k)
        line(x_coil, cy_q - 14, x_coil, y_top_k)

        rect(x_coil - 11, y_rel - 40, 22, 22, 1.6, "#fff")
        line(x_coil - 11, y_rel - 18, x_coil + 11, y_rel - 40, 1.3)
        txt(x_coil - 15, y_rel - 26, k_ref, 9.5, "end", bold=True)

        x_d = x_coil + 45
        line(x_coil, cy_q - 15, x_d, cy_q - 15)
        dot(x_coil, cy_q - 15)
        line(x_d, cy_q - 15, x_d, y_top_k)
        dot(x_d, y_top_k)
        diode_v_up(x_d, y_rel - 29, d_ref, d_val)

        # +5V feeder horizontal segment at y_top_k from opto LED anode across coil to x=1735
        line(cx_q - 14, y_top_k, 1735, y_top_k)
        dot(x_coil, y_top_k)
        dot(1735, y_top_k)

        line(x_d + 25, y_rel - 29, 1720, y_rel - 29, 1.1, dash="3,3")

        line(1735, y_top_k, 1735, y_rel - 40)
        switch_v_no(1735, y_rel - 40, y_rel - 12, sw_lbl)
        line(1735, y_rel - 12, 1900, y_rel - 12)

        line(1900, y_rel - 12, 1900, y_rel + 48)
        circle(1900, y_rel + 18, 19, 1.8, "#fff")
        txt(1900, y_rel + 23, "M", 13, "middle", bold=True)
        txt(1875, y_rel + 4, "+", 11, "end", bold=True)
        txt(1875, y_rel + 38, "-", 11, "end", bold=True)
        txt(1926, y_rel + 14, f"{m_ref}: {m_title}", 10.5, "start", bold=True)
        txt(1926, y_rel + 29, m_sub, 9.5, "start")

        line(1680, y_rel + 48, 1900, y_rel + 48)

    line(1735, Y_5V, 1735, 1100)
    dot(1735, Y_5V)

    line(1680, 908, 1680, Y_GND)
    dot(1680, Y_GND)

    poly([(2135, 1155), (2175, 1155), (2175, 875), (2105, 875)], 1.5, "none", dash="5,3")
    poly([(2113, 871), (2103, 875), (2113, 879)], 1.5, "#111")
    txt(2168, 1015, "Sample Tube -> Intake", 10, "end", bold=True)

    rect(15, 10, W - 30, H - 20, 2.0, "none")

    svg_content = (
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}">\n'
        f'  <rect width="{W}" height="{H}" fill="#ffffff"/>\n  '
        + "\n  ".join(el)
        + "\n</svg>\n"
    )
    return svg_content, len(el)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--check",
        action="store_true",
        help="Render to a temp dir and fail if committed SVG differs.",
    )
    args = parser.parse_args(argv)

    svg_content, count = build_svg()
    rc = write_or_check(OUT_DIR, {SVG_NAME: svg_content}, args.check)
    if rc == 0:
        verb = "Verified" if args.check else "Generated"
        print(f"{verb} {OUT_DIR / SVG_NAME} ({count} elements; {len(CURRENT_WROOM32_PINS)} firmware pins verified)")
    return rc


if __name__ == "__main__":
    raise SystemExit(main())
