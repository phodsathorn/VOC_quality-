"""Generate a classic black-and-white IEC/IEEE full-wired electrical schematic diagram (SVG).
Style matches traditional textbook/CAD schematics: crisp black lines on white background,
standard IEC resistor rectangles, capacitor parallel plates, diode triangles, switch/contact symbols,
IC blocks with pin numbers, continuous power/ground rails, and junction dots at every T-intersection.
"""
from pathlib import Path
from xml.sax.saxutils import escape

OUT_DIR = Path(__file__).resolve().parent
SVG_PATH = OUT_DIR / "VOC_WROOM32_IEC_Circuit_Diagram.svg"

W, H = 2200, 1380
el = []


def line(x1, y1, x2, y2, w=1.6, dash=None):
    d = f' stroke-dasharray="{dash}"' if dash else ''
    el.append(f'<line x1="{x1}" y1="{y1}" x2="{x2}" y2="{y2}" stroke="#111" stroke-width="{w}" stroke-linecap="square"{d}/>')


def poly(pts, w=1.6, fill="none", dash=None):
    p = " ".join(f"{x},{y}" for x, y in pts)
    d = f' stroke-dasharray="{dash}"' if dash else ''
    el.append(f'<polyline points="{p}" stroke="#111" stroke-width="{w}" fill="{fill}" stroke-linejoin="miter" stroke-linecap="square"{d}/>')


