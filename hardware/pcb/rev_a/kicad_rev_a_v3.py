#!/usr/bin/env python3
"""Generate the Rev A v3 carrier-board schematic as a real KiCad file.

    python3 kicad_rev_a_v3.py [outdir]   → RevA_v3.kicad_sch (+ .kicad_pro)

Open in KiCad 7/8/9. Export: kicad-cli sch export pdf RevA_v3.kicad_sch
All symbols are embedded (lib "revA" / "power"), so no external library is needed.
"""
import math
import sys
import uuid
from pathlib import Path

OUT = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).parent
ROOT = str(uuid.uuid4())
PROJECT = "RevA_v3"
U = 1.27


def uid():
    return str(uuid.uuid4())


def g(v):
    """snap to 1.27 mm grid"""
    return round(round(v / U) * U, 4)


def F(size=1.27, extra=""):
    return f'(effects (font (size {size} {size})){extra})'


COL = {  # wire colours (r g b)
    "12V": (139, 26, 26), "5V": (214, 40, 40), "5VL": (241, 90, 36), "3V3": (224, 159, 0),
    "GND": (0, 0, 0), "SDA": (29, 78, 216), "SCL": (124, 58, 237), "PWM": (21, 128, 61),
    "ALM": (180, 83, 9), "ISO": (100, 116, 139), "SIG": (0, 132, 132),
}

lib = {}        # lib_id -> sexpr
PINPTS = set()  # every placed pin position
pins_of = {}    # lib_id -> {pin_number: (px, py, name)}
items = []
nref = {"#PWR": 0}


# ------------------------------------------------------------------ library symbols
def lib_box(name, left=(), right=(), w=15.24, title_gap=0, pitch=2.54, nums=None, fs=1.27):
    """Module box. nums: optional dict pin-name -> physical pin number."""
    lid = f"revA:{name}"
    n = max(len(left), len(right), 1)
    h = (n + 1) * pitch
    top = (n - 1) / 2 * pitch
    pins, pmap, k = [], {}, 1
    for side, names in (("L", left), ("R", right)):
        for i, nm in enumerate(names):
            y = top - i * pitch
            x = -w / 2 - 2.54 if side == "L" else w / 2 + 2.54
            ang = 0 if side == "L" else 180
            num = str(nums[nm]) if nums else str(k)
            pins.append(f'(pin passive line (at {x:.2f} {y:.2f} {ang}) (length 2.54) '
                        f'(name "{nm}" {F(fs)}) (number "{num}" {F(1.0)}))')
            pmap[num] = (x, y, nm)
            k += 1
    body = (f'(symbol "{name}_0_1" (rectangle (start {-w/2:.2f} {h/2:.2f}) (end {w/2:.2f} {-h/2:.2f}) '
            f'(stroke (width 0.254) (type default)) (fill (type background))))')
    lib[lid] = (f'(symbol "{lid}" (pin_names (offset 1.016)) (in_bom yes) (on_board yes)\n'
                f'  (property "Reference" "U" (at 0 {h/2+1.27:.2f} 0) {F()})\n'
                f'  (property "Value" "{name}" (at 0 {-h/2-1.27:.2f} 0) {F()})\n'
                f'  (property "Footprint" "" (at 0 0 0) {F(extra=" hide")})\n'
                f'  (property "Datasheet" "" (at 0 0 0) {F(extra=" hide")})\n'
                f'  {body}\n  (symbol "{name}_1_1" {" ".join(pins)}))')
    pins_of[lid] = pmap
    return lid


def lib_two(name, graphics, p1=(0, 3.81, 270), p2=(0, -3.81, 90), n1="1", n2="2", ref="X", hide_names=True):
    lid = f"revA:{name}"
    hn = " hide" if hide_names else ""
    pins = (f'(pin passive line (at {p1[0]} {p1[1]} {p1[2]}) (length 1.27) (name "{n1}" {F(1.0)}) (number "1" {F(1.0)}))'
            f'(pin passive line (at {p2[0]} {p2[1]} {p2[2]}) (length 1.27) (name "{n2}" {F(1.0)}) (number "2" {F(1.0)}))')
    lib[lid] = (f'(symbol "{lid}" (pin_numbers hide) (pin_names (offset 0){hn}) (in_bom yes) (on_board yes)\n'
                f'  (property "Reference" "{ref}" (at 2.54 1.27 0) {F(extra=" (justify left)")})\n'
                f'  (property "Value" "{name}" (at 2.54 -1.27 0) {F(extra=" (justify left)")})\n'
                f'  (property "Footprint" "" (at 0 0 0) {F(extra=" hide")})\n'
                f'  (property "Datasheet" "" (at 0 0 0) {F(extra=" hide")})\n'
                f'  (symbol "{name}_0_1" {graphics})\n  (symbol "{name}_1_1" {pins}))')
    pins_of[lid] = {"1": (p1[0], p1[1], n1), "2": (p2[0], p2[1], n2)}
    return lid


S = '(stroke (width 0.254) (type default))'
NF = '(fill (type none))'
R_ = lib_two("R", f'(rectangle (start -1.016 2.54) (end 1.016 -2.54) {S} {NF})', ref="R")
C_ = lib_two("C", f'(polyline (pts (xy -2.032 0.762) (xy 2.032 0.762)) {S} {NF})'
                  f'(polyline (pts (xy -2.032 -0.762) (xy 2.032 -0.762)) {S} {NF})'
                  f'(polyline (pts (xy 0 2.54) (xy 0 0.762)) {S} {NF})(polyline (pts (xy 0 -2.54) (xy 0 -0.762)) {S} {NF})',
             ref="C")
