#!/usr/bin/env python3
"""Rev A v3 — component-level schematic (real symbols + wires), drawn with schemdraw.

Usage: python3 schematic_v3.py [outdir]   → RevA_v3_Schematic.svg
"""
import sys
from pathlib import Path
import schemdraw
import schemdraw.elements as elm

OUT = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).parent
schemdraw.config(fontsize=10, font="DejaVu Sans", lw=1.2)

RED, BLU, GRN, ORG, PUR, GRY = "#b91c1c", "#1d4ed8", "#15803d", "#b45309", "#6d28d9", "#475569"


def W(d, *pts, color="black"):
    """Wire through absolute points."""
    for a, b in zip(pts, pts[1:]):
        d.add(elm.Line(color=color).at(a).to(b))


def dot(d, p):
    d.add(elm.Dot().at(p))


def gnd(d, p, down=0.6):
    d.add(elm.Line().at(p).down(down))
    d.add(elm.Ground())


def rail(d, p, name, color=RED, up=0.6):
    d.add(elm.Line(color=color).at(p).up(up))
    d.add(elm.Vdd(color=color).label(name, fontsize=9, color=color))


def tag(d, p, name, side="right", color="black"):
    """Net label flag at point p."""
    t = elm.Tag(color=color).at(p).label(name, fontsize=9, color=color)
    t = t.right() if side == "right" else t.left()
    d.add(t)


def ic(d, at, title, left=(), right=(), top=(), bot=(), w=3.2, sp=0.6, color="black"):
    pins = []
    for side, names in (("L", left), ("R", right), ("T", top), ("B", bot)):
        seq = list(reversed(names)) if side in ("L", "R") else list(names)
        for n in seq:
            pins.append(elm.IcPin(name=n, side=side))
    n = max(len(left), len(right), 1)
    h = (n + 1) * sp
    e = elm.Ic(pins=pins, size=(w, h), pinspacing=sp, edgepadH=0.4, edgepadW=0.4,
               leadlen=0.5, color=color, plblsize=9).right().at(at).anchor("center")
    e.label(title, loc="top", fontsize=11, color=color)
    d.add(e)
    return e


def P(e, name):
    return e.absanchors[name]


def box(d, x1, y1, x2, y2, title, color):
    d.add(elm.Line(color=color, ls="--", lw=0.9).at((x1, y1)).to((x2, y1)))
    d.add(elm.Line(color=color, ls="--", lw=0.9).at((x2, y1)).to((x2, y2)))
    d.add(elm.Line(color=color, ls="--", lw=0.9).at((x2, y2)).to((x1, y2)))
    d.add(elm.Line(color=color, ls="--", lw=0.9).at((x1, y2)).to((x1, y1)))
    d.add(elm.Label().at((x1 + 0.2, y1 - 0.35)).label(title, fontsize=11, color=color, halign="left"))


