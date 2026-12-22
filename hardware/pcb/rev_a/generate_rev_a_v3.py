#!/usr/bin/env python3
"""Rev A v3 — 9x15 cm perfboard layout (SVG). Schematic: see schematic_v3.py.

Usage:  python3 generate_rev_a_v3.py [outdir]
Then:   rsvg-convert -o X.png X.svg   (for PNG previews)

All pin choices come from the JC8048W550C pin table (Guition / esp32.com /
Arduino forum thread "ESP32S3 JC8048W550 pinout question"). Connector pin
ORDER on P1-P4 must be checked against the board silkscreen before soldering.
"""
import sys
from pathlib import Path
from xml.sax.saxutils import escape

OUT = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).parent
FONT = "DejaVu Sans, Arial, sans-serif"
MONO = "DejaVu Sans Mono, Consolas, monospace"

NET = {  # net -> colour
    "+12V_P": "#8b1a1a", "+5V_SYS": "#d62828", "+5V_LOAD": "#f15a24",
    "+3V3_SENS": "#e09f00", "GND": "#111111", "SDA": "#1d4ed8", "SCL": "#7c3aed",
    "FAN_PWM": "#15803d", "ALARM": "#b45309", "ISO": "#6b7280",
}


class Svg:
    def __init__(self, w, h, bg="#ffffff"):
        self.w, self.h, self.items = w, h, []
        self.rect(0, 0, w, h, fill=bg, stroke="none")

    def add(self, s):
        self.items.append(s)

    def rect(self, x, y, w, h, fill="#fff", stroke="#333", sw=1.5, rx=6, dash=None, op=1):
        d = f' stroke-dasharray="{dash}"' if dash else ""
        self.add(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{rx}" fill="{fill}" '
                 f'stroke="{stroke}" stroke-width="{sw}" fill-opacity="{op}"{d}/>')

    def line(self, x1, y1, x2, y2, c="#333", sw=2, dash=None):
        d = f' stroke-dasharray="{dash}"' if dash else ""
        self.add(f'<line x1="{x1}" y1="{y1}" x2="{x2}" y2="{y2}" stroke="{c}" stroke-width="{sw}" stroke-linecap="round"{d}/>')

    def poly(self, pts, c="#333", sw=2, dash=None):
        d = f' stroke-dasharray="{dash}"' if dash else ""
        p = " ".join(f"{x},{y}" for x, y in pts)
        self.add(f'<polyline points="{p}" fill="none" stroke="{c}" stroke-width="{sw}" stroke-linejoin="round"{d}/>')

    def circle(self, x, y, r, fill="#000", stroke="none", sw=1):
        self.add(f'<circle cx="{x}" cy="{y}" r="{r}" fill="{fill}" stroke="{stroke}" stroke-width="{sw}"/>')

    def text(self, x, y, s, size=13, fill="#111", weight="normal", anchor="start", mono=False):
        f = MONO if mono else FONT
        self.add(f'<text x="{x}" y="{y}" font-family="{f}" font-size="{size}" fill="{fill}" '
                 f'font-weight="{weight}" text-anchor="{anchor}">{escape(s)}</text>')

    def arrow(self, x1, y1, x2, y2, c="#333", sw=2):
        self.line(x1, y1, x2, y2, c, sw)
        import math
        a = math.atan2(y2 - y1, x2 - x1)
        L = 9
        p1 = (x2 - L * math.cos(a - 0.4), y2 - L * math.sin(a - 0.4))
        p2 = (x2 - L * math.cos(a + 0.4), y2 - L * math.sin(a + 0.4))
        self.add(f'<polygon points="{x2},{y2} {p1[0]:.1f},{p1[1]:.1f} {p2[0]:.1f},{p2[1]:.1f}" fill="{c}"/>')

    def save(self, path):
        body = "\n".join(self.items)
        path.write_text(f'<svg xmlns="http://www.w3.org/2000/svg" width="{self.w}" height="{self.h}" '
                        f'viewBox="0 0 {self.w} {self.h}">\n{body}\n</svg>\n', encoding="utf-8")