CP_ = lib_two("CP", f'(rectangle (start -2.286 1.016) (end 2.286 0.508) {S} {NF})'
                    f'(polyline (pts (xy -2.286 -0.762) (xy 2.286 -0.762)) {S} {NF})'
                    f'(polyline (pts (xy -1.778 2.286) (xy -0.762 2.286)) {S} {NF})(polyline (pts (xy -1.27 2.794) (xy -1.27 1.778)) {S} {NF})'
                    f'(polyline (pts (xy 0 2.54) (xy 0 1.016)) {S} {NF})(polyline (pts (xy 0 -2.54) (xy 0 -0.762)) {S} {NF})',
              ref="C")
# diodes: pin1 = K at left (-3.81,0), pin2 = A at right
_tri = f'(polyline (pts (xy 1.27 1.27) (xy 1.27 -1.27) (xy -1.27 0) (xy 1.27 1.27)) {S} {NF})'
_leads = f'(polyline (pts (xy -2.54 0) (xy 2.54 0)) (stroke (width 0) (type default)) {NF})'
D_ = lib_two("D", _tri + _leads + f'(polyline (pts (xy -1.27 1.27) (xy -1.27 -1.27)) {S} {NF})',
             p1=(-3.81, 0, 0), p2=(3.81, 0, 180), n1="K", n2="A", ref="D")
DS_ = lib_two("D_Schottky", _tri + _leads +
              f'(polyline (pts (xy -1.905 0.635) (xy -1.905 1.27) (xy -1.27 1.27) (xy -1.27 -1.27) (xy -0.635 -1.27) (xy -0.635 -0.635)) {S} {NF})',
              p1=(-3.81, 0, 0), p2=(3.81, 0, 180), n1="K", n2="A", ref="D")
DZ_ = lib_two("D_TVS", _tri + _leads + f'(polyline (pts (xy -0.635 1.27) (xy -1.27 1.27) (xy -1.27 -1.27) (xy -1.905 -1.27)) {S} {NF})',
              p1=(-3.81, 0, 0), p2=(3.81, 0, 180), n1="K", n2="A", ref="D")
FU_ = lib_two("Fuse", f'(rectangle (start -2.54 0.762) (end 2.54 -0.762) {S} {NF})'
                      f'(polyline (pts (xy -2.54 0) (xy 2.54 0)) (stroke (width 0) (type default)) {NF})',
              p1=(-3.81, 0, 0), p2=(3.81, 0, 180), ref="F")
M_ = lib_two("Motor", f'(circle (center 0 0) (radius 2.54) {S} {NF})'
                      f'(text "M" (at 0 0 0) (effects (font (size 2 2))))'
                      f'(text "+" (at -1.27 3.3 0) (effects (font (size 1 1))))', p1=(0, 3.81, 270), p2=(0, -3.81, 90), ref="M")


def lib_opto():
    lid = "revA:PC817"
    g_ = (f'(rectangle (start -5.08 3.81) (end 5.08 -3.81) {S} (fill (type background)))'
          f'(polyline (pts (xy -2.54 0.635) (xy -1.27 -0.635) (xy -3.81 -0.635) (xy -2.54 0.635)) {S} {NF})'
          f'(polyline (pts (xy -3.81 0.635) (xy -1.27 0.635)) {S} {NF})'
          f'(polyline (pts (xy -5.08 2.54) (xy -2.54 2.54) (xy -2.54 -2.54) (xy -5.08 -2.54)) {S} {NF})'
          f'(polyline (pts (xy -0.635 0.508) (xy 0.635 0.508)) {S} {NF})(polyline (pts (xy -0.635 -0.508) (xy 0.635 -0.508)) {S} {NF})'
          f'(polyline (pts (xy 2.54 1.905) (xy 2.54 -1.905)) (stroke (width 0.508) (type default)) {NF})'
          f'(polyline (pts (xy 2.54 0.635) (xy 5.08 2.54)) {S} {NF})(polyline (pts (xy 2.54 -0.635) (xy 5.08 -2.54)) {S} {NF})')
    pins = ''.join(f'(pin passive line (at {x} {y} {a}) (length 2.54) (name "{nm}" {F(1.0)}) (number "{k}" {F(1.0)}))'
                   for k, (x, y, a, nm) in enumerate([(-7.62, 2.54, 0, "A"), (-7.62, -2.54, 0, "K"),
                                                      (7.62, 2.54, 180, "C"), (7.62, -2.54, 180, "E")], 1))
    lib[lid] = (f'(symbol "{lid}" (pin_names (offset 1.016) hide) (in_bom yes) (on_board yes)\n'
                f'  (property "Reference" "U" (at 0 5.08 0) {F()})\n  (property "Value" "PC817" (at 0 -5.08 0) {F()})\n'
                f'  (property "Footprint" "" (at 0 0 0) {F(extra=" hide")})\n  (property "Datasheet" "" (at 0 0 0) {F(extra=" hide")})\n'
                f'  (symbol "PC817_0_1" {g_})\n  (symbol "PC817_1_1" {pins}))')
    pins_of[lid] = {"1": (-7.62, 2.54, "A"), "2": (-7.62, -2.54, "K"), "3": (7.62, 2.54, "C"), "4": (7.62, -2.54, "E")}
    return lid


