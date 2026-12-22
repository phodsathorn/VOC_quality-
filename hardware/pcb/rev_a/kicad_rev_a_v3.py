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
pins_of = {}    # lib_id -> {pin_number: (px, py, name)}
items = []
nref = {"#PWR": 0}


# ------------------------------------------------------------------ library symbols
def lib_box(name, left=(), right=(), w=15.24, title_gap=0):
    """Module box: pins named; numbers 1..n in order left(top→bottom) then right(top→bottom)."""
    lid = f"revA:{name}"
    n = max(len(left), len(right), 1)
    h = (n + 1) * 2.54
    top = (n - 1) / 2 * 2.54
    pins, pmap, k = [], {}, 1
    for side, names in (("L", left), ("R", right)):
        for i, nm in enumerate(names):
            y = top - i * 2.54
            x = -w / 2 - 2.54 if side == "L" else w / 2 + 2.54
            ang = 0 if side == "L" else 180
            pins.append(f'(pin passive line (at {x:.2f} {y:.2f} {ang}) (length 2.54) '
                        f'(name "{nm}" {F()}) (number "{k}" {F()}))')
            pmap[str(k)] = (x, y, nm)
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
            f'  (property "Reference" "{ref}" (at {g(ra[0])} {g(ra[1])} {fa}) {F(extra=hide_ref + jj)})\n'
            f'  (property "Value" "{value}" (at {g(va[0])} {g(va[1])} {fa}) {F(extra=hv + jj)})\n'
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
    pts = set()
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


# ====================================================================== SHEET (v4: labels instead of long wires)
RED, BLUE, GREEN, ORANGE, NAVY, GREY = (185, 28, 28), (29, 78, 216), (21, 128, 61), (180, 83, 9), (30, 58, 138), (71, 85, 105)


def glabel(name, p, side="R", shape="bidirectional"):
    """Global net label at point p; side R = box extends right of p, L = left."""
    ang, just = (0, "left") if side == "R" else (180, "right")
    x, y = g(p[0]), g(p[1])
    items.append(f'(global_label "{name}" (shape {shape}) (at {x} {y} {ang}) (fields_autoplaced) '
                 f'{F(extra=f" (justify {just})")} (uuid {uid()}) '
                 f'(property "Intersheetrefs" "${{INTERSHEET_REFS}}" (at {x} {y} 0) {F(extra=" hide")}))')


def stub(pin, dx, name, c=None, shape="bidirectional"):
    end = (pin[0] + dx, pin[1])
    wire(pin, end, c=c)
    glabel(name, end, "R" if dx > 0 else "L", shape)


def pwr_left(net, pin, dx=-2.54, c=None):
    """Short stub to the left, then a power/GND symbol pointing left."""
    end = (pin[0] + dx, pin[1])
    wire(pin, end, c=c)
    if net != "GND":      # supply rails: a label box reads cleaner than a sideways arrow
        glabel(net, end, "L", "input")
        return
    nref["#PWR"] += 1
    ang = 270 if net == "GND" else 90
    Part(f"power:{net}", f"#PWR{nref['#PWR']:02d}", net, end[0], end[1], ang,
         val_at=(end[0] - 3.3, end[1]), just="right", hide_val=(net == "GND"))


def pwr_right(net, pin, dx=2.54, c=None):
    end = (pin[0] + dx, pin[1])
    wire(pin, end, c=c)
    nref["#PWR"] += 1
    ang = 90 if net == "GND" else 270
    Part(f"power:{net}", f"#PWR{nref['#PWR']:02d}", net, end[0], end[1], ang,
         val_at=(end[0] + 3.3, end[1]), just="left", hide_val=(net == "GND"))


# ---------------------------------------------------------------- 1. POWER
frame(15.24, 15.24, 196.85, 101.6, "1  POWER  -  12 V in -> protection -> Mini560 5 V / 3.3 V -> INA226 (load branch)", RED)
J1 = Part(lib_box("Conn_DC_IN", left=(), right=("+12V", "GND"), w=7.62), "J1", "DC IN 12V", 25.4, 40.64,
          ref_at=(25.4, 34.29), val_at=(25.4, 46.99))