def block(s, x, y, w, title, sub, lines, color, h=None, pin_net=None):
    """Titled box; each line may be (text, net) to colour a net tag."""
    lh = 17
    h = h or 46 + lh * len(lines) + 8
    s.rect(x, y, w, h, fill="#ffffff", stroke=color, sw=2)
    s.rect(x, y, w, 40, fill=color, stroke=color, sw=2, op=0.12)
    s.text(x + 10, y + 18, title, 14, color, "bold")
    s.text(x + 10, y + 34, sub, 11, "#555")
    for i, ln in enumerate(lines):
        t, net = (ln if isinstance(ln, tuple) else (ln, None))
        yy = y + 58 + i * lh
        if net:
            s.circle(x + 14, yy - 4, 4.5, NET.get(net, "#999"))
            s.text(x + 24, yy, t, 12, "#111", mono=True)
        else:
            s.text(x + 10, yy, t, 12, "#333", mono=True)
    return h


def zone(s, x, y, w, h, title, color):
    s.rect(x, y, w, h, fill=color, stroke=color, sw=1.5, op=0.06, rx=10)
    s.text(x + 12, y + 20, title, 13, color, "bold")


# --------------------------------------------------------------------------- schematic
def schematic():
    W, H = 1900, 1330
    s = Svg(W, H, "#f8fafc")
    s.rect(20, 16, W - 40, 62, fill="#0f172a", stroke="none", rx=10)
    s.text(40, 46, "VOC / E-Nose Rev A v3 — Electrical Schematic (JC8048W550C ESP32-S3 carrier board)", 22, "#fff", "bold")
    s.text(40, 68, "Net-label schematic · 12 V DC in · Mini560 5 V + 3.3 V · TCA9548A sensor mux on the touch I2C bus · "
                   "LR7843 fan PWM · PC817 isolated alarm out (AC load OFF-board)", 12, "#cbd5e1")

    # ---- Zone 1 power
    zone(s, 20, 92, 640, 520, "ZONE 1 · POWER ENTRY, REGULATION, CURRENT MONITOR", "#b91c1c")
    block(s, 36, 120, 190, "J1 DC IN", "2P screw terminal 5.08", [
        ("1: +12V_IN", "+12V_P"), ("2: GND", "GND"), "12 V / ≥2 A adapter", "never 220 VAC here"], "#8b1a1a")
    block(s, 244, 120, 190, "F1 + D1 + TVS1", "protection (to buy)", [
        "F1 2 A fuse / PTC", "D1 SS34 series Schottky", "  (reverse polarity)", "TVS1 SMBJ15A → GND",
        ("out: +12V_P", "+12V_P")], "#8b1a1a")
    block(s, 452, 120, 192, "C0 bulk", "at +12V_P", ["100 µF / 25 V", "+ 100 nF"], "#8b1a1a")
    s.arrow(226, 160, 244, 160, NET["+12V_P"], 3)
    s.arrow(434, 160, 452, 160, NET["+12V_P"], 3)

    block(s, 36, 290, 290, "U1 Mini560 → 5 V", "buck 5 A · input 7–20 V", [
        ("IN+  ← +12V_P", "+12V_P"), ("IN-  → GND", "GND"), ("OUT+ → +5V_SYS", "+5V_SYS"),
        ("OUT- → GND", "GND"), "C1 470 µF/16 V + 100 nF at OUT"], "#d62828")
    block(s, 344, 290, 300, "U2 Mini560 → 3.3 V", "buck 5 A · sensors only", [
        ("IN+  ← +12V_P", "+12V_P"), ("OUT+ → +3V3_SENS", "+3V3_SENS"), ("OUT- → GND", "GND"),
        "C2 100 µF/10 V + 100 nF at OUT", "NEVER tie to display 3V3 (P4)"], "#e09f00")
    block(s, 36, 455, 608, "U3 INA226 (0x40) — measures the LOAD branch only", "module shunt R100 = 0.1 Ω → full scale 0.82 A", [
        ("VIN+ ← +5V_SYS        VIN- → +5V_LOAD (SPS30 + fans)", "+5V_LOAD"),
        ("VCC ← +3V3_SENS   GND   SDA/SCL ← TCA CH5", "+3V3_SENS"),
        "Display is fed from +5V_SYS directly (NOT through the shunt).",
        "If fans + SPS30 > 0.8 A: swap shunt to R010 and set CAL in firmware."], "#7c2d12")

    # ---- Zone 2 display board
    zone(s, 676, 92, 600, 520, "ZONE 2 · JC8048W550C (ESP32-S3 N16R8, 5\" 800×480, GT911 touch)", "#1d4ed8")
    block(s, 692, 120, 568, "Connectors used (MX1.25 cable → Dupont → 2.54 header on carrier)",
          "pin order from Guition pin table — CHECK silkscreen + multimeter before power", [
              ("P1 (5V, GND, TX0, RX0)  → H1 : 5V ← +5V_SYS, GND", "+5V_SYS"),
              ("P3 (IO17, IO18, IO20, IO19) → H2 : IO19 = SDA, IO20 = SCL", "SDA"),
              ("P4 (GND, 3V3, IO17, IO18)   → H3 : GND, IO17 = FAN_PWM", "FAN_PWM"),
              ("P2 (IO19, IO11, IO12, IO13) → H4 : IO11 = ALARM, IO12/13 spare", "ALARM"),
          ], "#1d4ed8")
    block(s, 692, 290, 276, "Pins in use", "", [
        ("IO19 SDA  (shared GT911 0x5D)", "SDA"), ("IO20 SCL  (shared GT911)", "SCL"),
        ("IO17 FAN_PWM (LEDC ≤1 kHz)", "FAN_PWM"), ("IO11 ALARM (active-HIGH)", "ALARM"),
        "IO12, IO13 spare (P2)"], "#1d4ed8")
    block(s, 984, 290, 276, "DO NOT USE", "", [
        "IO18 = GT911 INT (R17 0 Ω)", "  driving it breaks touch", "IO35–37 octal PSRAM",
        "IO10–13 = TF card: leave", "  the micro-SD slot EMPTY", "3V3 on P4: not a supply"], "#991b1b")
    block(s, 692, 455, 568, "Bus notes", "", [
        "Board already has 4.7 kΩ pull-ups on IO19/IO20 → no extra upstream pull-ups.",
        "TCA9548A keeps long sensor cables OFF the touch bus (only 1 channel open).",
        "I2C 100 kHz (SPS30 max). Common GND: H1 + H3 GND pins.",
        "Firmware: fan output active-HIGH (fanRelayActiveLow = false)."], "#1d4ed8")

    # ---- Zone 3 outputs
    zone(s, 1292, 92, 588, 520, "ZONE 3 · FAN PWM + ISOLATED ALARM OUTPUT", "#15803d")
    block(s, 1308, 120, 556, "U5 LR7843 isolated MOSFET module (fan driver)", "input has its own PC817 → keep PWM ≤ 1 kHz", [
        ("PWM+ ← FAN_PWM (IO17)     PWM- ← GND (display GND)", "FAN_PWM"),
        "R3 10 kΩ FAN_PWM → GND  (fan OFF while ESP32 boots)",
        ("V+ / DC+ ← +5V_LOAD       DC- ← GND", "+5V_LOAD"),
        "OUT+ / OUT- → J21 FAN1, J22 FAN2 (parallel, chamber 2)",
        "D2, D3 1N5819 across each bare brushed fan (cathode to +)"], "#15803d")
    block(s, 1308, 290, 556, "U6 PC817 4CH isolation (CH1 used, CH2–4 spare)", "LED side = ESP32 · transistor side = external box", [
        ("IN1 ← ALARM (IO11) ; module G ← GND", "ALARM"),
        "R4 10 kΩ ALARM → GND (default OFF at boot/reset)",
        ("OUT1 / G2 → J30 (2P screw) — isolated, own supply", "ISO"),
        "8CH board: keep as spare (future outputs)"], "#b45309")
    block(s, 1308, 455, 556, "OFF-BOARD alarm box (never on the perfboard)", "rule: system ALERTS only — it does not switch factory fans", [
        "J30 → G3MB-202P SSR module input (its own 5 V supply)",
        "G3MB-202P = AC only, 2 A resistive: siren / beacon lamp",
        "AC side built in a separate enclosure with fuse + earth"], "#991b1b")
    s.arrow(1260, 345, 1308, 165, NET["FAN_PWM"], 2)
    s.arrow(1260, 362, 1308, 338, NET["ALARM"], 2)

    # ---- Zone 4 I2C mux + sensors
    zone(s, 20, 626, 1860, 380, "ZONE 4 · I2C MULTIPLEXER + SENSOR PORTS (2.54 mm male headers on carrier, sensors on cables in the PETG chamber)", "#1e3a8a")
    block(s, 36, 656, 330, "U4 TCA9548A (0x70)", "A0 A1 A2 → GND", [
        ("VIN ← +3V3_SENS   GND", "+3V3_SENS"), ("SDA ← H2 IO19", "SDA"), ("SCL ← H2 IO20", "SCL"),
        "RST → +3V3 (module pull-up)", "100 nF at VIN", "Each channel SDn/SCn → port below",
        "Pull-ups: modules usually carry", "10 kΩ; add 4.7 kΩ only where", "a channel has none (measure)."], "#1e3a8a")
    ports = [
        ("J10 · CH0", "SHT41-F", "0x44", "3V3·GND·SDA·SCL", "temp / RH reference"),
        ("J11 · CH1", "SCD41", "0x62", "3V3·GND·SDA·SCL", "CO2 · peak ~200 mA"),
        ("J12 · CH2", "SGP41", "0x59", "3V3·GND·SDA·SCL", "VOC/NOx index"),
        ("J13 · CH3", "BME690", "0x76/77", "3V3·GND·SDA·SCL", "gas R + heater"),
        ("J14 · CH4", "SPS30", "0x69", "5V·SDA·SCL·SEL·GND", "5 V power! SEL→GND"),
        ("J15 · CH5", "INA226", "0x40", "on-board wires", "load current"),
        ("J16 · CH6", "ADS1115", "0x48", "3V3·GND·SDA·SCL", "optional MiCS-6814"),
        ("J17 · CH7", "spare", "—", "3V3·GND·SDA·SCL", "future sensor"),
    ]
    x0, y0, cw, ch = 390, 656, 362, 160
    s.arrow(366, 735, 388, 735, "#1e3a8a", 3)
    s.arrow(366, 905, 388, 905, "#1e3a8a", 3)
    s.text(377, 725, "CH0-3", 9, "#1e3a8a", anchor="middle")
    s.text(377, 895, "CH4-7", 9, "#1e3a8a", anchor="middle")
    for i, (j, name, addr, pins, note) in enumerate(ports):
        cx = x0 + (i % 4) * (cw + 12)
        cy = y0 + (i // 4) * (ch + 10)
        col = "#d62828" if "SPS30" in name else ("#7c2d12" if "INA" in name else "#1e3a8a")
        s.rect(cx, cy, cw, ch, fill="#fff", stroke=col, sw=1.8)
        s.text(cx + 10, cy + 22, f"{j}  {name}", 15, col, "bold")
        s.text(cx + cw - 10, cy + 22, addr, 14, "#111", "bold", anchor="end", mono=True)
        s.text(cx + 10, cy + 46, pins, 12, "#333", mono=True)
        s.text(cx + 10, cy + 66, note, 12, "#555")
        if "SPS30" in name:
            s.text(cx + 10, cy + 92, "R1/R2 4.7 kΩ SD4/SC4 → +3V3_SENS", 12, "#111", mono=True)
            s.text(cx + 10, cy + 110, "(SPS30 has no pull-ups; 3.3 V logic", 11, "#555")
            s.text(cx + 10, cy + 126, " keeps the ESP32 pins safe)", 11, "#555")
            s.text(cx + 10, cy + 146, "cable: SPS30 ZHR-5 → Dupont", 11, "#555")
        elif "INA" in name:
            s.text(cx + 10, cy + 92, "SD5/SC5 wired on the perfboard", 12, "#111", mono=True)
        else:
            s.text(cx + 10, cy + 92, "VCC from +3V3_SENS (not 5 V)", 12, "#111", mono=True)
            s.text(cx + 10, cy + 110, "check module pin order before", 11, "#555")
            s.text(cx + 10, cy + 126, "crimping — it differs per vendor", 11, "#555")

    # ---- Zone 5 notes
    zone(s, 20, 1020, 1860, 290, "ZONE 5 · POWER BUDGET · FIRST POWER-ON ORDER · ITEMS TO VERIFY WHEN PARTS ARRIVE", "#334155")
    notes_l = [
        "+5V_SYS : display ~0.32–0.6 A (backlight) + load branch",
        "+5V_LOAD: SPS30 ≤ 80 mA + 2 fans (measure each fan!)",
        "+3V3_SENS: SCD41 peak ~200 mA, others < 30 mA → ~0.25 A",
        "Wires: 12 V / 5 V power 22 AWG; sensor signals 26–28 AWG",
        "28 AWG MX1.25 (20 cm) to P1 is OK for the display (~50 mV drop)",
    ]
    notes_m = [
        "1. Mini560s alone, no load: 5.00 V ±0.1 and 3.30 V ±0.05",
        "2. Add bulk caps, check again with a 10 Ω / 2 W dummy load",
        "3. Plug display (H1 only), then H2: I2C scan → 0x5D + 0x70",
        "4. One sensor port at a time; scan each channel",
        "5. Fan: PWM 0 → 100 %; INA226 current must track",
        "6. Alarm: IO11 HIGH → continuity on J30 (no AC yet)",
    ]
    notes_r = [
        "• P1–P4 pin order vs silkscreen (multimeter: GND/5V first)",
        "• Real size of every module → adjust perfboard positions",
        "• Fan module: bare motor, or has its own driver/PWM pin?",
        "• LR7843 + PC817 boards: input resistor value, LED polarity",
        "• Sensor module pin order + on-board pull-ups (measure SDA→3V3)",
        "• To buy: fuse+holder, SS34, SMBJ15A, 470 µF, 100 µF, 100 nF,",
        "  4.7 kΩ ×2, 10 kΩ ×2, 1N5819 ×2, 2P screw terminals ×3",
    ]
    for i, t in enumerate(notes_l):
        s.text(40, 1062 + i * 22, t, 13, "#111")
    for i, t in enumerate(notes_m):
        s.text(660, 1062 + i * 22, t, 13, "#111")
    for i, t in enumerate(notes_r):
        s.text(1250, 1062 + i * 22, t, 13, "#111")

    # legend
    lx = 40
    for net in ["+12V_P", "+5V_SYS", "+5V_LOAD", "+3V3_SENS", "GND", "SDA", "SCL", "FAN_PWM", "ALARM", "ISO"]:
        s.circle(lx, 1290, 6, NET[net])
        s.text(lx + 11, 1295, net, 12, "#111", mono=True)
        lx += 150
    s.save(OUT / "RevA_v3_Schematic.svg")


# --------------------------------------------------------------------------- perfboard
COLS, ROWS, P = 59, 35, 24  # 9 x 15 cm, 2.54 mm pitch → 59 × 35 holes
BX, BY = 70, 120


def hx(c):
    return BX + 20 + (c - 1) * P


def hy(r):
    return BY + 20 + (r - 1) * P


def part(s, c1, r1, c2, r2, label, sub, color, pins=None):
    x, y = hx(c1) - 10, hy(r1) - 10
    w, h = (c2 - c1) * P + 20, (r2 - r1) * P + 20
    s.rect(x, y, w, h, fill=color, stroke="#ffffff", sw=1.5, rx=5, op=0.88)
    s.text(x + 6, y + 16, label, 12, "#fff", "bold")
    for i, t in enumerate(sub):
        s.text(x + 6, y + 31 + i * 13, t, 10, "#f1f5f9")
    for (pc, pr, name) in (pins or []):
        s.circle(hx(pc), hy(pr), 5.5, "#fbbf24", "#78350f", 1.2)
        if name:
            s.text(hx(pc), hy(pr) - 8, name, 8, "#fff", anchor="middle")


def header(s, c, r, names, color, label, vertical=False, label_side="above"):
    n = len(names)
    c2, r2 = (c, r + n - 1) if vertical else (c + n - 1, r)
    s.rect(hx(c) - 9, hy(r) - 9, (c2 - c) * P + 18, (r2 - r) * P + 18, fill="#111827", stroke=color, sw=2, rx=3)
    for i, nm in enumerate(names):
        pc, pr = (c, r + i) if vertical else (c + i, r)
        s.add(f'<rect x="{hx(pc)-4}" y="{hy(pr)-4}" width="8" height="8" fill="#fbbf24"/>')
        if vertical:
            s.text(hx(pc) + 14, hy(pr) + 4, nm, 9, "#fff")
        else:
            s.text(hx(pc), hy(pr) + 22, nm, 8, "#fff", anchor="middle")
    if label_side == "above":
        s.text(hx(c) - 8, hy(r) - 14, label, 11, color, "bold")
    else:
        s.text(hx(c2) + 14, hy(r) + 4, label, 11, color, "bold")


def wire(s, pts, net, sw=4, dash=None):
    s.poly([(hx(c), hy(r)) for c, r in pts], NET[net], sw, dash)


def perfboard():
    W, H = BX * 2 + COLS * P + 20 + 420, BY + ROWS * P + 40 + 110
    s = Svg(W, H, "#f1f5f9")
    s.rect(20, 16, W - 40, 70, fill="#0f172a", stroke="none", rx=10)
    s.text(40, 46, "Rev A v3 Carrier Perfboard — 9 × 15 cm double-sided FR-4 · 2.54 mm · 59 × 35 holes (top / component side)", 20, "#fff", "bold")
    s.text(40, 70, "Modules sit on female headers (pluggable). Cables to display & sensors plug into 2.54 male headers. "
                   "Positions are a plan — measure every module when it arrives and shift if needed.", 12, "#cbd5e1")

    bw, bh = (COLS - 1) * P + 40, (ROWS - 1) * P + 40
    s.rect(BX, BY, bw, bh, fill="#14532d", stroke="#052e16", sw=3, rx=12)
    for r in range(1, ROWS + 1):
        for c in range(1, COLS + 1):
            s.circle(hx(c), hy(r), 3.3, "#a16207")
            s.circle(hx(c), hy(r), 1.3, "#14532d")
    for c in (1, 10, 20, 30, 40, 50, 59):
        s.text(hx(c), BY - 6, str(c), 11, "#334155", anchor="middle")
    for r in (1, 5, 10, 15, 20, 25, 30, 35):
        s.text(BX - 10, hy(r) + 4, f"R{r}", 11, "#334155", anchor="end")
    for (c, r) in ((1, 1), (59, 1), (1, 35), (59, 35)):
        s.circle(hx(c), hy(r), 9, "#e2e8f0", "#0f172a", 2)

    # zone dividers
    for c in (19.5, 41.5):
        x = hx(c)
        s.line(x, BY + 6, x, BY + bh - 6, "#86efac", 1.5, "6 5")
    s.text(hx(10), hy(1) + 5, "A · POWER (cols 1–19)", 12, "#bbf7d0", "bold", anchor="middle")
    s.text(hx(30.5), hy(1) + 5, "B · I2C MUX + SENSOR PORTS (20–41)", 12, "#bbf7d0", "bold", anchor="middle")
    s.text(hx(50.5), hy(1) + 5, "C · DISPLAY LINK + OUTPUTS (42–59)", 12, "#bbf7d0", "bold", anchor="middle")

    # ---- rails (bare tinned wire on the back, drawn here for planning)
    wire(s, [(20, 3), (41, 3)], "+3V3_SENS", 5)
    wire(s, [(20, 4), (41, 4)], "GND", 5)
    wire(s, [(13, 33), (58, 33)], "+5V_LOAD", 6)
    wire(s, [(2, 34), (58, 34)], "GND", 6)
    wire(s, [(17, 4), (20, 4)], "GND", 4)
    wire(s, [(17, 4), (17, 34)], "GND", 4)  # single star tie
    s.text(hx(17) + 8, hy(18), "star GND tie", 10, "#fff")
    s.text(hx(20), hy(3) - 6, "R3 +3V3_SENS  /  R4 signal GND", 9, "#fde68a")
    s.text(hx(13), hy(33) - 6, "+5V_LOAD rail R33 (22 AWG)", 10, "#fed7aa")
    s.text(hx(19), hy(35) + 2, "power GND rail R34 (22 AWG)", 10, "#e5e7eb")

    # ---- Zone A
    part(s, 1, 3, 3, 6, "J1", ["12V", "DC in"], "#7f1d1d", [(2, 4, "+"), (2, 6, "−")])
    part(s, 5, 3, 9, 5, "F1 2A", ["fuse holder"], "#7f1d1d")
    part(s, 11, 3, 14, 4, "D1 SS34", ["series"], "#7f1d1d")
    part(s, 11, 6, 13, 6, "TVS1", [], "#7f1d1d")
    part(s, 15, 3, 16, 6, "C0", ["100µ"], "#7f1d1d")
    part(s, 2, 9, 10, 14, "U1 Mini560 5V", ["IN 12V → OUT +5V_SYS", "~22×17 mm — measure"], "#b91c1c",
         [(2, 14, "IN+"), (4, 14, "IN-"), (8, 14, "OUT-"), (10, 14, "OUT+")])
    part(s, 12, 9, 15, 12, "C1", ["470µ/16V", "+100n"], "#b91c1c")
    part(s, 2, 17, 10, 22, "U2 Mini560 3V3", ["IN 12V → +3V3_SENS", "~22×17 mm — measure"], "#b45309",
         [(2, 22, "IN+"), (4, 22, "IN-"), (8, 22, "OUT-"), (10, 22, "OUT+")])
    part(s, 12, 17, 15, 20, "C2", ["100µ/10V", "+100n"], "#b45309")
    part(s, 2, 25, 11, 31, "U3 INA226 (0x40)", ["VIN+ ← +5V_SYS", "VIN- → +5V_LOAD", "I2C → TCA CH5"], "#7c2d12",
         [(3, 31, "V+"), (5, 31, "V-"), (7, 31, "VCC"), (8, 31, "GND"), (9, 31, "SCL"), (10, 31, "SDA")])
    wire(s, [(16, 4), (16, 7), (3, 7), (2, 7), (2, 14)], "+12V_P", 4)
    wire(s, [(2, 15), (1, 15), (1, 22), (2, 22)], "+12V_P", 4)
    wire(s, [(10, 14), (10, 15), (18, 15), (18, 24), (3, 24), (3, 31)], "+5V_SYS", 4)
    wire(s, [(18, 15), (18, 2), (43, 2), (43, 6), (44, 6)], "+5V_SYS", 4)  # to H1 5V pin
    wire(s, [(5, 31), (5, 32), (13, 32), (13, 33)], "+5V_LOAD", 4)
    wire(s, [(10, 22), (10, 23), (19, 23), (19, 3), (20, 3)], "+3V3_SENS", 4)

    # ---- Zone B
    part(s, 24, 13, 36, 20, "U4 TCA9548A (0x70)", ["module on female headers", "A0-A2 → GND · 100 nF at VIN",
                                                   "~31×21 mm — measure"], "#1e3a8a")
    for i in range(12):
        s.circle(hx(25 + i), hy(13), 4.5, "#fbbf24", "#78350f", 1)
        s.circle(hx(25 + i), hy(20), 4.5, "#fbbf24", "#78350f", 1)
    hdr4 = ["3V3", "GND", "SDA", "SCL"]
    header(s, 21, 6, hdr4, "#93c5fd", "J10 CH0 SHT41")
    header(s, 26, 6, hdr4, "#93c5fd", "J11 CH1 SCD41")
    header(s, 31, 6, hdr4, "#93c5fd", "J12 CH2 SGP41")
    header(s, 36, 6, hdr4, "#93c5fd", "J13 CH3 BME690")
    header(s, 21, 27, ["5V", "SDA", "SCL", "SEL", "GND"], "#fca5a5", "J14 CH4 SPS30 (5V!)")
    header(s, 28, 27, hdr4, "#93c5fd", "J16 CH6 ADS1115")
    header(s, 34, 27, hdr4, "#93c5fd", "J17 CH7 spare")
    part(s, 21, 23, 25, 24, "R1 R2 4.7k", ["SPS30 pull-ups → 3V3"], "#475569")
    for c in (21, 26, 31, 36):
        wire(s, [(c, 3), (c, 6)], "+3V3_SENS", 2.5)
        wire(s, [(c + 1, 4), (c + 1, 6)], "GND", 2.5)
    for k, c in enumerate((23, 28, 33, 38)):
        wire(s, [(c, 6), (c, 9 + k % 2), (25 + 2 * k, 9 + k % 2), (25 + 2 * k, 13)], "SDA", 2, None)
        wire(s, [(c + 1, 6), (c + 1, 11), (26 + 2 * k, 11), (26 + 2 * k, 13)], "SCL", 2, "5 3")
    wire(s, [(21, 27), (21, 33)], "+5V_LOAD", 3)
    wire(s, [(25, 27), (25, 34)], "GND", 3)
    wire(s, [(24, 27), (24, 30), (25, 30)], "GND", 2.5)  # SEL → GND
    s.text(hx(26) + 2, hy(30) + 4, "SEL→GND", 9, "#fff")
    s.text(hx(27), hy(23) + 4, "SD4-7/SC4-7 → J14, INA226, J16, J17", 10, "#dbeafe")

    # ---- Zone C
    header(s, 44, 6, ["5V", "GND", "nc", "nc"], "#fca5a5", "H1 → P1 (power)")
    header(s, 50, 6, ["nc", "nc", "IO20", "IO19"], "#93c5fd", "H2 → P3 (I2C)")
    header(s, 44, 10, ["GND", "nc", "IO17", "nc"], "#86efac", "H3 → P4 (PWM)")
    header(s, 50, 10, ["nc", "IO11", "IO12", "IO13"], "#fcd34d", "H4 → P2 (alarm)")
    part(s, 55, 6, 58, 7, "R3 10k", ["PWM→GND"], "#475569")
    part(s, 55, 9, 58, 10, "R4 10k", ["ALM→GND"], "#475569")
    part(s, 43, 15, 55, 21, "U5 LR7843 module", ["PWM+ ← IO17 · PWM- ← GND", "DC+ ← +5V_LOAD · OUT → fans",
                                                 "~34×17 mm, screw terminals", "(or mount off-board)"], "#15803d")
    part(s, 57, 15, 58, 16, "J21", ["FAN1"], "#166534")
    part(s, 57, 19, 58, 20, "J22", ["FAN2"], "#166534")
    part(s, 43, 24, 54, 30, "U6 PC817 4CH", ["IN1 ← IO11 (ALARM)", "OUT1 → J30 isolated", "CH2–4 spare",
                                            "~40×23 mm — measure"], "#b45309")
    part(s, 57, 25, 58, 27, "J30", ["ALARM", "OUT", "iso"], "#92400e")
    wire(s, [(46, 10), (46, 12), (44, 12), (44, 15)], "FAN_PWM", 3)
    wire(s, [(46, 12), (55, 12), (55, 7)], "FAN_PWM", 2, "4 3")
    wire(s, [(51, 10), (51, 13), (42, 13), (42, 24), (43, 24)], "ALARM", 3)
    wire(s, [(51, 13), (56, 13), (56, 10)], "ALARM", 2, "4 3")
    wire(s, [(53, 6), (53, 5), (40, 5), (40, 12), (36, 12), (36, 13)], "SDA", 3)
    wire(s, [(52, 6), (52, 5.4)], "SCL", 3)
    wire(s, [(45, 6), (45, 4), (41, 4)], "GND", 3)
    wire(s, [(44, 10), (42, 10), (42, 8), (41, 8), (41, 4)], "GND", 3)
    wire(s, [(55, 21), (55, 33)], "+5V_LOAD", 4)
    wire(s, [(56, 21), (56, 34)], "GND", 4)
    wire(s, [(55, 15), (57, 15)], "FAN_PWM", 3)
    wire(s, [(55, 19), (57, 19)], "FAN_PWM", 3)
    s.text(hx(56), hy(17.6), "D2/D3", 9, "#fff", anchor="middle")
    wire(s, [(54, 25), (57, 25)], "ISO", 3)
    wire(s, [(54, 27), (57, 27)], "ISO", 3)

    # ---- side legend / notes
    nx = BX + bw + 30
    s.rect(nx - 10, BY, 410, bh, fill="#ffffff", stroke="#cbd5e1", sw=1.5, rx=10)
    s.text(nx, BY + 28, "Build notes", 16, "#0f172a", "bold")
    notes = [
        "1  MX1.25 is 1.25 mm pitch — it does NOT fit",
        "   2.54 holes. Use the MX1.25→Dupont cables:",
        "   MX1.25 end in the display, Dupont end on",
        "   male headers H1–H4 here.",
        "2  Sensors stay OFF this board, in the PETG",
        "   chamber, on cables to J10–J17.",
        "3  Keep J10–J13 (top) away from the Mini560s",
        "   and LR7843 heat/noise (bottom/right).",
        "4  Power wiring 22 AWG on the back; signal",
        "   26–28 AWG; SDA+GND / SCL+GND twisted.",
        "5  ONE star tie between signal GND (R4)",
        "   and power GND (R34) at col 17.",
        "6  Do NOT connect P4 3V3 to +3V3_SENS.",
        "7  Leave the display micro-SD slot empty",
        "   (IO11 is used for ALARM).",
        "8  No AC on this board. G3MB-202P lives in",
        "   a separate box behind J30.",
        "9  nc on H1–H4 = leave that pin open.",
        "",
        "Colour key",
    ]
    for i, t in enumerate(notes):
        s.text(nx, BY + 56 + i * 19, t, 12, "#111" if not t.startswith("Colour") else "#0f172a",
               "bold" if t.startswith("Colour") else "normal", mono=not t.startswith("Colour"))
    ly = BY + 56 + len(notes) * 19 + 6
    for i, net in enumerate(["+12V_P", "+5V_SYS", "+5V_LOAD", "+3V3_SENS", "GND", "SDA", "SCL", "FAN_PWM", "ALARM", "ISO"]):
        xx = nx + (i % 2) * 190
        yy = ly + (i // 2) * 22
        s.line(xx, yy, xx + 28, yy, NET[net], 5)
        s.text(xx + 36, yy + 4, net, 12, "#111", mono=True)

    # bottom strip
    fy = BY + bh + 30
    s.text(BX, fy, "Zone A power · Zone B I2C (quiet, top edge for sensor cables) · Zone C display harness + switching. "
                   "Yellow dots = solder points of module headers. Dashed = second conductor of a pair.", 12, "#334155")
    s.text(BX, fy + 22, "Fit check when parts arrive: lay each module on the board, mark its pin holes, then update "
                        "generate_rev_a_v3.py and re-render.", 12, "#334155")
    s.save(OUT / "RevA_v3_Perfboard_9x15cm.svg")


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    # Component-level schematic is drawn by schematic_v3.py (schemdraw).
    perfboard()
    print("written to", OUT)