OPTO_ = lib_opto()


def lib_power(net, gnd=False):
    lid = f"power:{net}"
    name = net
    if gnd:
        gr = f'(polyline (pts (xy 0 0) (xy 0 -1.27) (xy 1.27 -1.27) (xy 0 -2.54) (xy -1.27 -1.27) (xy 0 -1.27)) (stroke (width 0) (type default)) {NF})'
        pin = f'(pin power_in line (at 0 0 270) (length 0) hide (name "{net}" {F()}) (number "1" {F()}))'
        vat = "0 -3.81"
    else:
        gr = (f'(polyline (pts (xy -0.762 1.27) (xy 0 2.54)) (stroke (width 0) (type default)) {NF})'
              f'(polyline (pts (xy 0 0) (xy 0 2.54)) (stroke (width 0) (type default)) {NF})'
              f'(polyline (pts (xy 0 2.54) (xy 0.762 1.27)) (stroke (width 0) (type default)) {NF})')
        pin = f'(pin power_in line (at 0 0 90) (length 0) hide (name "{net}" {F()}) (number "1" {F()}))'
        vat = "0 3.556"
    lib[lid] = (f'(symbol "{lid}" (power) (pin_names (offset 0)) (in_bom yes) (on_board yes)\n'
                f'  (property "Reference" "#PWR" (at 0 -6.35 0) {F(extra=" hide")})\n'
                f'  (property "Value" "{net}" (at {vat} 0) {F()})\n'
                f'  (property "Footprint" "" (at 0 0 0) {F(extra=" hide")})\n  (property "Datasheet" "" (at 0 0 0) {F(extra=" hide")})\n'
                f'  (symbol "{name}_0_1" {gr})\n  (symbol "{name}_1_1" {pin}))')
    pins_of[lid] = {"1": (0, 0, net)}
    return lid


for _n in ("+12V_P", "+5V_SYS", "+5V_LOAD", "+3V3_SENS"):
    lib_power(_n)
lib_power("GND", gnd=True)


# ------------------------------------------------------------------ placement helpers
def rot(px, py, ang):
    a = math.radians(ang)
    return px * math.cos(a) - py * math.sin(a), px * math.sin(a) + py * math.cos(a)


class Part:
    def __init__(self, lid, ref, value, x, y, ang=0, ref_at=None, val_at=None, hide_val=False, fp="", just=None):
        self.lid, self.ref, self.x, self.y, self.ang = lid, ref, g(x), g(y), ang
        self.p = {}
        for num, (px, py, nm) in pins_of[lid].items():
            rx, ry = rot(px, py, ang)
            pos = (g(self.x + rx), g(self.y - ry))
            self.p[num] = pos
            self.p[nm] = pos
            PINPTS.add(pos)
        power = lid.startswith("power:")
        ra = ref_at or ((self.x, self.y - 8) if not power else (self.x, self.y + 5))
        va = val_at or (self.x, self.y + 8)
        if power:
            hide_ref = " hide"
            if val_at is None:
                va = (self.x, self.y + (4.2 if "GND" in lid else -3.6))
        else:
            hide_ref = ""
        hv = " hide" if hide_val else ""
        fa = 90 if ang in (90, 270) else 0
        jj = f" (justify {just})" if just else ""
        pins = " ".join(f'(pin "{n}" (uuid {uid()}))' for n in pins_of[lid])
        items.append(
            f'(symbol (lib_id "{lid}") (at {self.x} {self.y} {ang}) (unit 1) (in_bom yes) (on_board yes) (dnp no) (uuid {uid()})\n'
            f'  (property "Reference" "{ref}" (at {g(ra[0])} {g(ra[1])} {fa}) {F(1.27 if power else 1.651, extra=hide_ref + jj)})\n'
            f'  (property "Value" "{value}" (at {g(va[0])} {g(va[1])} {fa}) {F(1.27 if power else 1.524, extra=hv + jj)})\n'
            f'  (property "Footprint" "{fp}" (at {self.x} {self.y} 0) {F(extra=" hide")})\n'
            f'  (property "Datasheet" "" (at {self.x} {self.y} 0) {F(extra=" hide")})\n'
            f'  {pins}\n  (instances (project "{PROJECT}" (path "/{ROOT}" (reference "{ref}") (unit 1)))))')

    def __getitem__(self, k):
        return self.p[k]


def pwr(net, x, y, ang=0):
    nref["#PWR"] += 1
    va = None
    if ang == 90:   # arrow points left
        va = (x - 3.0, y)
    return Part(f"power:{net}", f"#PWR{nref['#PWR']:02d}", net, x, y, ang, val_at=va,
                just="right" if ang == 90 else None)


SEGS = []  # (x1, y1, x2, y2, colour)


def wire(*pts, c=None):
    for (x1, y1), (x2, y2) in zip(pts, pts[1:]):
        x1, y1, x2, y2 = g(x1), g(y1), g(x2), g(y2)
        if (x1, y1) == (x2, y2):
            continue
        SEGS.append((x1, y1, x2, y2, c))