F1 = Part(FU_, "F1", "2A", 43.18, 39.37, ref_at=(43.18, 35.56), val_at=(43.18, 43.18))
D1 = Part(DS_, "D1", "SS34", 55.88, 39.37, ang=180, ref_at=(55.88, 35.56), val_at=(55.88, 43.18))
wire(J1["+12V"], F1["1"], c="12V")
wire(F1["2"], D1["A"], c="12V")
n12 = (66.04, 39.37)
wire(D1["K"], n12, (101.6, 39.37), c="12V")
junc(n12)
gnd_at(J1["GND"], 5.08)
TVS = Part(DZ_, "TVS1", "SMBJ15A", 66.04, 50.8, ang=270, ref_at=(63.5, 49.53), val_at=(63.5, 52.07), just="right")
wire(n12, TVS["K"], c="12V")
gnd_at(TVS["A"])
junc((76.2, 39.37))
C0 = Part(CP_, "C0", "100uF 25V", 76.2, 50.8, ref_at=(78.74, 49.53), val_at=(78.74, 52.07), just="left")
wire((76.2, 39.37), C0["1"], c="12V")
gnd_at(C0["2"])
text("+12V_P", 83.82, 35.56, 1.4, True, COL["12V"])

U1 = Part(lib_box("Mini560_5V", left=("IN+", "IN-"), right=("OUT+", "OUT-"), w=12.7), "U1", "Mini560 5V", 116.84, 40.64,
          ref_at=(116.84, 34.29), val_at=(116.84, 47.0))
U2 = Part(lib_box("Mini560_3V3", left=("IN+", "IN-"), right=("OUT+", "OUT-"), w=12.7), "U2", "Mini560 3.3V", 116.84, 76.2,
          ref_at=(116.84, 69.85), val_at=(116.84, 82.55))
wire((101.6, 39.37), U1["IN+"], c="12V")
junc((101.6, 39.37))
wire((101.6, 39.37), (101.6, U2["IN+"][1]), U2["IN+"], c="12V")
for u in (U1, U2):
    wire(u["IN-"], (u["IN-"][0] - 2.54, u["IN-"][1]))
    gnd_at((u["IN-"][0] - 2.54, u["IN-"][1]))
    wire(u["OUT-"], (u["OUT-"][0] + 2.54, u["OUT-"][1]))
    gnd_at((u["OUT-"][0] + 2.54, u["OUT-"][1]))
n5 = (139.7, U1["OUT+"][1])
wire(U1["OUT+"], n5, (152.4, n5[1]), c="5V")
junc(n5)
C1 = Part(CP_, "C1", "470uF 16V", 139.7, 55.88, ref_at=(137.16, 54.61), val_at=(137.16, 57.15), just="right")
wire(n5, C1["1"], c="5V")
gnd_at(C1["2"])
junc((152.4, n5[1]))
up_at("+5V_SYS", (152.4, n5[1]), 5.08, c="5V")
n3 = (139.7, U2["OUT+"][1])
wire(U2["OUT+"], n3, (147.32, n3[1]), c="3V3")
junc(n3)
C2 = Part(CP_, "C2", "100uF 10V", 139.7, 87.63, ref_at=(137.16, 86.36), val_at=(137.16, 88.9), just="right")
wire(n3, C2["1"], c="3V3")
gnd_at(C2["2"])
up_at("+3V3_SENS", (147.32, n3[1]), 5.08, c="3V3")

U3 = Part(lib_box("INA226_module", left=("VIN+", "VIN-", "VCC", "GND"), right=("SCL", "SDA", "ALE"), w=12.7),
          "U3", "INA226 0x40", 177.8, 66.04, ref_at=(177.8, 57.15), val_at=(177.8, 76.2))
wire((152.4, n5[1]), (160.02, n5[1]), (160.02, U3["VIN+"][1]), U3["VIN+"], c="5V")
pwr_left("+5V_LOAD", U3["VIN-"], -2.54, c="5VL")
pwr_left("+3V3_SENS", U3["VCC"], -2.54, c="3V3")
pwr_left("GND", U3["GND"], -2.54)
stub(U3["SCL"], 2.54, "SC5", c="SCL")
stub(U3["SDA"], 2.54, "SD5", c="SDA")
nc(U3["ALE"])
text("INA226 shunt 0.1 ohm -> max 0.82 A.\nMeasures only SPS30 + fans (+5V_LOAD).\nThe display takes +5V_SYS directly.", 156.21, 81.28, 1.1, False, GREY)

# ---------------------------------------------------------------- 2. DISPLAY / CONTROLLER
frame(200.66, 15.24, 298.45, 101.6, "2  CONTROLLER  -  JC8048W550C (ESP32-S3)", BLUE)
dpins = ["P1 5V", "P1 GND", "P1 TX", "P1 RX", "P2 IO19", "P2 IO11", "P2 IO12", "P2 IO13",
         "P3 IO17", "P3 IO18", "P3 IO20", "P3 IO19", "P4 GND", "P4 3V3", "P4 IO17", "P4 IO18"]