with schemdraw.Drawing(show=False) as d:
    d.config(unit=2)

    # ===================================================== POWER (top-left)
    box(d, -1, 27, 33, 12.5, "POWER — 12 V in, protection, Mini560 5 V / 3.3 V, INA226 load monitor", RED)
    J1 = d.add(elm.Header(rows=2, pinsright=["+12V", "GND"], shownumber=False).right().at((1, 23)).anchor("pin1")
               .label("J1\nDC 12V\n2P screw", loc="lft", fontsize=9))
    p_in = P(J1, "pin1")
    d.add(elm.Line().at(p_in).right(0.8))
    F1 = d.add(elm.Fuse().right().label("F1\n2 A", fontsize=9))
    D1 = d.add(elm.Schottky().right().label("D1 SS34", fontsize=9))
    n12 = D1.end
    d.add(elm.Line(color=RED).at(n12).right(1.5))
    n12b = d.here
    dot(d, n12)
    TVS = d.add(elm.Zener().at(n12).down(2.5).reverse().label("TVS1\nSMBJ15A", loc="bot", fontsize=9))
    gnd(d, TVS.end, 0.3)
    dot(d, n12b)
    C0 = d.add(elm.Capacitor(polar=True).at(n12b).down(2.5).label("C0\n100µ/25V", loc="bot", fontsize=9))
    gnd(d, C0.end, 0.3)
    gnd(d, P(J1, "pin2"), 0.4)
    d.add(elm.Label().at((n12[0] + 0.2, n12[1] + 0.5)).label("+12V_P", fontsize=10, color=RED, halign="left"))

    # Mini560 5V
    U1 = ic(d, (14.5, 22.2), "U1 Mini560 5V", left=["IN+", "IN-"], right=["OUT+", "OUT-"], w=2.6, sp=1.0, color=RED)
    U2 = ic(d, (14.5, 16.2), "U2 Mini560 3.3V", left=["IN+", "IN-"], right=["OUT+", "OUT-"], w=2.6, sp=1.0, color=ORG)
    bus12x = 10.2
    W(d, n12b, (bus12x, n12b[1]), (bus12x, P(U1, "IN+")[1]), P(U1, "IN+"), color=RED)
    dot(d, (bus12x, P(U1, "IN+")[1]))
    W(d, (bus12x, P(U1, "IN+")[1]), (bus12x, P(U2, "IN+")[1]), P(U2, "IN+"), color=RED)
    for u in (U1, U2):
        W(d, P(u, "IN-"), (P(u, "IN-")[0] - 0.6, P(u, "IN-")[1]))
        gnd(d, (P(u, "IN-")[0] - 0.6, P(u, "IN-")[1]), 0.3)
        W(d, P(u, "OUT-"), (P(u, "OUT-")[0] + 0.6, P(u, "OUT-")[1]))
        gnd(d, (P(u, "OUT-")[0] + 0.6, P(u, "OUT-")[1]), 0.3)

    # 5V_SYS node + C1
    o5 = P(U1, "OUT+")
    n5 = (o5[0] + 2.0, o5[1])
    W(d, o5, n5, color=RED)
    dot(d, n5)
    C1 = d.add(elm.Capacitor(polar=True).at(n5).down(2.2).label("C1\n470µ/16V", loc="bot", fontsize=9))
    gnd(d, C1.end, 0.3)
    W(d, n5, (n5[0] + 2.4, n5[1]), color=RED)
    n5b = (n5[0] + 2.4, n5[1])
    dot(d, n5b)
    rail(d, n5b, "+5V_SYS", RED)
    # 3V3 node + C2
    o3 = P(U2, "OUT+")
    n3 = (o3[0] + 2.0, o3[1])
    W(d, o3, n3, color=ORG)
    dot(d, n3)
    C2 = d.add(elm.Capacitor(polar=True).at(n3).down(2.2).label("C2\n100µ/10V", loc="bot", fontsize=9))
    gnd(d, C2.end, 0.3)
    W(d, n3, (n3[0] + 2.4, n3[1]), color=ORG)
    rail(d, (n3[0] + 2.4, n3[1]), "+3V3_SENS", ORG)

    # INA226 on load branch
    U3 = ic(d, (27.5, 19.5), "U3 INA226  0x40", left=["VIN+", "VIN-", "VCC", "GND"], right=["SCL", "SDA", "ALE"],
            w=2.8, sp=0.9, color="#7c2d12")
    W(d, n5b, (n5b[0] + 0, P(U3, "VIN+")[1]), P(U3, "VIN+"), color=RED)
    vm = P(U3, "VIN-")
    W(d, vm, (vm[0] - 1.6, vm[1]), color="#f15a24")
    tag(d, (vm[0] - 1.6, vm[1]), "+5V_LOAD", side="left", color="#f15a24")
    vc = P(U3, "VCC")
    W(d, vc, (vc[0] - 1.0, vc[1]), color=ORG)
    tag(d, (vc[0] - 1.0, vc[1]), "+3V3_SENS", side="left", color=ORG)
    gnd(d, P(U3, "GND"), 0.3)
    tag(d, P(U3, "SCL"), "SC5", color=PUR)
    tag(d, P(U3, "SDA"), "SD5", color=BLU)
    pa_ = P(U3, "ALE")
    d.add(elm.Label().at((pa_[0] + 0.35, pa_[1])).label("×  nc", fontsize=8, color=RED, halign="left"))
    d.add(elm.Label().at((24.5, 14.6)).label("shunt R100 → 0.82 A max\nmeasures SPS30 + fans only;\ndisplay is fed from +5V_SYS",
                                           fontsize=8, color=GRY, halign="left"))

    # ===================================================== DISPLAY (top-right)
    box(d, 34, 27, 58, 12.5, "JC8048W550C (ESP32-S3) — connectors used, MX1.25 → Dupont cables to H1–H4", BLU)
    DSP = ic(d, (41.5, 19.8), "JC8048W550C",
             right=["P1·5V", "P1·GND", "P1·TX", "P1·RX", "P2·IO19", "P2·IO11", "P2·IO12", "P2·IO13",
                    "P3·IO17", "P3·IO18", "P3·IO20", "P3·IO19", "P4·GND", "P4·3V3", "P4·IO17", "P4·IO18"],
             w=4.2, sp=0.62, color=BLU)
    xR = P(DSP, "P1·5V")[0]

    def nc(name):
        p = P(DSP, name)
        d.add(elm.Label().at((p[0] + 0.35, p[1])).label("×  nc", fontsize=8, color=RED, halign="left"))

    for n in ("P1·TX", "P1·RX", "P2·IO19", "P3·IO17", "P3·IO18", "P4·3V3", "P4·IO18"):
        nc(n)
    W(d, P(DSP, "P1·5V"), (xR + 2.5, P(DSP, "P1·5V")[1]), color=RED)
    rail(d, (xR + 2.5, P(DSP, "P1·5V")[1]), "+5V_SYS", RED, 0.3)
    for g in ("P1·GND", "P4·GND"):
        W(d, P(DSP, g), (xR + 1.6, P(DSP, g)[1]))
        gnd(d, (xR + 1.6, P(DSP, g)[1]), 0.2)
    R4 = None
    pa = P(DSP, "P2·IO11")
    W(d, pa, (xR + 4.0, pa[1]), color=ORG)
    tag(d, (xR + 4.0, pa[1]), "ALARM", color=ORG)
    for n in ("P2·IO12", "P2·IO13"):
        p = P(DSP, n)
        d.add(elm.Label().at((p[0] + 0.35, p[1])).label("spare", fontsize=8, color=GRY, halign="left"))
    for n, net, col in (("P3·IO20", "SCL", PUR), ("P3·IO19", "SDA", BLU), ("P4·IO17", "FAN_PWM", GRN)):
        p = P(DSP, n)
        W(d, p, (xR + 4.0, p[1]), color=col)
        tag(d, (xR + 4.0, p[1]), net, color=col)
    d.add(elm.Label().at((50.5, 24.8)).label(
        "DO NOT USE\nIO18 = GT911 touch INT\nIO35–37 = octal PSRAM\nP4 3V3 is not a supply\n\n"
        "IO19/IO20 shared with GT911\n(0x5D, 4.7k pull-ups on board)\n\nIO11 = TF card line →\nleave micro-SD slot EMPTY",
        fontsize=8, color=RED, halign="left", valign="top"))

    # ===================================================== I2C MUX + SENSORS (bottom-left)
    box(d, -1, 11.5, 37, -10.5, "I2C — TCA9548A 0x70 (A0–A2 → GND) and sensor ports J10–J17 (2.54 mm headers)", "#1e3a8a")
    tl = ["VIN", "SDA", "SCL", "RST", "A0", "A1", "A2", "GND"]
    tr = ["SD0", "SC0", "SD1", "SC1", "SD2", "SC2", "SD3", "SC3", "SD4", "SC4", "SD5", "SC5", "SD6", "SC6", "SD7", "SC7"]
    U4 = ic(d, (6.5, 0.5), "U4 TCA9548A", left=tl, right=tr, w=3.0, sp=0.55, color="#1e3a8a")
    xl = P(U4, "VIN")[0]
    W(d, P(U4, "VIN"), (xl - 1.4, P(U4, "VIN")[1]), color=ORG)
    rail(d, (xl - 1.4, P(U4, "VIN")[1]), "+3V3_SENS", ORG, 0.3)
    tag(d, P(U4, "SDA"), "SDA", side="left", color=BLU)
    tag(d, P(U4, "SCL"), "SCL", side="left", color=PUR)
    W(d, P(U4, "RST"), (xl - 0.9, P(U4, "RST")[1]))
    d.add(elm.Label().at((xl - 1.0, P(U4, "RST")[1])).label("→3V3 (pull-up\n on module)", fontsize=7, color=GRY, halign="right"))
    yA = [P(U4, a)[1] for a in ("A0", "A1", "A2", "GND")]
    xa = xl - 0.7
    for a in ("A0", "A1", "A2", "GND"):
        W(d, P(U4, a), (xa, P(U4, a)[1]))
        if a != "A0":
            dot(d, (xa, P(U4, a)[1]))
    W(d, (xa, yA[0]), (xa, yA[3]))
    gnd(d, (xa, yA[3]), 0.3)
    d.add(elm.Label().at((1.2, -9.2)).label("100 nF at VIN (C3)", fontsize=8, color=GRY, halign="left"))
    xr = P(U4, "SD0")[0]
    for i in range(8):
        if i == 5:
            continue
        for s, col in (("SD", BLU), ("SC", PUR)):
            p = P(U4, f"{s}{i}")
            W(d, p, (xr + 0.9, p[1]), color=col)
            tag(d, (xr + 0.9, p[1]), f"{s}{i}", color=col)
    tag(d, P(U4, "SD5"), "SD5 (→U3)", color=BLU)
    tag(d, P(U4, "SC5"), "SC5 (→U3)", color=PUR)

    ports = [("J10", "CH0", "SHT41-F 0x44"), ("J11", "CH1", "SCD41 0x62"), ("J12", "CH2", "SGP41 0x59"),
             ("J13", "CH3", "BME690 0x76/77"), ("J16", "CH6", "ADS1115 0x48 (opt.)"), ("J17", "CH7", "spare")]
    for k, (j, ch, name) in enumerate(ports):
        x = 17.5 + (k % 3) * 6.3
        y = 8.6 - (k // 3) * 6.4
        n = int(ch[2])
        H = d.add(elm.Header(rows=4, pinsright=["3V3", "GND", "SDA", "SCL"], shownumber=False)
                  .at((x, y)).anchor("pin1").label(f"{j}  {name}", loc="top", fontsize=9))
        W(d, P(H, "pin1"), (x - 2.0, P(H, "pin1")[1]), color=ORG)
        rail(d, (x - 2.0, P(H, "pin1")[1]), "+3V3", ORG, 0.25)
        W(d, P(H, "pin2"), (x - 0.6, P(H, "pin2")[1]))
        gnd(d, (x - 0.6, P(H, "pin2")[1]), 1.6)
        for pn, net, col in (("pin3", f"SD{n}", BLU), ("pin4", f"SC{n}", PUR)):
            pp = P(H, pn)
            W(d, pp, (x - 1.3, pp[1]), color=col)
            tag(d, (x - 1.3, pp[1]), net, side="left", color=col)

    # SPS30 with pull-ups
    xs, ys = 20.5, -4.6
    J14 = d.add(elm.Header(rows=5, pinsright=["5V", "SDA", "SCL", "SEL", "GND"], shownumber=False)
                .at((xs, ys)).anchor("pin1").label("J14  SPS30 0x69 — 5 V supply, SEL→GND = I2C", loc="top", fontsize=9))
    W(d, P(J14, "pin1"), (xs - 2.0, P(J14, "pin1")[1]), color="#f15a24")
    tag(d, (xs - 2.0, P(J14, "pin1")[1]), "+5V_LOAD", side="left", color="#f15a24")
    sda, scl = P(J14, "pin2"), P(J14, "pin3")
    W(d, sda, (xs - 4.4, sda[1]), color=BLU)
    tag(d, (xs - 4.4, sda[1]), "SD4", side="left", color=BLU)
    W(d, scl, (xs - 4.4, scl[1]), color=PUR)
    tag(d, (xs - 4.4, scl[1]), "SC4", side="left", color=PUR)
    dot(d, (xs - 2.2, sda[1]))
    dot(d, (xs - 3.2, scl[1]))
    R1 = d.add(elm.Resistor().at((xs - 2.2, sda[1])).down(2.4).label("R1\n4.7k", loc="bot", fontsize=8))
    R2 = d.add(elm.Resistor().at((xs - 3.2, scl[1])).down(1.8).label("R2\n4.7k", loc="top", fontsize=8))
    W(d, R2.end, (R2.end[0], R1.end[1]), R1.end, color=ORG)
    d.add(elm.Line(color=ORG).at(R1.end).down(0.4))
    d.add(elm.Vdd(color=ORG).flip().label("+3V3_SENS", loc="bot", fontsize=8, color=ORG))
    W(d, P(J14, "pin4"), (xs - 0.9, P(J14, "pin4")[1]), (xs - 0.9, P(J14, "pin5")[1]))
    W(d, P(J14, "pin5"), (xs - 0.9, P(J14, "pin5")[1]))
    gnd(d, (xs - 0.9, P(J14, "pin5")[1]), 0.3)

    # ===================================================== FAN DRIVER (bottom-middle)
    box(d, 38, 11.5, 58, -1.0, "FAN — IO17 PWM → LR7843 isolated MOSFET (PWM ≤ 1 kHz), fans in chamber 2", GRN)
    U5 = ic(d, (44.5, 5.2), "U5 LR7843 module", left=["PWM+", "PWM-", "DC+", "DC-"], right=["OUT+", "OUT-"],
            w=3.0, sp=1.0, color=GRN)
    xl5 = P(U5, "PWM+")[0]
    pw = P(U5, "PWM+")
    W(d, pw, (xl5 - 2.2, pw[1]), color=GRN)
    tag(d, (xl5 - 2.2, pw[1]), "FAN_PWM", side="left", color=GRN)
    dot(d, (xl5 - 1.0, pw[1]))
    R3 = d.add(elm.Resistor().at((xl5 - 1.0, pw[1])).down(1.0).label("R3 10k", loc="bot", fontsize=8))
    gnd(d, R3.end, 0.05)
    W(d, P(U5, "PWM-"), (xl5 - 0.5, P(U5, "PWM-")[1]))
    gnd(d, (xl5 - 0.5, P(U5, "PWM-")[1]), 0.3)
    dcp = P(U5, "DC+")
    W(d, dcp, (xl5 - 2.2, dcp[1]), color="#f15a24")
    tag(d, (xl5 - 2.2, dcp[1]), "+5V_LOAD", side="left", color="#f15a24")
    W(d, P(U5, "DC-"), (xl5 - 0.5, P(U5, "DC-")[1]))
    gnd(d, (xl5 - 0.5, P(U5, "DC-")[1]), 0.3)
    op, om = P(U5, "OUT+"), P(U5, "OUT-")
    xm = op[0] + 1.2
    W(d, op, (xm + 5.4, op[1]), color=RED)
    W(d, om, (xm + 0.0, om[1]), (xm, om[1] - 2.6), (xm + 5.4, om[1] - 2.6))
    for k, (jn, x) in enumerate((("J21 FAN1", xm + 2.0), ("J22 FAN2", xm + 5.4))):
        top = (x, op[1])
        dot(d, top)
        M = d.add(elm.Motor().at(top).down(op[1] - (om[1] - 2.6)).label(jn, loc="bot", fontsize=8))
        dot(d, (x, om[1] - 2.6))
        dd = d.add(elm.Diode().at((x - 0.9, om[1] - 2.6)).up(op[1] - (om[1] - 2.6)).label(f"D{2+k}\n1N5819", loc="top", fontsize=7))
        W(d, (x - 0.9, op[1]), top, color=RED)
        W(d, (x - 0.9, om[1] - 2.6), (x, om[1] - 2.6))

    # ===================================================== ALARM (bottom-right)
    box(d, 38, -2.0, 58, -10.5, "ALARM — IO11 → PC817 (4CH module, CH1) → J30 isolated → OFF-board SSR box", ORG)
    xa0, ya0 = 41.0, -5.0
    W(d, (xa0 - 2.0, ya0), (xa0, ya0), color=ORG)
    tag(d, (xa0 - 2.0, ya0), "ALARM", side="left", color=ORG)
    dot(d, (xa0 - 0.8, ya0))
    R4 = d.add(elm.Resistor().at((xa0 - 0.8, ya0)).down(1.6).label("R4 10k", loc="bot", fontsize=8))
    gnd(d, R4.end, 0.2)
    Rm = d.add(elm.Resistor().at((xa0, ya0)).right(1.8).label("1k\n(on module)", fontsize=7))
    OC = d.add(elm.Optocoupler().right().at((Rm.end[0] + 0.2, ya0 + 0.0)).anchor("anode").label("U6 PC817 CH1", loc="top", fontsize=9))
    W(d, Rm.end, OC.absanchors["anode"], color=ORG)
    gnd(d, OC.absanchors["cathode"], 0.3)
    col = OC.absanchors["collector"]
    emi = OC.absanchors["emitter"]
    J30 = d.add(elm.Header(rows=2, pinsright=["OUT", "COM"], shownumber=False).right().at((col[0] + 3.0, col[1])).anchor("pin1")
                .label("J30 isolated alarm out", loc="top", fontsize=8))
    W(d, col, P(J30, "pin1"), color=GRY)
    W(d, emi, (emi[0] + 1.2, emi[1]), (emi[0] + 1.2, P(J30, "pin2")[1]), P(J30, "pin2"), color=GRY)
    d.add(elm.Label().at((50.3, -6.0)).label(
        "J30 → G3MB-202P SSR (own 5 V)\n→ siren / beacon, AC only, 2 A\nseparate enclosure + fuse + earth\n"
        "System ALERTS only — it never\nswitches factory fans.", fontsize=8, color=RED, halign="left", valign="top"))

    # ===================================================== notes / title
    d.add(elm.Label().at((-1, -11.5)).label(
        "Net names: +12V_P, +5V_SYS, +5V_LOAD (after INA226 shunt), +3V3_SENS (Mini560 3.3 V — never tie to display 3V3), "
        "SDA/SCL = IO19/IO20, SDn/SCn = TCA channel n, FAN_PWM = IO17, ALARM = IO11.   "
        "Pin order of P1–P4 taken from the Guition pin table: CHECK the silkscreen before soldering.",
        fontsize=9, color=GRY, halign="left", valign="top"))
    d.add(elm.Label().at((-1, 28.2)).label(
        "VOC / E-Nose  Rev A v3 — carrier board schematic   (JC8048W550C ESP32-S3 · TCA9548A · INA226 · LR7843 · PC817)",
        fontsize=15, halign="left"))
    d.save(str(OUT / "RevA_v3_Schematic.svg"))
    print("saved", OUT / "RevA_v3_Schematic.svg")