def emit_wires():
    """Split every segment at any wire end / pin that lies inside it, so T-joints connect."""
    pts = set(PINPTS)
    for x1, y1, x2, y2, _ in SEGS:
        pts.add((x1, y1)); pts.add((x2, y2))
    out = []
    for x1, y1, x2, y2, c in SEGS:
        cuts = [(x1, y1), (x2, y2)]
        for (px, py) in pts:
            if x1 == x2 == px and min(y1, y2) < py < max(y1, y2):
                cuts.append((px, py))
            elif y1 == y2 == py and min(x1, x2) < px < max(x1, x2):
                cuts.append((px, py))
        cuts = sorted(set(cuts), key=lambda q: (q[0] - x1) ** 2 + (q[1] - y1) ** 2)
        col = f" (color {COL[c][0]} {COL[c][1]} {COL[c][2]} 1)" if c else ""
        for a, b in zip(cuts, cuts[1:]):
            out.append(f'(wire (pts (xy {a[0]} {a[1]}) (xy {b[0]} {b[1]})) (stroke (width 0.2) (type default){col}) (uuid {uid()}))')
    items.extend(out)


def junc(p):
    items.append(f'(junction (at {g(p[0])} {g(p[1])}) (diameter 0) (color 0 0 0 0) (uuid {uid()}))')


def nc(p):
    items.append(f'(no_connect (at {g(p[0])} {g(p[1])}) (uuid {uid()}))')


def label(name, p, ang=0):
    just = "left bottom" if ang == 0 else "right bottom"
    items.append(f'(label "{name}" (at {g(p[0])} {g(p[1])} {ang}) (fields_autoplaced) {F(extra=f" (justify {just})")} (uuid {uid()}))')


def text(s, x, y, size=1.27, bold=False, color=None):
    s = s.replace('"', "'").replace("\n", "\\n")
    b = " bold" if bold else ""
    col = f" (color {color[0]} {color[1]} {color[2]} 1)" if color else ""
    items.append(f'(text "{s}" (at {g(x)} {g(y)} 0) (effects (font (size {size} {size}){b}{col}) (justify left top)) (uuid {uid()}))')


def frame(x1, y1, x2, y2, title, color):
    items.append(f'(rectangle (start {g(x1)} {g(y1)}) (end {g(x2)} {g(y2)}) '
                 f'(stroke (width 0.3) (type dash) (color {color[0]} {color[1]} {color[2]} 1)) (fill (type none)) (uuid {uid()}))')
    text(title, x1 + 1.27, y1 + 1.27, 1.6, True, color)


def gnd_at(p, dy=2.54):
    wire(p, (p[0], p[1] + dy))
    pwr("GND", p[0], p[1] + dy)


def up_at(net, p, dy=2.54, c=None):
    wire(p, (p[0], p[1] - dy), c=c)
    pwr(net, p[0], p[1] - dy)


# ====================================================================== SHEET (v5: wired like a KiCad module sheet, no frames)
RED, BLUE, GREEN, ORANGE, NAVY, GREY = (185, 28, 28), (29, 78, 216), (21, 128, 61), (180, 83, 9), (30, 58, 138), (71, 85, 105)


def title(s, x, y, color):
    text(s, x, y, 2.2, True, color)


def gnd_left(p, dx=2.54, dy=2.54):
    """wire left then GND symbol below"""
    q = (p[0] - dx, p[1])
    wire(p, q)
    gnd_at(q, dy)


# =============================================================== POWER (top-left)
title("POWER  12 V -> 5 V / 3.3 V", 20.32, 20.32, RED)
J1 = Part(lib_box("Conn_DC_IN", left=(), right=("+12V", "GND"), w=10.16, fs=1.524), "J1", "DC IN 12V 2A", 27.94, 40.64,
          ref_at=(27.94, 33.02), val_at=(25.4, 48.26))
F1 = Part(FU_, "F1", "2A", 48.26, 39.37, ref_at=(48.26, 35.56), val_at=(48.26, 43.18))
D1 = Part(DS_, "D1", "SS34", 62.23, 39.37, ang=180, ref_at=(62.23, 35.56), val_at=(62.23, 43.18))
wire(J1["+12V"], F1["1"], c="12V")
wire(F1["2"], D1["A"], c="12V")
gnd_at(J1["GND"], 6.35)
n12a, n12b = (73.66, 39.37), (82.55, 39.37)
TVS = Part(DZ_, "TVS1", "SMBJ15A", 73.66, 52.07, ang=270, ref_at=(71.12, 50.8), val_at=(71.12, 53.34), just="right")
C0 = Part(CP_, "C0", "100uF/25V", 82.55, 52.07, ref_at=(85.09, 50.8), val_at=(85.09, 53.34), just="left")
wire(D1["K"], n12a, n12b, (99.06, 39.37), c="12V")
junc(n12a); junc(n12b)
wire(n12a, TVS["K"], c="12V"); gnd_at(TVS["A"])
wire(n12b, C0["1"], c="12V"); gnd_at(C0["2"])
text("12V", 92.71, 35.56, 1.8, True, COL["12V"])

U1 = Part(lib_box("Mini560_5V", left=("IN+", "IN-"), right=("OUT+", "OUT-"), w=17.78, pitch=5.08, fs=1.524),
          "U1", "Mini560 5V / 5A", 119.38, 41.91, ref_at=(119.38, 32.39), val_at=(119.38, 51.44))