DSP = Part(lib_box("JC8048W550C", left=(), right=dpins, w=25.4), "U7", "JC8048W550C", 231.14, 58.42,
           ref_at=(231.14, 34.29), val_at=(231.14, 82.55))
xr = DSP["P1 5V"][0]
wire(DSP["P1 5V"], (xr + 5.08, DSP["P1 5V"][1]), c="5V")
pwr("+5V_SYS", xr + 5.08, DSP["P1 5V"][1])
for gp in ("P1 GND", "P4 GND"):
    pwr_right("GND", DSP[gp], 2.54)
for n in ("P1 TX", "P1 RX", "P2 IO19", "P2 IO12", "P2 IO13", "P3 IO17", "P3 IO18", "P4 3V3", "P4 IO18"):
    nc(DSP[n])
stub(DSP["P2 IO11"], 5.08, "ALARM", c="ALM", shape="output")
stub(DSP["P3 IO20"], 5.08, "SCL", c="SCL")
stub(DSP["P3 IO19"], 5.08, "SDA", c="SDA")
stub(DSP["P4 IO17"], 5.08, "FAN_PWM", c="PWM", shape="output")
text("Cables: MX1.25 (display) -> Dupont -> 2.54 header on the carrier.\nP1-P4 pin order from the Guition table: check the silkscreen first.",
     203.2, 88.9, 1.1, False, GREY)

# ---------------------------------------------------------------- 3. NOTES / LEGEND
frame(302.26, 15.24, 405.13, 101.6, "HOW TO READ THIS SHEET", GREY)
text("Arrow-shaped boxes are net labels: two labels with the same name\n(e.g. SDA, FAN_PWM, SD3) are the same wire.\n"
     "Up arrows = supply rail with that name; GND symbols are all one net.\n"
     "x on a pin = intentionally not connected.\n\n"
     "Wire colours: dark red 12V  red +5V_SYS  orange +5V_LOAD\n"
     "yellow +3V3_SENS  blue SDA  purple SCL  green FAN_PWM\n"
     "brown ALARM  grey isolated output\n", 304.8, 22.86, 1.27)
text("DO NOT USE on JC8048W550C\n"
     "- IO18 = GT911 touch INT (driving it breaks touch)\n"
     "- IO35-37 = octal PSRAM\n"
     "- P4 3V3 is not a supply - never tie to +3V3_SENS\n"
     "- IO11/12/13 are TF-card lines: leave the micro-SD slot empty\n"
     "- IO19/IO20 = touch I2C (GT911 0x5D, 4.7k pull-ups on board)", 304.8, 66.04, 1.27, False, RED)

# ---------------------------------------------------------------- 4. I2C
frame(15.24, 106.68, 233.68, 256.54, "4  I2C  -  TCA9548A mux (0x70) and sensor ports (2.54 mm headers, sensors in the PETG chamber)", NAVY)
tl = ["VIN", "SDA", "SCL", "RST", "A0", "A1", "A2", "GND"]
tr = [f"{s}{i}" for i in range(8) for s in ("SD", "SC")]
U4 = Part(lib_box("TCA9548A_module", left=tl, right=tr, w=15.24), "U4", "TCA9548A 0x70", 50.8, 177.8,
          ref_at=(50.8, 154.94), val_at=(50.8, 200.66))
xl4 = U4["VIN"][0]
# VIN + C3 + RST tie
wire(U4["VIN"], (xl4 - 5.08, U4["VIN"][1]), c="3V3")
up_at("+3V3_SENS", (xl4 - 5.08, U4["VIN"][1]), 2.54, c="3V3")
pwr_left("+3V3_SENS", U4["RST"], -2.54, c="3V3")
C3 = Part(C_, "C3", "100nF (at U4 VIN)", 25.4, 135.89, ref_at=(27.94, 134.62), val_at=(27.94, 137.16), just="left")
up_at("+3V3_SENS", C3["1"], 1.27, c="3V3")
gnd_at(C3["2"], 1.27)
stub(U4["SDA"], -10.16, "SDA", c="SDA")
stub(U4["SCL"], -10.16, "SCL", c="SCL")
xa = xl4 - 2.54
for a in ("A0", "A1", "A2", "GND"):
    wire(U4[a], (xa, U4[a][1]))
for a in ("A1", "A2"):
    junc((xa, U4[a][1]))
wire((xa, U4["A0"][1]), (xa, U4["GND"][1]))
junc((xa, U4["GND"][1]))
gnd_at((xa, U4["GND"][1]), 2.54)
for i in range(8):
    stub(U4[f"SD{i}"], 3.81, f"SD{i}", c="SDA")
    stub(U4[f"SC{i}"], 3.81, f"SC{i}", c="SCL")
