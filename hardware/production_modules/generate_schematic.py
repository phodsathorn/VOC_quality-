"""Generate an editable EasyEDA Standard exchange schematic and SVG preview.
Import the JSON into EasyEDA Pro via File > Import > EasyEDA(Standard).
Connector numbers specify our carrier harness, not arbitrary module pin order.
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path
import sys

OUT = Path(__file__).resolve().parent
TOOLS_DIR = OUT.parent / "tools"
if str(TOOLS_DIR) not in sys.path:
    sys.path.insert(0, str(TOOLS_DIR))

from cli_check import write_or_check  # noqa: E402
from easyeda_primitives import Sheet  # noqa: E402

NAME = "VOC_Production_Modules_RevA"


def build_outputs() -> tuple[Sheet, dict[str, str]]:
    sheet = Sheet()
    text = sheet.text
    line = sheet.line
    wire = sheet.wire
    label = sheet.label
    pin = sheet.pin
    lib = sheet.lib
    module = sheet.module
    passive = sheet.passive
    zone = sheet.zone
    uid = sheet.uid

    text(40, 48, "VOC / E-NOSE - PRODUCTION MODULE CARRIER", 25, bold=True)
    text(40, 78, "REV A | 2026-10-13 | ESP32-WROOM-32 DevKit | Editable schematic - module interfaces", 13)
    text(40, 104, "Harness pin numbers are carrier-side assignments. Match each purchased module by SIGNAL NAME; footprints pending.", 12, "#a34b15")

    zone(40, 140, 730, 460, "01  POWER: precision 5V input + 3.3V sensors")
    module("J1", "5.00V +/-0.10V regulated input", 190, 225, [(1, "+5V IN", "5V_IN"), (2, "GND", "GND")], 240)
    passive("F1", "3A fuse - final rating by load", 550, 245, "5V_IN", "5V_FUSED", "F")
    passive("SW1", "Power switch >=3A", 550, 320, "5V_FUSED", "5V_SYS", "SW")
    module("U2", "AP2112K-3.3TRG1", 190, 395, [(1, "VIN", "5V_SYS"), (2, "GND", "GND"), (3, "EN", "5V_SYS"), (4, "NC", None), (5, "VOUT", "3V3_SENS")], 225)
    passive("C1", "100uF / 10V", 550, 400, "5V_SYS", "GND", "C")
    passive("C2", "1uF X7R / 10V (VIN)", 550, 475, "5V_SYS", "GND", "C")
    passive("C3", "4.7uF X7R / 10V (VOUT)", 550, 550, "3V3_SENS", "GND", "C")

    zone(40, 630, 730, 550, "02  ESP32 controller - logical DevKit interface")
    module("U1", "ESP32-WROOM-32 DevKit (NOT S3)", 230, 720, [
        ("VIN", "VIN / 5V", "5V_SYS"), ("GND", "GND", "GND"), ("21", "GPIO21 SDA1", "I2C1_SDA"), ("22", "GPIO22 SCL1", "I2C1_SCL"),
        ("32", "GPIO32 SDA2", "I2C2_SDA"), ("13", "GPIO13 SCL2", "I2C2_SCL"), ("16", "GPIO16 RX2", "O3_TX"), ("17", "GPIO17 TX2", "O3_RX"),
        ("18", "GPIO18 RX1", "CO_TX"), ("19", "GPIO19 TX1", "CO_RX"), ("25", "GPIO25 OUT", "FAN_IN_EN"), ("26", "GPIO26 OUT", "FAN_OUT_EN")], 260)
    text(520, 760, "MCU uses onboard", 11); text(520, 782, "3.3V regulator.", 11)
    text(520, 820, "Do not join DevKit", 11); text(520, 842, "3V3 output to LDO.", 11)
    text(520, 880, "UART0 remains USB", 11); text(520, 902, "programming/debug.", 11)
    text(520, 940, "Header positions vary:", 11); text(520, 962, "wire by GPIO labels.", 11)
    text(520, 1000, "External power + USB:", 11); text(520, 1022, "use USB data-only", 11); text(520, 1044, "or verified isolation.", 11)

    zone(810, 140, 710, 660, "03  I2C1 sensor modules - GPIO21 / GPIO22")
    module("J2", "SHT40 module / 0x44", 970, 225, [(1, "3V3", "3V3_SENS"), (2, "GND", "GND"), (3, "SDA", "I2C1_SDA"), (4, "SCL", "I2C1_SCL")], 200)
    module("J3", "SGP41 module / 0x59", 970, 440, [(1, "3V3", "3V3_SENS"), (2, "GND", "GND"), (3, "SDA", "I2C1_SDA"), (4, "SCL", "I2C1_SCL")], 200)
    module("J4", "BME680 module / 0x76", 970, 650, [(1, "3V3", "3V3_SENS"), (2, "GND", "GND"), (3, "SDA", "I2C1_SDA"), (4, "SCL", "I2C1_SCL")], 200)
    passive("R1", "4.7k pull-up (DNP if on modules)", 1330, 265, "3V3_SENS", "I2C1_SDA")
    passive("R2", "4.7k pull-up (DNP if on modules)", 1330, 340, "3V3_SENS", "I2C1_SCL")
    passive("C4", "100nF near J2", 1330, 455, "3V3_SENS", "GND", "C")
    passive("C5", "100nF near J3", 1330, 530, "3V3_SENS", "GND", "C")
    passive("C6", "100nF near J4", 1330, 650, "3V3_SENS", "GND", "C")
    text(1210, 717, "BME680: I2C mode", 11); text(1210, 740, "CSB high, SDO low", 11); text(1210, 763, "on the module.", 11)

    zone(1560, 140, 780, 370, "04  SPS30 particulate sensor - isolated I2C2")
    module("J5", "SPS30 / 0x69 - native pin assignment", 1740, 235, [(1, "VDD 5V", "5V_SYS"), (2, "SDA / RX", "I2C2_SDA"), (3, "SCL / TX", "I2C2_SCL"), (4, "SEL = I2C", "GND"), (5, "GND", "GND")], 260)
    passive("R3", "4.7k to 3.3V", 2150, 270, "3V3_SENS", "I2C2_SDA")
    passive("R4", "4.7k to 3.3V", 2150, 345, "3V3_SENS", "I2C2_SCL")
    passive("C7", "100nF + local module decoupling", 2150, 430, "5V_SYS", "GND", "C")
    text(1580, 475, "Keep I2C cable <=20cm. Pull-ups to 3.3V only. SEL grounded before power-up.", 11)

    zone(1560, 550, 780, 540, "05  Dedicated electrochemical UART modules")
    module("J6", "Winsen ZE03-O3 (range by application)", 1740, 645, [(1, "VCC 5.0V", "5V_SYS"), (2, "GND", "GND"), (3, "TXD -> MCU RX2", "O3_TX"), (4, "RXD <- MCU TX2", "O3_RX")], 290)
    module("J7", "Winsen ZE03-CO (range by application)", 1740, 860, [(1, "VCC 5.0V", "5V_SYS"), (2, "GND", "GND"), (3, "TXD -> MCU RX1", "CO_TX"), (4, "RXD <- MCU TX1", "CO_RX")], 290)
    passive("C8", "100nF near J6", 2190, 690, "5V_SYS", "GND", "C")
    passive("C9", "100nF near J7", 2190, 905, "5V_SYS", "GND", "C")
    text(1580, 1040, "Carrier headers J6/J7 are NOT the ZE03 physical pin order. Use an adapter harness.", 11)
    text(1580, 1065, "ZE03 UART is 3V TTL. Verify RXD 3.3V compatibility on the supplied module revision.", 11)

    zone(810, 840, 710, 280, "06  External ADC - module on I2C1")
    module("J8", "ADS1115 module / 0x48", 970, 925, [(1, "VDD", "3V3_SENS"), (2, "GND", "GND"), (3, "SDA", "I2C1_SDA"), (4, "SCL", "I2C1_SCL")], 180)
    module("J9", "ADS1115 analog header", 1320, 925, [(1, "A0 RED", "ADC_RED"), (2, "A1 OX", "ADC_OX"), (3, "A2 NH3", "ADC_NH3"), (4, "A3 O3 opt.", "ADC_MQ131")], 170)
    text(830, 1105, "ADS1115: ADDR -> GND; ALERT unused; onboard decoupling; PGA +/-4.096V.", 11)

    zone(810, 1150, 1530, 540, "07  MOX array - module interfaces + four protected ADC channels")
    module("J10", "MiCS-6814 ANALOG module (heater circuit onboard)", 980, 1230, [(1, "VCC 5V", "5V_SYS"), (2, "GND", "GND"), (3, "RED / CO", "MICS_RED"), (4, "OX / NO2", "MICS_OX"), (5, "NH3", "MICS_NH3")], 380)
    module("J11", "MQ-131 LOW-CONCENTRATION module (OPTIONAL)", 1760, 1230, [(1, "VCC 5V", "5V_SYS"), (2, "GND", "GND"), (3, "AOUT", "MQ131_AOUT"), (4, "DOUT unused", None)], 430)
    text(830, 1430, "Use only modules rated for 5V with analog outputs <=5.1V. Do not connect 5V directly to a bare MiCS heater.", 11)
    for i, (raw, adc, title) in enumerate([("MICS_RED", "ADC_RED", "RED / CO"), ("MICS_OX", "ADC_OX", "OX / NO2"), ("MICS_NH3", "ADC_NH3", "NH3"), ("MQ131_AOUT", "ADC_MQ131", "MQ131 optional")]):
        xx = 990 + i * 365
        text(xx - 150, 1480, title, 12, bold=True)
        passive(f"R{5+i*2}", "10k 1%", xx, 1525, raw, adc)
        passive(f"R{6+i*2}", "15k 1%", xx, 1590, adc, "GND")
        passive(f"C{10+i}", "100nF", xx, 1655, adc, "GND", "C")

    zone(40, 1220, 730, 570, "08  Two 5V fan outputs - active HIGH control")
    for i, (sig, drain, gate, title) in enumerate([("FAN_IN_EN", "FAN_IN_NEG", "GATE_IN", "INTAKE"), ("FAN_OUT_EN", "FAN_OUT_NEG", "GATE_OUT", "EXHAUST")]):
        xx = 195 + i * 365
        text(xx - 125, 1280, title, 12, bold=True)
        module(f"J{12+i}", "5V fan / <=0.5A", xx, 1320, [(1, "FAN +", "5V_SYS"), (2, "FAN -", drain)], 170)
        # Conventional NMOS symbol; manufacturer SOT-23: G=1, S=2, D=3.
        b: list[str] = []
        for coords in [(xx+20,1465,xx+20,1525),(xx+30,1465,xx+30,1480),(xx+30,1488,xx+30,1502),(xx+30,1510,xx+30,1525),(xx+30,1470,xx+80,1470),(xx+30,1520,xx+80,1520),(xx+80,1470,xx+80,1450),(xx+80,1520,xx+80,1540),(xx+30,1495,xx+80,1495),(xx+80,1495,xx+80,1520),(xx+65,1491,xx+55,1495),(xx+55,1495,xx+65,1499)]:
            line(*coords, target=b)
        pin(xx, 1495, 1, "G", "left", b)
        for px, py, num, name in [(xx + 80, 1430, 3, "D"), (xx + 80, 1560, 2, "S")]:
            dy = 20 if num == 3 else -20
            b.append(f"P~show~0~{num}~{px}~{py}~{90 if dy>0 else 270}~{uid()}~0^^{px}~{py}^^M {px} {py} v {dy}~#8b2635^^0~{px}~{py}~0~{name}~start~Arial~9pt^^1~{px+7}~{py+dy}~0~{num}~start~Arial~7pt^^0~{px}~{py+dy}^^0~M {px} {py}")
            sheet.svg.append(f'<path d="M{px},{py} v{dy}" stroke="#8b2635"/>')
        wire(xx - 110, 1495, xx, 1495); label(xx - 110, 1495, gate)
        wire(xx + 80, 1430, xx + 155, 1430); label(xx + 155, 1430, drain)
        wire(xx + 80, 1560, xx + 155, 1560); label(xx + 155, 1560, "GND")
        lib(f"Q{1+i}", "AO3400A", xx, 1470, b, [(1, "G", gate), (2, "S", "GND"), (3, "D", drain)], "carrier")
        passive(f"R{13+i*2}", "100R gate series", xx + 30, 1620, sig, gate)
        passive(f"R{14+i*2}", "100k gate pull-down", xx + 30, 1690, gate, "GND")
        passive(f"D{1+i}", "SS14 (K to +5V)", xx + 30, 1760, drain, "5V_SYS", "D")

    text(40, 1830, "DESIGN NOTES", 16, bold=True)
    for i, s in enumerate([
        "Module carrier schematic. Final module SKUs, connector footprints and ESP32 header spacing must be confirmed before PCB layout.",
        "Each ADC divider is 0.6 x input: 5.1V -> 3.06V nominal. Include divider loading, resistor tolerance and ADS1115 input impedance in calibration.",
        "Firmware upgrade required: SHT40, SGP41, BME680, SPS30 and dual ZE03 UART drivers; existing firmware targets old sensors.",
        "Collect synchronized raw gas signals + temperature/humidity. ZE03 channels are independent measurements, not automatic certification.",
        "Select a 5V supply with >=3A capacity; verify 4.9-5.1V at ZE03/MiCS under fan start-up load. Keep heater/fan return currents away from ADC ground.",
        "SO2 is not a dedicated measured channel in this revision. Add a ZE03-SO2 plus UART expansion if direct SO2 measurement is required.",
    ]):
        text(40, 1860 + i * 25, s, 11)

    # Validate before writing any output files (PY3).
    assert len({p["reference"] for p in sheet.parts}) == len(sheet.parts)
    assert all(len(v) >= 2 for k, v in sheet.nets.items()), {k: v for k, v in sheet.nets.items() if len(v) < 2}
    assert all(s.split("~")[0] in {"LIB", "W", "N", "T", "R", "O"} for s in sheet.shapes)

    outputs = {
        f"{NAME}.json": sheet.easyeda_json(NAME, 2400, 2040),
        f"{NAME}.svg": sheet.svg_document(2400, 2040),
        "connections.json": json.dumps({"parts": sheet.parts, "nets": sheet.nets}, ensure_ascii=False, indent=2),
    }
    return sheet, outputs


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--check",
        action="store_true",
        help="Render to a temp dir and fail if committed outputs differ.",
    )
    args = parser.parse_args(argv)

    sheet, outputs = build_outputs()
    rc = write_or_check(OUT, outputs, args.check)
    if rc == 0:
        verb = "Verified" if args.check else "Generated"
        print(
            f"{verb} {len(sheet.parts)} symbols, {len(sheet.nets)} named nets, "
            f"{len(sheet.shapes)} schematic objects in {OUT}"
        )
    return rc


if __name__ == "__main__":
    raise SystemExit(main())