def rect(x, y, w, h, sw=1.8, fill="#fff", dash=None):
    d = f' stroke-dasharray="{dash}"' if dash else ''
    el.append(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" stroke="#111" stroke-width="{sw}" fill="{fill}"{d}/>')


def circle(cx, cy, r, sw=1.6, fill="#fff"):
    el.append(f'<circle cx="{cx}" cy="{cy}" r="{r}" stroke="#111" stroke-width="{sw}" fill="{fill}"/>')


def dot(x, y):
    el.append(f'<circle cx="{x}" cy="{y}" r="3.4" fill="#111"/>')


def txt(x, y, s, size=11, anchor="start", bold=False):
    fw = ' font-weight="bold"' if bold else ''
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


# ─── Title & Main Rails ──────────────────────────────────────────────────────
txt(40, 32, "CIRCUIT DIAGRAM — ESP32-WROOM-32U VOC / E-NOSE EXPERIMENTAL SYSTEM (WITH 3-FAN RELAY CONTROL)", 15, "start", bold=True)
txt(40, 50, "Standard IEC Schematic: 7x Voltage Dividers (10k/15k on all 5V AOUTs), Dual Hardware I2C Buses (CCS811 + ADS1115), PMS5003 UART2, DHT22, 3x 5V DC Fans (GPIO 25, 26, 4)", 11, "start")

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

# ─── SECTION 1: Power Supply (Left: x = 50..410) ─────────────────────────────
# Battery BT1 + BMS 2S
X_BAT = 50
line(X_BAT, 220, X_BAT, Y_GND)
battery_v(X_BAT, 360, 460, "BT1", "18650 x2 (7.4V)")
rect(X_BAT - 28, 250, 56, 46, 1.6, "#fff")
txt(X_BAT, 270, "BMS 2S", 10, "middle", bold=True)
txt(X_BAT, 284, "3A Prot.", 9, "middle")

# Top feed from BMS -> VD1 (1N5822) -> S1 (Switch) -> node X=215
line(X_BAT, 220, 215, 220)
diode_h(110, 220, "VD1", "1N5822", dir_right=True)
switch_h(155, 220, 195, "S1", "MAIN SW")
dot(215, 220)

# Branch 1: Buck #1 (LM2596 5.0V) at y=220
rect(235, 195, 78, 50, 1.8, "#fff")
txt(274, 216, "U2 LM2596", 10, "middle", bold=True)
txt(274, 231, "BUCK 5.0V", 10, "middle")
txt(240, 208, "IN", 8, "start")
txt(308, 208, "OUT", 8, "end")
txt(274, 242, "GND", 8, "middle")
line(215, 220, 235, 220)
line(274, 245, 274, Y_GND)
dot(274, Y_GND)

# Output of U2 -> Fuse FU1 (3A) -> up to +5V RAIL at x=330
line(313, 220, 385, 220)
fuse_h(348, 220, "FU1", "3A")
line(385, 220, 385, Y_5V)
dot(385, Y_5V)

# Filter Capacitor C1 (100u/10V) on +5V rail at x=330
line(330, Y_5V, 330, 360)
cap_v(330, 310, "C1", "100u/10V")
line(330, 360, 330, Y_GND)
dot(330, Y_5V)
dot(330, Y_GND)

# Branch 2: Buck #2 / LDO (3.3V) at y=430
line(215, 220, 215, 430)
line(215, 430, 235, 430)
rect(235, 405, 78, 50, 1.8, "#fff")
txt(274, 426, "U3 LM2596", 10, "middle", bold=True)
txt(274, 441, "REG 3.3V", 10, "middle")
txt(240, 418, "IN", 8, "start")
txt(308, 418, "OUT", 8, "end")
txt(274, 452, "GND", 8, "middle")
line(274, 455, 274, Y_GND)

# Output of U3 -> up to +3.3V RAIL at x=390
line(313, 430, 390, 430)
line(390, 430, 390, Y_3V3)
dot(390, Y_3V3)

# Filter Capacitor C2 (100u/10V) on +3.3V rail at x=390
line(390, 430, 390, Y_GND)
dot(390, 430)
cap_v(390, 510, "C2", "100u/10V")
dot(390, Y_GND)

# ─── SECTION 2: 7x 5V Analog Sensors + Voltage Dividers (10k / 15k) ──────────
# Top 3 channels: MiCS-6814 (CO, NO2, NH3) -> IC2 ADS1115 (A0, A1, A2)
# Bottom 4 channels: MQ-2, MQ-3, MQ-8, MQ-135 -> IC1 ESP32 (GPIO 33, 36, 34, 39)

# Draw MiCS-6814 3-channel block on x=455..545, y=210..450
rect(455, 215, 92, 230, 1.8, "#fff")
txt(501, 238, "U4 MiCS-6814", 10, "middle", bold=True)
txt(501, 252, "(5V MEMS Gas)", 9, "middle")
txt(462, 275, "VCC", 9, "start")
txt(462, 435, "GND", 9, "start")

# Connect MiCS-6814 VCC to +5V rail and GND to GND bus
line(435, Y_5V, 435, 272)
line(435, 272, 455, 272)
dot(435, Y_5V)
line(435, 432, 455, 432)
line(435, 432, 435, Y_GND)
dot(435, Y_GND)

mics_channels = [
    ("CO",  285, "R1", "10k", "R2", "15k", "C3", "100n", "A0", 2),
    ("NO2", 345, "R3", "10k", "R4", "15k", "C4", "100n", "A1", 3),
    ("NH3", 405, "R5", "10k", "R6", "15k", "C5", "100n", "A2", 4),
]

# IC2 ADS1115 Box at x=760..890, y=215..455
rect(760, 215, 130, 240, 1.8, "#fff")
txt(825, 238, "IC2 ADS1115", 11, "middle", bold=True)
txt(825, 253, "16-Bit I2C ADC", 9, "middle")
txt(825, 266, "(Addr: 0x48)", 9, "middle")

# ADS1115 VDD (pin 8) to +3.3V Rail
line(825, Y_3V3, 825, 215)
dot(825, Y_3V3)
txt(825, 228, "VDD", 9, "middle")
txt(833, 210, "8", 9, "start")

# ADS1115 VSS/GND (pin 3), ADDR (pin 1), A3 (pin 7) to GND
line(805, 455, 805, 495)
line(845, 455, 845, 495)
line(760, 438, 735, 438)
line(735, 438, 735, 495)
line(735, 495, 845, 495)
dot(805, 495)
line(805, 495, 805, Y_GND)
dot(805, Y_GND)
txt(805, 448, "GND", 9, "middle")
txt(845, 448, "ADDR", 9, "middle")
txt(766, 441, "A3", 9, "start")

for ch_name, y_ch, r1_ref, r1_val, r2_ref, r2_val, c_ref, c_val, ads_pin, pin_no in mics_channels:
    txt(541, y_ch + 3, ch_name, 9, "end", bold=True)
    # Wire from MiCS output through R1 (10k) to ADS1115 A0/A1/A2
    line(547, y_ch, 760, y_ch)
    resistor_h(595, y_ch, r1_ref, r1_val)
    # Tap at x=655 for R2 (15k) to local GND return bus x=630
    x_tap = 655
    dot(x_tap, y_ch)
    line(x_tap, y_ch, x_tap, y_ch + 48)
    resistor_v(x_tap, y_ch + 25, r2_ref, r2_val, w=10, h=26)
    line(632, y_ch + 48, x_tap, y_ch + 48)
    dot(632, y_ch + 48)
    # Tap at x=710 for filter capacitor C (100n)
    x_cap = 710
    dot(x_cap, y_ch)
    line(x_cap, y_ch, x_cap, y_ch + 48)
    cap_v(x_cap, y_ch + 25, c_ref, c_val, gap=5, plate=13)
    line(x_tap, y_ch + 48, x_cap, y_ch + 48)
    txt(755, y_ch - 4, str(pin_no), 9, "end")
    txt(766, y_ch + 3, ads_pin, 9, "start", bold=True)

# Vertical GND return line for MiCS dividers at x=632
line(632, 333, 632, Y_GND)
dot(632, Y_GND)

# ADS1115 I2C Bus #2 (SDA pin 9, SCL pin 10) going right to IC1 ESP32 (GPIO 32, GPIO 13)
Y_ADS_SDA = 310
Y_ADS_SCL = 350
txt(884, Y_ADS_SDA + 3, "SDA", 9, "end", bold=True)
txt(896, Y_ADS_SDA - 4, "9", 9, "start")
txt(884, Y_ADS_SCL + 3, "SCL", 9, "end", bold=True)
txt(896, Y_ADS_SCL - 4, "10", 9, "start")

line(890, Y_ADS_SDA, 1040, Y_ADS_SDA)
line(890, Y_ADS_SCL, 1040, Y_ADS_SCL)

# Pull-up resistors R15, R16 (4.7k) on I2C Bus #2 to +3.3V RAIL
line(945, Y_3V3, 945, Y_ADS_SDA)
dot(945, Y_3V3)
dot(945, Y_ADS_SDA)
resistor_v(945, 210, "R15", "4.7k")

line(995, Y_3V3, 995, Y_ADS_SCL)
dot(995, Y_3V3)
dot(995, Y_ADS_SCL)
resistor_v(995, 210, "R16", "4.7k")

# ─── Bottom 4 Analog Sensors: MQ-2, MQ-3, MQ-8, MQ-135 (y = 570..1180) ───────
mq_sensors = [
    ("U5 MQ-2",   "Flammable/Smoke", 600,  "R7",  "10k", "R8",  "15k", "C6", "100n", "GPIO 33 (ADC1_5)", "33"),
    ("U6 MQ-3",   "Alcohol/Solvent", 760,  "R9",  "10k", "R10", "15k", "C7", "100n", "GPIO 36 / VP (ADC1_0)", "36"),
    ("U7 MQ-8",   "Hydrogen (H2)",   920,  "R11", "10k", "R12", "15k", "C8", "100n", "GPIO 34 (ADC1_6)", "34"),
    ("U8 MQ-135", "NH3/Benzene/Air", 1080, "R13", "10k", "R14", "15k", "C9", "100n", "GPIO 39 / VN (ADC1_3)", "39"),
]

# Shared +5V feeder at x=435 and GND return at x=450 for MQ modules
line(435, 272, 435, 1065)
dot(435, 272)

for u_name, sub_txt, y_mq, r1_ref, r1_val, r2_ref, r2_val, c_ref, c_val, esp_label, esp_pin in mq_sensors:
    rect(465, y_mq - 32, 105, 68, 1.8, "#fff")
    txt(517, y_mq - 12, u_name, 10, "middle", bold=True)
    txt(517, y_mq + 2, sub_txt, 8.5, "middle")
    txt(471, y_mq - 16, "VCC", 8.5, "start")
    txt(471, y_mq + 26, "GND", 8.5, "start")
    txt(564, y_mq + 3, "AOUT", 8.5, "end", bold=True)

    # Connect VCC to x=435 (+5V feeder)
    line(435, y_mq - 18, 465, y_mq - 18)
    if y_mq < 1080:
        dot(435, y_mq - 18)

    # Connect GND to x=450 (GND feeder)
    line(450, y_mq + 24, 465, y_mq + 24)
    dot(450, y_mq + 24)

    # Wire from AOUT (570, y_mq) right to IC1 ESP32 (1040, y_mq)
    line(570, y_mq, 1040, y_mq)
    resistor_h(645, y_mq, r1_ref, r1_val)

    # Tap at x=730 for R2 (15k) down to y_mq + 85
    x_r2 = 730
    dot(x_r2, y_mq)
    line(x_r2, y_mq, x_r2, y_mq + 85)
    resistor_v(x_r2, y_mq + 42, r2_ref, r2_val)

    # Tap at x=815 for C (100n) down to y_mq + 85
    x_c = 815
    dot(x_c, y_mq)
    line(x_c, y_mq, x_c, y_mq + 85)
    cap_v(x_c, y_mq + 42, c_ref, c_val)

    # Connect R2 and C bottoms to vertical GND bus at x=700
    line(700, y_mq + 85, x_c, y_mq + 85)
    dot(x_r2, y_mq + 85)
    if y_mq < 1080:
        dot(700, y_mq + 85)

line(450, 624, 450, Y_GND)
dot(450, Y_GND)
line(700, 685, 700, Y_GND)
dot(700, Y_GND)

# ─── SECTION 3: Center IC1 ESP32-WROOM-32U (x = 1040..1260, y = 215..1160) ───
rect(1040, 215, 220, 945, 2.2, "#fff")
txt(1150, 248, "IC1 ESP32-WROOM-32U", 13, "middle", bold=True)
txt(1150, 266, "(38-Pin + IO Expansion)", 10, "middle")

# ESP32 Power (VIN 5V at top, GND at bottom)
line(1150, Y_5V, 1150, 215)
dot(1150, Y_5V)
txt(1150, 230, "VIN (5V)", 10, "middle", bold=True)
txt(1158, 209, "VIN", 9, "start")

# Decoupling cap C10 (100n) on ESP32 VIN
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

# Left side pins on IC1 ESP32:
# I2C Bus #2 (GPIO 32 = SDA2, GPIO 13 = SCL2)
txt(1033, Y_ADS_SDA - 4, "32", 10, "end", bold=True)
txt(1048, Y_ADS_SDA + 4, "GPIO 32 (I2C2_SDA)", 10, "start")
txt(1033, Y_ADS_SCL - 4, "13", 10, "end", bold=True)
txt(1048, Y_ADS_SCL + 4, "GPIO 13 (I2C2_SCL)", 10, "start")

# ADC1 pins on left side of IC1 ESP32
for _, _, y_mq, _, _, _, _, _, _, esp_label, esp_pin in mq_sensors:
    txt(1033, y_mq - 4, esp_pin, 10, "end", bold=True)
    txt(1048, y_mq + 4, esp_label, 10, "start")

# ─── SECTION 4: Right-Center Digital Sensors (CCS811, DHT22, PMS5003) ────────
# 4A) IC3 CCS811 on I2C Bus #1 (GPIO 21 = SDA1, GPIO 22 = SCL1) at y = 260..390
Y_CCS_SDA = 290
Y_CCS_SCL = 330
txt(1267, Y_CCS_SDA - 4, "21", 10, "start", bold=True)
txt(1252, Y_CCS_SDA + 4, "(I2C1_SDA) GPIO 21", 10, "end")
txt(1267, Y_CCS_SCL - 4, "22", 10, "start", bold=True)
txt(1252, Y_CCS_SCL + 4, "(I2C1_SCL) GPIO 22", 10, "end")

line(1260, Y_CCS_SDA, 1450, Y_CCS_SDA)
line(1260, Y_CCS_SCL, 1450, Y_CCS_SCL)

# Pull-ups R17, R18 (4.7k) on I2C Bus #1 to +3.3V RAIL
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
txt(1517, 283, "TVOC / eCO2 (0x5A)", 9, "middle")
txt(1456, Y_CCS_SDA + 4, "SDA", 9, "start", bold=True)
txt(1456, Y_CCS_SCL + 4, "SCL", 9, "start", bold=True)
txt(1456, 368, "WAKE", 9, "start")
txt(1517, 258, "VCC", 9, "middle")
txt(1517, 383, "GND", 9, "middle")

# CCS811 VCC to +3.3V Rail
line(1517, Y_3V3, 1517, 245)
dot(1517, Y_3V3)

# CCS811 WAKE and GND to GND
line(1450, 365, 1425, 365)
line(1425, 365, 1425, 415)
line(1517, 390, 1517, 415)
line(1425, 415, 1517, 415)
dot(1517, 415)
line(1517, 415, 1517, Y_GND)
dot(1517, Y_GND)

# 4B) U9 DHT22 on GPIO 27 (y = 500)
Y_DHT = 505
txt(1267, Y_DHT - 4, "27", 10, "start", bold=True)
txt(1252, Y_DHT + 4, "(DHT_DATA) GPIO 27", 10, "end")
line(1260, Y_DHT, 1450, Y_DHT)

# Pull-up R19 (4.7k) from +3.3V rail (via local 3.3V drop line at x=1360) to DHT DATA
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

# DHT22 VCC tied to 3.3V line at x=1360 above R19
line(1360, 400, 1450, 400)
dot(1360, 400)
line(1450, 400, 1450, 478)
# DHT22 GND tied to vertical GND line at x=1517
line(1450, 545, 1517, 545)
dot(1517, 545)

# 4C) U10 PMS5003 on UART2 (GPIO 16 = RX2, GPIO 17 = TX2, GPIO 23 = SET) at y = 620..760
Y_PMS_SET = 640
Y_PMS_RX = 680
Y_PMS_TX = 720
txt(1267, Y_PMS_SET - 4, "23", 10, "start", bold=True)
txt(1252, Y_PMS_SET + 4, "(PMS_SET) GPIO 23", 10, "end")
txt(1267, Y_PMS_RX - 4, "17", 10, "start", bold=True)
txt(1252, Y_PMS_RX + 4, "(UART2_TX) GPIO 17", 10, "end")
txt(1267, Y_PMS_TX - 4, "16", 10, "start", bold=True)
txt(1252, Y_PMS_TX + 4, "(UART2_RX) GPIO 16", 10, "end")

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

# PMS5003 PIN1 VCC to +5V RAIL at x=1625
line(1600, 622, 1625, 622)
line(1625, Y_5V, 1625, 622)
dot(1625, Y_5V)
# PMS5003 PIN2 GND to GND bus at x=1517
line(1600, 747, 1625, 747)
line(1625, 747, 1625, Y_GND)
dot(1625, Y_GND)

# ─── SECTION 5: 3-Channel Relay Control & 3x 5V Fan Motors (y = 830..1240) ───
# GPIO 25 -> Relay K1A (Intake Fan M1)
# GPIO 26 -> Relay K1B (Exhaust Fan M2)
# GPIO 4  -> Relay K2  (Sample Chamber Fan M3 -> Intake Duct)

relay_channels = [
    ("25", "(FAN_INTAKE) GPIO 25",  860,  "R20", "1k", "V1", "8050", "K1A (IN1)", "VD2", "1N4148", "K1A-NO1", "M1", "Intake Fan (5V)",         "Draws air into Sensor Box"),
    ("26", "(FAN_EXHAUST) GPIO 26", 1000, "R21", "1k", "V2", "8050", "K1B (IN2)", "VD3", "1N4148", "K1B-NO2", "M2", "Exhaust Fan (5V)",        "Vents air from Sensor Box"),
    ("4",  "(FAN_SAMPLE) GPIO 4",   1140, "R22", "1k", "V3", "8050", "K2 (IN3)",  "VD4", "1N4148", "K2-NO3",  "M3", "Sample Chamber Fan (5V)", "Pushes sample -> Intake tube"),
]

# Dashed enclosure for Relay Modules K1 (2-CH) + K2 (1-CH)
rect(1330, 800, 445, 455, 1.4, "none", dash="6,4")
txt(1342, 818, "RELAY MODULES: K1 (2-CH 2PH6391A: IN1, IN2) + K2 (1-CH: IN3 ON GPIO 4)", 10, "start", bold=True)

for pin_no, pin_lbl, y_rel, r_ref, r_val, q_ref, q_val, k_ref, d_ref, d_val, sw_lbl, m_ref, m_title, m_sub in relay_channels:
    # ESP32 Output Pin
    txt(1267, y_rel - 4, pin_no, 10, "start", bold=True)
    txt(1252, y_rel + 4, pin_lbl, 10, "end", bold=True)

    # Wire from ESP32 pin through base resistor R (1k) to NPN driver transistor V (inside relay module)
    line(1260, y_rel, 1465, y_rel)
    resistor_h(1380, y_rel, r_ref, r_val)

    # NPN Transistor symbol inside circle at (1485, y_rel)
    cx_q, cy_q = 1485, y_rel
    circle(cx_q, cy_q, 18, 1.6, "#fff")
    line(cx_q - 7, cy_q - 11, cx_q - 7, cy_q + 11, 2.2)
    line(cx_q - 20, cy_q, cx_q - 7, cy_q, 1.6)
    line(cx_q - 7, cy_q - 5, cx_q + 8, cy_q - 14, 1.6)
    line(cx_q - 7, cy_q + 5, cx_q + 8, cy_q + 14, 1.6)
    # NPN emitter arrow
    poly([(cx_q + 2, cy_q + 13), (cx_q + 8, cy_q + 14), (cx_q + 6, cy_q + 8)], 1.4, "#111")
    txt(cx_q - 22, cy_q + 26, f"{q_ref} {q_val}", 9.5, "middle")

    # Emitter down to local GND rail at y_rel + 48
    line(cx_q + 8, cy_q + 14, cx_q + 8, y_rel + 48)
    line(cx_q + 8, y_rel + 48, 1680, y_rel + 48)
    dot(1680, y_rel + 48)

    # Collector up to Relay Coil K and Flyback Diode VD (connected to +5V feeder at y_rel - 45)
    x_coil = cx_q + 8
    y_top_k = y_rel - 48
    line(x_coil, cy_q - 14, x_coil, y_top_k)

    # IEC Relay Coil symbol (rectangle with diagonal line) on vertical branch x_coil
    rect(x_coil - 11, y_rel - 40, 22, 22, 1.6, "#fff")
    line(x_coil - 11, y_rel - 18, x_coil + 11, y_rel - 40, 1.3)
    txt(x_coil - 15, y_rel - 26, k_ref, 9.5, "end", bold=True)

    # Flyback diode in parallel with relay coil at x_d = x_coil + 45
    x_d = x_coil + 45
    line(x_coil, cy_q - 15, x_d, cy_q - 15)
    dot(x_coil, cy_q - 15)
    line(x_d, cy_q - 15, x_d, y_top_k)
    dot(x_d, y_top_k)
    diode_v_up(x_d, y_rel - 29, d_ref, d_val)

    # +5V feeder horizontal segment at y_top_k from x=1735 (5V drop line)
    line(x_coil, y_top_k, 1735, y_top_k)
    dot(1735, y_top_k)

    # Mechanical coupling dashed line from coil to NO Contact at x=1735
    line(x_d + 25, y_rel - 29, 1720, y_rel - 29, 1.1, dash="3,3")

    # Relay COM connected to +5V drop line at x=1735, switching through NO contact to Fan Motor M at x=1900
    line(1735, y_top_k, 1735, y_rel - 40)
    switch_v_no(1735, y_rel - 40, y_rel - 12, sw_lbl)
    line(1735, y_rel - 12, 1900, y_rel - 12)

    # Fan Motor symbol (circle with 'M') at (1900, y_rel + 15)
    line(1900, y_rel - 12, 1900, y_rel + 48)
    circle(1900, y_rel + 18, 19, 1.8, "#fff")
    txt(1900, y_rel + 23, "M", 13, "middle", bold=True)
    txt(1875, y_rel + 4, "+", 11, "end", bold=True)
    txt(1875, y_rel + 38, "-", 11, "end", bold=True)
    txt(1926, y_rel + 14, f"{m_ref}: {m_title}", 10.5, "start", bold=True)
    txt(1926, y_rel + 29, m_sub, 9.5, "start")

    # Fan (-) return to vertical GND bus at x=1680
    line(1680, y_rel + 48, 1900, y_rel + 48)

# Vertical +5V drop line for Relay VCC & COM1..3 at x=1735
line(1735, Y_5V, 1735, 1100)
dot(1735, Y_5V)

# Vertical GND bus for Relays & Fans at x=1680
line(1680, 908, 1680, Y_GND)
dot(1680, Y_GND)

# Dashed pneumatic duct arrow showing M3 (Sample Chamber Fan) feeding M1 (Intake Fan)
poly([(2135, 1155), (2175, 1155), (2175, 875), (2105, 875)], 1.5, "none", dash="5,3")
poly([(2113, 871), (2103, 875), (2113, 879)], 1.5, "#111")
txt(2168, 1015, "Sample Tube -> Intake", 10, "end", bold=True)

# Outer schematic frame border
rect(15, 10, W - 30, H - 20, 2.0, "none")

svg_content = (
    f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}">\n'
    f'  <rect width="{W}" height="{H}" fill="#ffffff"/>\n  '
    + "\n  ".join(el)
    + "\n</svg>\n"
)

SVG_PATH.write_text(svg_content, encoding="utf-8")
print(f"Generated {SVG_PATH} ({len(el)} elements)")