text("CH5 goes to the INA226\n(power section, labels SD5/SC5).", 66.04, 205.74, 1.1, False, GREY)

CONN4 = lib_box("Conn_I2C_4", left=("3V3", "GND", "SDA", "SCL"), right=(), w=7.62)
CONN5 = lib_box("Conn_SPS30_5", left=("5V", "SDA", "SCL", "SEL", "GND"), right=(), w=7.62)


def sensor_port(ref, value, x, y, ch):
    J = Part(CONN4, ref, value, x, y, ref_at=(x + 5.08, y - 1.27), val_at=(x + 5.08, y + 1.27), just="left")
    pwr_left("+3V3_SENS", J["3V3"], -2.54, c="3V3")
    pwr_left("GND", J["GND"], -2.54)
    stub(J["SDA"], -2.54, f"SD{ch}", c="SDA")
    stub(J["SCL"], -2.54, f"SC{ch}", c="SCL")
    return J


cx1, cx2 = 129.54, 200.66
sensor_port("J10", "SHT41-F  0x44", cx1, 127.0, 0)
sensor_port("J11", "SCD41  0x62", cx1, 157.48, 1)
sensor_port("J12", "SGP41  0x59", cx1, 187.96, 2)
sensor_port("J13", "BME690  0x76/77", cx1, 218.44, 3)
J14 = Part(CONN5, "J14", "SPS30  0x69", cx2, 127.0, ref_at=(cx2 + 5.08, 125.73), val_at=(cx2 + 5.08, 128.27), just="left")
pwr_left("+5V_LOAD", J14["5V"], -2.54, c="5VL")
stub(J14["SDA"], -2.54, "SD4", c="SDA")
stub(J14["SCL"], -2.54, "SC4", c="SCL")
wire(J14["SEL"], (J14["SEL"][0] - 1.27, J14["SEL"][1]), (J14["SEL"][0] - 1.27, J14["GND"][1]))
junc((J14["SEL"][0] - 1.27, J14["GND"][1]))
pwr_left("GND", J14["GND"], -2.54)
text("SPS30: 5 V supply, SEL -> GND selects I2C", cx2 - 20.32, 138.43, 1.1, False, GREY)
sensor_port("J16", "ADS1115  0x48 (optional)", cx2, 187.96, 6)
sensor_port("J17", "spare", cx2, 218.44, 7)
# SPS30 pull-ups (SPS30 has none): R1 SD4 -> 3V3, R2 SC4 -> 3V3
R1 = Part(R_, "R1", "4.7k", 180.34, 157.48, ref_at=(182.88, 156.21), val_at=(182.88, 158.75), just="left")
R2 = Part(R_, "R2", "4.7k", 200.66, 157.48, ref_at=(203.2, 156.21), val_at=(203.2, 158.75), just="left")
for R, net, c in ((R1, "SD4", "SDA"), (R2, "SC4", "SCL")):
    up_at("+3V3_SENS", R["1"], 1.27, c="3V3")
    wire(R["2"], (R["2"][0], R["2"][1] + 2.54), c=c)
    glabel(net, (R["2"][0], R["2"][1] + 2.54), "R")
text("SPS30 I2C pull-ups (to 3.3 V)", 175.26, 144.78, 1.1, False, GREY)
text("Each sensor module: check its pin order before crimping.\nAdd 4.7k pull-ups only on a channel whose module has none.", 20.32, 243.84, 1.1, False, GREY)

# ---------------------------------------------------------------- 5. FAN
frame(238.76, 106.68, 405.13, 175.26, "5  FAN  -  FAN_PWM (IO17) -> LR7843 isolated MOSFET (PWM <= 1 kHz) -> 2 fans in chamber 2", GREEN)
U5 = Part(lib_box("LR7843_module", left=("PWM+", "PWM-", "DC-", "DC+"), right=("OUT+", "OUT-"), w=15.24), "U5", "LR7843 module",
          292.1, 140.97, ref_at=(292.1, 130.81), val_at=(292.1, 151.13))
xp = U5["PWM+"][0]
wire(U5["PWM+"], (xp - 25.4, U5["PWM+"][1]), c="PWM")
glabel("FAN_PWM", (xp - 25.4, U5["PWM+"][1]), "L", "input")
junc((xp - 19.05, U5["PWM+"][1]))
R3 = Part(R_, "R3", "10k", xp - 19.05, U5["PWM+"][1] + 6.35, ref_at=(xp - 21.59, U5["PWM+"][1] + 5.08),
          val_at=(xp - 21.59, U5["PWM+"][1] + 7.62), just="right")