U2 = Part(lib_box("Mini560_3V3", left=("IN+", "IN-"), right=("OUT+", "OUT-"), w=17.78, pitch=5.08, fs=1.524),
          "U2", "Mini560 3.3V / 5A", 119.38, 78.74, ref_at=(119.38, 69.22), val_at=(119.38, 88.27))
wire((99.06, 39.37), U1["IN+"], c="12V")
junc((99.06, 39.37))
wire((99.06, 39.37), (99.06, U2["IN+"][1]), U2["IN+"], c="12V")
for u in (U1, U2):
    gnd_left(u["IN-"], 2.54, 2.54)
    wire(u["OUT-"], (u["OUT-"][0] + 2.54, u["OUT-"][1]))
    gnd_at((u["OUT-"][0] + 2.54, u["OUT-"][1]), 2.54)

# +5V_SYS rail: U1 -> C1 -> INA226 VIN+ and -> display P1 5V
y5 = U1["OUT+"][1]
x5c = 142.24
C1 = Part(CP_, "C1", "470uF/16V", x5c, y5 + 15.24, ref_at=(x5c + 2.54, y5 + 13.97), val_at=(x5c + 2.54, y5 + 16.51), just="left")
wire(U1["OUT+"], (x5c, y5), c="5V"); junc((x5c, y5))
wire((x5c, y5), C1["1"], c="5V"); gnd_at(C1["2"])
text("5V", 147.32, y5 - 2.54, 1.8, True, COL["5V"])

# INA226 on the load branch
U3 = Part(lib_box("INA226_module", left=("VIN+", "VIN-", "VCC", "GND"), right=("SCL", "SDA", "ALE"), w=17.78, pitch=5.08, fs=1.524),
          "U3", "INA226  0x40  (R100)", 182.88, 62.23, ref_at=(182.88, 48.26), val_at=(182.88, 77.47))
xv5 = 158.75
wire((x5c, y5), (xv5, y5), c="5V"); junc((xv5, y5))
wire((xv5, y5), (xv5, U3["VIN+"][1]), U3["VIN+"], c="5V")
gnd_left(U3["GND"], 5.08, 2.54)
nc(U3["ALE"])

# +3V3_SENS rail: U2 -> C2 -> down to the sensor area
y3 = U2["OUT+"][1]
C2 = Part(CP_, "C2", "100uF/10V", x5c, y3 + 15.24, ref_at=(x5c + 2.54, y3 + 13.97), val_at=(x5c + 2.54, y3 + 16.51), just="left")
wire(U2["OUT+"], (x5c, y3), c="3V3"); junc((x5c, y3))
wire((x5c, y3), C2["1"], c="3V3"); gnd_at(C2["2"])
xr3 = 152.4
wire((x5c, y3), (xr3, y3), c="3V3"); junc((xr3, y3))
wire(U3["VCC"], (xr3 + 0, U3["VCC"][1]), (xr3, y3), c="3V3")
text("3.3V", 154.94, y3 + 3.81, 1.8, True, COL["3V3"])
pwr("+3V3_SENS", xr3, y3 - 5.08)
y3rail = 113.03
wire((xr3, y3), (xr3, y3rail), c="3V3")

# display power: 5V rail continues right
# =============================================================== CONTROLLER (top-centre)
title("CONTROLLER  JC8048W550C", 222.25, 20.32, BLUE)
left_p = ["P1 5V", "P1 GND", "P1 TX", "P1 RX", "P3 IO17", "P3 IO18", "P3 IO20", "P3 IO19"]
right_p = ["P4 GND", "P4 3V3", "P4 IO17", "P4 IO18", "P2 IO19", "P2 IO11", "P2 IO12", "P2 IO13"]
DSP = Part(lib_box("JC8048W550C", left=left_p, right=right_p, w=38.1, pitch=5.08, fs=1.651), "U7",
           "JC8048W550C  5in  ESP32-S3 N16R8", 254.0, 63.5, ref_at=(254.0, 38.1), val_at=(254.0, 88.9))
xdl, xdr = DSP["P1 5V"][0], DSP["P2 IO11"][0]
wire((xv5, y5), (xv5, 30.48), (xdl - 7.62, 30.48), (xdl - 7.62, DSP["P1 5V"][1]), DSP["P1 5V"], c="5V")
gnd_left(DSP["P1 GND"], 5.08, 2.54)
for n in ("P1 TX", "P1 RX", "P3 IO17", "P3 IO18", "P2 IO19", "P2 IO12", "P2 IO13", "P4 3V3", "P4 IO18"):
    nc(DSP[n])
wire(DSP["P4 GND"], (xdr + 5.08, DSP["P4 GND"][1]))
gnd_at((xdr + 5.08, DSP["P4 GND"][1]), 2.54)
text("MX1.25 cables -> Dupont -> 2.54 headers.\nCheck P1-P4 pin order on the silkscreen.", 231.14, 93.98, 1.27, False, GREY)

# =============================================================== FAN (top-right)
title("FAN  (chamber 2)", 302.26, 20.32, GREEN)
U5 = Part(lib_box("LR7843_module", left=("PWM+", "PWM-", "DC+", "DC-"), right=("OUT+", "OUT-"), w=17.78, pitch=5.08, fs=1.524),
          "U5", "LR7843 isolated MOSFET", 330.2, 45.72, ref_at=(330.2, 33.02), val_at=(334.01, 60.96))