wire((xp - 19.05, U5["PWM+"][1]), R3["1"], c="PWM")
gnd_at(R3["2"], 1.27)
wire(U5["PWM-"], (xp - 2.54, U5["PWM-"][1]), (xp - 2.54, U5["DC-"][1]))
junc((xp - 2.54, U5["DC-"][1]))
pwr_left("GND", U5["DC-"], -2.54)
pwr_left("+5V_LOAD", U5["DC+"], -2.54, c="5VL")
text("R3 keeps the fans OFF while the ESP32 boots.", 246.38, 160.02, 1.1, False, GREY)
yt, yb = U5["OUT+"][1] - 5.08, U5["OUT-"][1] + 12.7
wire(U5["OUT+"], (316.23, U5["OUT+"][1]), (316.23, yt), (383.54, yt), c="5V")
wire(U5["OUT-"], (313.69, U5["OUT-"][1]), (313.69, yb), (383.54, yb))
for k, (x, ref, dref) in enumerate(((345.44, "M1", "D2"), (383.54, "M2", "D3"))):
    ym = (yt + yb) / 2
    M = Part(M_, ref, f"FAN{k+1} (J{21+k})", x, ym, ref_at=(x + 3.81, ym - 1.27), val_at=(x + 3.81, ym + 1.27), just="left")
    wire((x, yt), M["1"], c="5V")
    wire(M["2"], (x, yb))
    D = Part(D_, dref, "1N5819", x - 10.16, ym, ang=270, ref_at=(x - 12.7, ym - 1.27), val_at=(x - 12.7, ym + 1.27), just="right")
    wire((x - 10.16, yt), D["K"], c="5V")
    wire(D["A"], (x - 10.16, yb))
    for p in ((x - 10.16, yt), (x - 10.16, yb)):
        junc(p)
    if k == 0:
        junc((x, yt)); junc((x, yb))

# ---------------------------------------------------------------- 6. ALARM
frame(238.76, 179.07, 405.13, 256.54, "6  ALARM  -  ALARM (IO11) -> PC817 isolation -> J30 -> separate SSR box", ORANGE)
xal, yal = 269.24, 205.74
wire((xal - 12.7, yal), (xal, yal), c="ALM")
glabel("ALARM", (xal - 12.7, yal), "L", "input")
junc((xal - 5.08, yal))
R4 = Part(R_, "R4", "10k", xal - 5.08, yal + 6.35, ref_at=(xal - 7.62, yal + 5.08), val_at=(xal - 7.62, yal + 7.62), just="right")
wire((xal - 5.08, yal), R4["1"], c="ALM")
gnd_at(R4["2"], 1.27)
RM = Part(R_, "R5", "1k (on module)", xal + 5.08, yal, ang=90, ref_at=(xal + 5.08, yal - 2.54), val_at=(xal + 5.08, yal + 2.54))
wire((xal, yal), RM["1"], c="ALM")
OC = Part(OPTO_, "U6", "PC817 (4CH module, CH1)", 299.72, yal + 2.54, ref_at=(299.72, yal - 3.81), val_at=(304.8, yal + 11.43))
wire(RM["2"], OC["A"], c="ALM")
wire(OC["K"], (OC["K"][0] - 2.54, OC["K"][1]))
gnd_at((OC["K"][0] - 2.54, OC["K"][1]), 2.54)
J30 = Part(lib_box("Conn_ALARM_OUT", left=("OUT", "COM"), right=(), w=7.62), "J30", "alarm out (isolated)", 335.28, yal + 3.81,
           ref_at=(335.28, yal - 2.54), val_at=(335.28, yal + 10.16))
wire(OC["C"], (318.77, OC["C"][1]), (318.77, J30["OUT"][1]), J30["OUT"], c="ISO")
wire(OC["E"], (321.31, OC["E"][1]), (321.31, J30["COM"][1]), J30["COM"], c="ISO")
text("J30 -> G3MB-202P SSR (its own 5 V) -> siren / beacon.\nAC only, 2 A, in a separate box with fuse + earth.\n"
     "The system only ALERTS - it never switches the factory fans.", 246.38, 231.14, 1.27, False, RED)
text("R4 keeps the alarm OFF at boot.  PC817 CH2-4 and the 8CH board are spare.", 246.38, 246.38, 1.1, False, GREY)

text("Firmware: fan active-HIGH (fanRelayActiveLow = false) - select the TCA channel before each sensor read - SD card disabled.",
     20.32, 260.35, 1.27)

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