xpw = 299.72
wire(DSP["P4 IO17"], (xpw, DSP["P4 IO17"][1]), (xpw, U5["PWM+"][1]), U5["PWM+"], c="PWM")
text("FAN_PWM", xpw + 1.27, U5["PWM+"][1] - 1.27, 1.27, True, COL["PWM"])
xr3p = 306.07
junc((xr3p, U5["PWM+"][1]))
R3 = Part(R_, "R3", "10k", xr3p, U5["PWM+"][1] + 8.89, ref_at=(xr3p + 2.54, U5["PWM+"][1] + 7.62), val_at=(xr3p + 2.54, U5["PWM+"][1] + 10.16), just="left")
wire((xr3p, U5["PWM+"][1]), R3["1"], c="PWM"); gnd_at(R3["2"], 1.27)
# PWM- -> GND (symbol pointing left), DC- -> GND below
wire(U5["PWM-"], (U5["PWM-"][0] - 2.54, U5["PWM-"][1]))
nref["#PWR"] += 1
Part("power:GND", f"#PWR{nref['#PWR']:02d}", "GND", U5["PWM-"][0] - 2.54, U5["PWM-"][1], 270, hide_val=True)
wire(U5["DC-"], (U5["DC-"][0] - 2.54, U5["DC-"][1]))
gnd_at((U5["DC-"][0] - 2.54, U5["DC-"][1]), 2.54)
# +5V_LOAD: real wire from INA226 VIN- over the top of the display to LR7843 DC+
xL1, yL, xL2 = 170.18, 25.4, 309.88
wire(U3["VIN-"], (xL1, U3["VIN-"][1]), (xL1, yL), (xL2, yL), (xL2, U5["DC+"][1]), U5["DC+"], c="5VL")
text("+5V_LOAD  (after INA226 shunt)", 195.58, yL - 1.27, 1.4, True, COL["5VL"])
pwr("+5V_LOAD", 190.5, yL)
junc((190.5, yL))
yt, yb = U5["OUT+"][1] - 5.08, U5["OUT-"][1] + 17.78
wire(U5["OUT+"], (348.0, U5["OUT+"][1]), (348.0, yt), (391.16, yt), c="5V")
wire(U5["OUT-"], (350.52, U5["OUT-"][1]), (350.52, yb), (391.16, yb))
for k, (x, ref, dref) in enumerate(((367.03, "M1", "D2"), (391.16, "M2", "D3"))):
    ym = (yt + yb) / 2
    M = Part(M_, ref, f"FAN{k+1}", x, ym, ref_at=(x + 3.81, ym - 1.27), val_at=(x + 3.81, ym + 1.27), just="left")
    wire((x, yt), M["1"], c="5V"); wire(M["2"], (x, yb))
    D = Part(D_, dref, "1N5819", x - 7.62, ym, ang=270, ref_at=(x - 10.16, ym - 1.27), val_at=(x - 10.16, ym + 1.27), just="right", hide_val=True)
    wire((x - 7.62, yt), D["K"], c="5V"); wire(D["A"], (x - 7.62, yb))
    junc((x - 7.62, yt)); junc((x - 7.62, yb))
    if k == 0:
        junc((x, yt)); junc((x, yb))

# =============================================================== ALARM (right, middle)
title("ALARM OUTPUT (isolated)", 302.26, 101.6, ORANGE)
yal = 121.92
OC = Part(OPTO_, "U6", "PC817 (4CH module, CH1)", 342.9, yal + 2.54, ref_at=(342.9, yal - 3.81), val_at=(350.52, yal + 11.43))
xa1 = 304.8
wire(DSP["P2 IO11"], (xa1 - 2.54, DSP["P2 IO11"][1]), (xa1 - 2.54, yal), (xa1, yal), c="ALM")
RM = Part(R_, "R5", "1k (on module)", 325.12, yal, ang=90, ref_at=(325.12, yal - 2.54), val_at=(325.12, yal + 2.54))
wire((xa1, yal), RM["1"], c="ALM")
wire(RM["2"], OC["A"], c="ALM")
text("ALARM", xa1 - 1.27, yal - 1.27, 1.27, True, COL["ALM"])
junc((xa1 + 5.08, yal))
R4 = Part(R_, "R4", "10k", xa1 + 5.08, yal + 8.89, ref_at=(xa1 + 7.62, yal + 7.62), val_at=(xa1 + 7.62, yal + 10.16), just="left")
wire((xa1 + 5.08, yal), R4["1"], c="ALM"); gnd_at(R4["2"], 1.27)
wire(OC["K"], (OC["K"][0] - 2.54, OC["K"][1])); gnd_at((OC["K"][0] - 2.54, OC["K"][1]), 2.54)
J30 = Part(lib_box("Conn_ALARM_OUT", left=("OUT", "COM"), right=(), w=10.16, fs=1.524), "J30", "to SSR box", 383.54, yal + 3.81,
           ref_at=(383.54, yal - 3.81), val_at=(383.54, yal + 10.16))
wire(OC["C"], (360.68, OC["C"][1]), (360.68, J30["OUT"][1]), J30["OUT"], c="ISO")
wire(OC["E"], (363.22, OC["E"][1]), (363.22, J30["COM"][1]), J30["COM"], c="ISO")
text("J30 -> G3MB-202P SSR (own 5 V) -> siren / beacon.\nAC only, separate box with fuse + earth.\nThe system ALERTS only - it never switches factory fans.",
     302.26, 140.97, 1.27, False, RED)

# =============================================================== I2C (bottom-left / centre)
title("I2C SENSORS  (TCA9548A 0x70)", 20.32, 147.32, NAVY)
tl = ["VIN", "RST", "SDA", "SCL", "A0", "A1", "A2", "GND"]
tr = [f"{s}{i}" for i in range(8) for s in ("SD", "SC")]
U4 = Part(lib_box("TCA9548A_module", left=tl, right=tr, w=25.4, fs=1.524), "U4", "TCA9548A  0x70", 80.01, 186.69,
          ref_at=(80.01, 162.56), val_at=(80.01, 210.82))
xl4, xr4 = U4["VIN"][0], U4["SD0"][0]
# 3V3 rail along y3rail: from xr3 left to TCA, right to the sensor bus
xbus = 205.74
xvin = xl4 - 7.62
wire((xr3, y3rail), (xvin, y3rail), c="3V3")
wire((xvin, y3rail), (xvin, U4["VIN"][1]), U4["VIN"], c="3V3")
junc((xr3, y3rail))
wire((xr3, y3rail), (xbus, y3rail), c="3V3")
wire(U4["RST"], (xl4 - 2.54, U4["RST"][1]), (xl4 - 2.54, U4["VIN"][1]), c="3V3")
junc((xl4 - 2.54, U4["VIN"][1]))
C3 = Part(C_, "C3", "100nF", 41.91, y3rail + 3.81, ref_at=(39.37, y3rail + 2.54), val_at=(39.37, y3rail + 5.08), just="right")
wire((xvin, y3rail), (41.91, y3rail), C3["1"], c="3V3")
junc((xvin, y3rail))
gnd_at(C3["2"], 1.27)
xa = xl4 - 2.54
for a in ("A0", "A1", "A2", "GND"):
    wire(U4[a], (xa, U4[a][1]))
for a in ("A1", "A2"):
    junc((xa, U4[a][1]))
wire((xa, U4["A0"][1]), (xa, U4["GND"][1])); junc((xa, U4["GND"][1]))
gnd_at((xa, U4["GND"][1]), 2.54)
# SDA / SCL from the display (P3 IO19 / IO20)
ySCL, ySDA = 118.11, 120.65
xS2, xS1 = 50.8, 53.34
wire(DSP["P3 IO19"], (xdl - 10.16, DSP["P3 IO19"][1]), (xdl - 10.16, ySDA), (xS1, ySDA), (xS1, U4["SDA"][1]), U4["SDA"], c="SDA")
wire(DSP["P3 IO20"], (xdl - 12.7, DSP["P3 IO20"][1]), (xdl - 12.7, ySCL), (xS2, ySCL), (xS2, U4["SCL"][1]), U4["SCL"], c="SCL")
text("SCL  IO20", 160.02, ySCL - 1.27, 1.4, True, COL["SCL"])
text("SDA  IO19", 160.02, ySDA + 3.3, 1.4, True, COL["SDA"])

# sensor ports (drawn 3V3 / SDA / SCL / GND, header pin numbers 1=3V3 2=GND 3=SDA 4=SCL)
CONN4 = lib_box("Conn_I2C_4", left=("3V3", "SDA", "SCL", "GND"), right=(), w=12.7, fs=1.524,
                nums={"3V3": 1, "GND": 2, "SDA": 3, "SCL": 4})
CONN5 = lib_box("Conn_SPS30_5", left=("5V", "SDA", "SCL", "SEL", "GND"), right=(), w=12.7, fs=1.524,
                nums={"5V": 1, "SDA": 2, "SCL": 3, "SEL": 4, "GND": 5})
xc = 226.06
ports = {0: ("J10", "SHT41-F  0x44", 128.27), 1: ("J11", "SCD41  0x62", 146.05), 2: ("J12", "SGP41  0x59", 163.83),
         3: ("J13", "BME690  0x76/77", 181.61), 6: ("J16", "ADS1115  0x48 (opt.)", 223.52), 7: ("J17", "spare", 241.3)}
J = {}
for ch, (ref, val, y) in ports.items():
    J[ch] = Part(CONN4, ref, val, xc, y + 3.81, ref_at=(xc + 8.89, y + 2.54), val_at=(xc + 8.89, y + 5.08), just="left")
J[4] = Part(CONN5, "J14", "SPS30  0x69  (5 V!)", xc, 203.2 + 5.08, ref_at=(xc + 8.89, 203.2 + 3.81), val_at=(xc + 8.89, 203.2 + 6.35), just="left")
# 3V3 bus down the left side of the ports
ylast = J[7]["3V3"][1]
wire((xbus, y3rail), (xbus, ylast), c="3V3")
for ch, Jp in J.items():
    if ch == 4:
        continue
    p = Jp["3V3"]
    wire((xbus, p[1]), p, c="3V3")
    if p[1] != ylast:
        junc((xbus, p[1]))
    wire(Jp["GND"], (Jp["GND"][0] - 2.54, Jp["GND"][1]))
    gnd_at((Jp["GND"][0] - 2.54, Jp["GND"][1]), 2.54)
J14 = J[4]
pwr("+5V_LOAD", J14["5V"][0] - 5.08, J14["5V"][1] - 2.54)
wire(J14["5V"], (J14["5V"][0] - 5.08, J14["5V"][1]), (J14["5V"][0] - 5.08, J14["5V"][1] - 2.54), c="5VL")
wire(J14["SEL"], (J14["SEL"][0] - 1.27, J14["SEL"][1]), (J14["SEL"][0] - 1.27, J14["GND"][1]))
junc((J14["SEL"][0] - 1.27, J14["GND"][1]))
wire(J14["GND"], (J14["GND"][0] - 2.54, J14["GND"][1]))
gnd_at((J14["GND"][0] - 2.54, J14["GND"][1]), 2.54)

# fan-out: TCA channel pins -> ports (no crossings inside each group)
base = xr4 + 12.7
slot_up = {0: 0, 1: 1, 2: 2, 3: 3}          # ports above their TCA pins: top port = innermost
slot_dn = {7: 0, 6: 1, 4: 2}                # ports below: bottom port = innermost
for ch in range(8):
    if ch == 5:
        continue
    if ch in slot_up:
        xsd = base + slot_up[ch] * 7.62; xsc = xsd + 2.54
    else:
        xsc = base + slot_dn[ch] * 7.62; xsd = xsc + 2.54
    Jp = J[ch]
    wire(U4[f"SD{ch}"], (xsd, U4[f"SD{ch}"][1]), (xsd, Jp["SDA"][1]), Jp["SDA"], c="SDA")
    wire(U4[f"SC{ch}"], (xsc, U4[f"SC{ch}"][1]), (xsc, Jp["SCL"][1]), Jp["SCL"], c="SCL")
# SPS30 pull-ups R1/R2 on SD4/SC4 (SPS30 has none), up to the 3V3 bus
for k, (R_ref, pin) in enumerate((("R1", "SDA"), ("R2", "SCL"))):
    xR = 182.88 + k * 7.62
    yrow = J14[pin][1]
    Rr = Part(R_, R_ref, "4.7k", xR, J14["SDA"][1] - 8.89, ref_at=(xR + 1.905, J14["SDA"][1] - 10.16), val_at=(xR + 1.905, J14["SDA"][1] - 7.62), just="left")
    wire(Rr["2"], (xR, yrow), c="SDA" if pin == "SDA" else "SCL")
    junc((xR, yrow))
    pwr("+3V3_SENS", xR, Rr["1"][1] - 1.27) if k == 0 else None
    if k == 1:
        wire((xR, Rr["1"][1] - 1.27), (xR - 7.62, Rr["1"][1] - 1.27), c="3V3")
        junc((xR - 7.62, Rr["1"][1] - 1.27))
    wire(Rr["1"], (xR, Rr["1"][1] - 1.27), c="3V3")
# CH5 -> INA226 (long wire up the left of the fan-out)
xsd5, xsc5 = xr4 + 5.08, xr4 + 7.62
yI = 105.41
wire(U4["SD5"], (xsd5, U4["SD5"][1]), (xsd5, yI), (U3["SDA"][0] + 5.08, yI), (U3["SDA"][0] + 5.08, U3["SDA"][1]), U3["SDA"], c="SDA")
wire(U4["SC5"], (xsc5, U4["SC5"][1]), (xsc5, yI + 2.54), (U3["SCL"][0] + 7.62, yI + 2.54), (U3["SCL"][0] + 7.62, U3["SCL"][1]), U3["SCL"], c="SCL")
text("CH5 -> INA226", xsd5 + 1.27, yI - 1.27, 1.27, True, NAVY)

# notes
text("Sensors sit in the PETG chamber on cables; check each module's pin order before crimping.\n"
     "Firmware: fan active-HIGH (fanRelayActiveLow = false), select the TCA channel before each read, SD card disabled.\n"
     "DO NOT USE: IO18 (GT911 touch INT), IO35-37 (PSRAM), P4 3V3 (not a supply). Leave the micro-SD slot empty.",
     20.32, 256.54, 1.27, False, GREY)
# ====================================================================== write
emit_wires()
hdr = (f'(kicad_sch (version 20230121) (generator eeschema)\n  (uuid {ROOT})\n  (paper "A3")\n'
       f'  (title_block (title "VOC / E-Nose Rev A v3 - carrier board") (date "2026-12-23") (rev "v3")\n'
       f'    (company "paper_sensor_VOC - Naresuan University")\n'
       f'    (comment 1 "JC8048W550C ESP32-S3 + TCA9548A + INA226 + LR7843 + PC817")\n'
       f'    (comment 2 "Pin order of P1-P4 from Guition pin table: verify before soldering"))\n')
body = "  (lib_symbols\n" + "\n".join(lib.values()) + "\n  )\n" + "\n".join(items)
tail = f'\n  (sheet_instances (path "/" (page "1")))\n)\n'
OUT.mkdir(parents=True, exist_ok=True)
(OUT / f"{PROJECT}.kicad_sch").write_text(hdr + body + tail, encoding="utf-8")
(OUT / f"{PROJECT}.kicad_pro").write_text('{"meta": {"filename": "%s.kicad_pro", "version": 1}}\n' % PROJECT, encoding="utf-8")
print("wrote", OUT / f"{PROJECT}.kicad_sch")
