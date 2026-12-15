"""Current firmware-aligned harness schematic; no assumed physical module footprints."""
from __future__ import annotations

import argparse
import json
from pathlib import Path
import sys

HERE = Path(__file__).resolve().parent
TOOLS_DIR = HERE.parent / "tools"
if str(TOOLS_DIR) not in sys.path:
    sys.path.insert(0, str(TOOLS_DIR))

from cli_check import write_or_check  # noqa: E402
from easyeda_primitives import Sheet  # noqa: E402
from firmware_pins import CURRENT_WROOM32_PINS, assert_firmware_pins  # noqa: E402

OUT = HERE
NAME = "VOC_WROOM32_Current_2026-11-02"
INO_PATH = HERE.parent / "firmware/voc_esp32/voc_esp32.ino"


def build_outputs() -> tuple[Sheet, dict[str, int], dict[str, str]]:
    expected = assert_firmware_pins(INO_PATH, CURRENT_WROOM32_PINS)
    planned_hardware_pins: dict[str, int] = {}

    sheet = Sheet()
    text = sheet.text
    module = sheet.module
    passive = sheet.passive
    zone = sheet.zone

    text(40, 45, "VOC QUALITY - CURRENT ESP32-WROOM-32 MODULE WIRING", 24, bold=True)
    text(40, 78, "2026-12-14 | Firmware v1.3.0-aligned design | 38-pin DevKit + IO expansion documented; actual header geometry unverified", 13)
    text(40, 105, "Harness pin numbers below are DESIGN assignments, except PMS5003 native pins. NOT fabrication-ready. Match module SIGNAL labels.", 12, "#a34b15")

    zone(40, 140, 880, 470, "01 POWER - regulated 5V input; separate sensor 3.3V")
    module("J1", "5V DC regulated / load budget TBD", 190, 235, [(1, "5V IN", "5V_IN"), (2, "GND", "GND")], 280)
    passive("F1", "Fuse: size for wiring + measured load", 670, 250, "5V_IN", "5V_SYS", "F")
    module("U2", "AP2112K-3.3TRG1 / sensor rail", 190, 400, [(1, "VIN", "5V_SYS"), (2, "GND", "GND"), (3, "EN", "5V_SYS"), (4, "NC", None), (5, "VOUT", "3V3_SENS")], 280)
    for ref, val, x, y, net in [("C1", "100uF 10V", 670, 340, "5V_SYS"), ("C2", "1uF X7R input", 670, 430, "5V_SYS"), ("C3", "4.7uF X7R output", 670, 520, "3V3_SENS")]:
        passive(ref, val, x, y, net, "GND", "C")

    zone(40, 650, 880, 720, "02 MCU - GPIO names, NOT header position numbers")
    mapping = [
        ("VIN", "5V", "5V_SYS"), ("GND", "GND", "GND"), ("27", "DHT_PIN", "DHT_DATA"),
        ("21", "CCS_SDA_PIN", "CCS_SDA"), ("22", "CCS_SCL_PIN", "CCS_SCL"),
        ("32", "ADS_SDA_PIN", "ADS_SDA"), ("13", "ADS_SCL_PIN", "ADS_SCL"),
        ("16", "PMS_RX", "PMS_TXD"), ("17", "PMS_TX", "PMS_RXD"), ("23", "PMS_SET_PIN", "PMS_SET"),
        ("33", "MQ2_PIN", "ADC_MQ2"), ("36", "MQ3_PIN", "ADC_MQ3"),
        ("34", "MQ8_PIN", "ADC_MQ8"), ("39", "MQ135_PIN", "ADC_MQ135"),
        ("25", "FAN_INTAKE", "RELAY_IN1"), ("26", "FAN_EXHAUST", "RELAY_IN2"),
        ("4", "FAN_AUX", "RELAY_IN3"),
    ]
    module("U1", "ESP32-WROOM-32 / 38-pin DevKit", 220, 735, [(p, k if k in ("5V", "GND") else "GPIO" + p + " " + k, n) for p, k, n in mapping], 390)
    for i, s in enumerate([
        "USB: avoid simultaneous external 5V unless power isolation is verified.",
        "Do not join DevKit 3V3 output to the separate 3V3_SENS regulator.",
        "TwoWire(1) is a second HARDWARE I2C controller, not software I2C.",
    ]):
        text(65, 1295 + i * 23, s, 11)

    zone(960, 140, 900, 660, "03 DIGITAL SENSORS - DHT22 / CCS811")
    module("J2", "DHT22 module harness", 1110, 240, [(1, "VCC 3V3", "3V3_SENS"), (2, "GND", "GND"), (3, "DATA", "DHT_DATA")], 270)
    passive("R1", "4.7k (DNP if already fitted)", 1620, 265, "3V3_SENS", "DHT_DATA")
    module("J3", "CCS811 breakout / 0x5B", 1110, 480, [(1, "3V3 supply", "3V3_SENS"), (2, "GND", "GND"), (3, "SDA", "CCS_SDA"), (4, "SCL", "CCS_SCL"), (5, "nWAKE", "GND"), (6, "ADDR HIGH", "3V3_SENS"), (7, "nRESET", "CCS_RESET"), (8, "nINT unused", None)], 285)
    passive("R2", "4.7k optional pull-up", 1620, 450, "3V3_SENS", "CCS_SDA")
    passive("R3", "4.7k optional pull-up", 1620, 535, "3V3_SENS", "CCS_SCL")
    passive("R4", "10k reset pull-up", 1620, 620, "3V3_SENS", "CCS_RESET")
    passive("C4", "100nF", 1620, 710, "3V3_SENS", "GND", "C")

    zone(1900, 140, 1000, 510, "04 PMS5003 - native 8-pin assignment / UART2")
    module("J4", "PMS5003 (native pins)", 2060, 240, [(1, "VCC 5V", "5V_SYS"), (2, "GND", "GND"), (3, "SET", "PMS_SET"), (4, "RXD <- GPIO17", "PMS_RXD"), (5, "TXD -> GPIO16", "PMS_TXD"), (6, "RESET", "PMS_RESET"), (7, "NC", None), (8, "NC", None)], 340)
    passive("R5", "10k reset pull-up", 2650, 275, "3V3_SENS", "PMS_RESET")
    passive("C5", "100nF", 2650, 380, "5V_SYS", "GND", "C")
    passive("C6", "10uF 10V", 2650, 480, "5V_SYS", "GND", "C")
    text(1920, 600, "3.3V UART/control levels; SET HIGH = operating. Verify connector orientation.", 11)

    zone(960, 840, 900, 530, "05 ADS1115 - separate hardware I2C / 0x48 / GAIN_ONE")
    module("J5", "ADS1115 module harness", 1110, 940, [(1, "VDD", "3V3_SENS"), (2, "GND", "GND"), (3, "SDA", "ADS_SDA"), (4, "SCL", "ADS_SCL"), (5, "ADDR", "GND"), (6, "A0 CO/RED", "ADC_RED"), (7, "A1 NO2/OX", "ADC_OX"), (8, "A2 NH3", "ADC_NH3"), (9, "A3 VDD_REF", "3V3_SENS"), (10, "ALERT unused", None)], 295)
    passive("R6", "4.7k optional pull-up", 1630, 970, "3V3_SENS", "ADS_SDA")
    passive("R7", "4.7k optional pull-up", 1630, 1065, "3V3_SENS", "ADS_SCL")
    passive("C7", "100nF", 1630, 1160, "3V3_SENS", "GND", "C")
    text(980, 1325, "GAIN_ONE (+/-4.096V, R_in=6.0MOhm); A3 measures live 3V3_SENS (ratiometric).", 11)

    zone(1900, 690, 1000, 680, "06 RELAY MODULES + THREE 5V DC FANS - Sensor Box + Sample Chamber")
    module("K1", "2PH6391A 2-channel module (Sensor Box)", 2070, 760, [(1, "VCC", "5V_SYS"), (2, "GND", "GND"), (3, "IN1 - Intake (GPIO25)", "RELAY_IN1"), (4, "IN2 - Exhaust (GPIO26)", "RELAY_IN2"), (5, "COM1", "5V_SYS"), (6, "NO1", "FAN1_POS"), (7, "NC1 unused", None), (8, "COM2", "5V_SYS"), (9, "NO2", "FAN2_POS"), (10, "NC2 unused", None)], 380)
    module("K2", "1-channel relay module (Sample Chamber)", 2070, 1135, [(1, "VCC", "5V_SYS"), (2, "GND", "GND"), (3, "IN - Sample Fan (GPIO4)", "RELAY_IN3"), (4, "COM3", "5V_SYS"), (5, "NO3", "FAN3_POS"), (6, "NC3 unused", None)], 380)
    module("J6", "Intake 5V DC fan", 2640, 770, [(1, "+", "FAN1_POS"), (2, "-", "GND")], 210)
    module("J7", "Exhaust 5V DC fan", 2640, 930, [(1, "+", "FAN2_POS"), (2, "-", "GND")], 210)
    module("J13", "Sample Chamber 5V fan (-> Intake duct)", 2640, 1090, [(1, "+", "FAN3_POS"), (2, "-", "GND")], 210)
    for i, s in enumerate([
        "GPIO4 (FAN_AUX) drives Sample Chamber fan (active-LOW + High-Z OFF in voc_esp32.ino).",
        "5V opto relay IN: measure floating IN voltage (must be <=3.6V), or power opto VCC from 3.3V (JD-VCC).",
    ]):
        text(2470, 1225 + i * 24, s, 10, "#a34b15")

    zone(40, 1410, 2860, 620, "07 ANALOG MODULES - MiCS-6814 3.3V pull-ups (100k/10k/100k) + 4x MQ 10k/15k dividers")
    module("J8", "CJMCU-6814 (MiCS-6814) / 5V heater, no onboard Rp", 210, 1510, [(1, "5V", "5V_SYS"), (2, "GND", "GND"), (3, "CO / RED", "ADC_RED"), (4, "NO2 / OX", "ADC_OX"), (5, "NH3", "ADC_NH3")], 390)
    mics_pullups = [("RED", "ADC_RED", "100k 1%"), ("OX", "ADC_OX", "10k 1%"), ("NH3", "ADC_NH3", "100k 1%")]
    for i, (key, adc, rp_val) in enumerate(mics_pullups):
        x = 240 + i * 400
        text(x - 160, 1750, f"{key} ({rp_val} -> 3V3) -> {adc}", 12, bold=True)
        passive("R" + str(8 + i), rp_val, x, 1820, "3V3_SENS", adc)
        passive("C" + str(8 + i), "100nF", x, 1940, adc, "GND", "C")
    mq_channels = [("MQ2", "ADC_MQ2"), ("MQ3", "ADC_MQ3"), ("MQ8", "ADC_MQ8"), ("MQ135", "ADC_MQ135")]
    for j, (key, adc) in enumerate(mq_channels):
        i = j + 3
        x = 240 + i * 400
        module("J" + str(i + 6), key + " 5V module", x, 1510, [(1, "5V", "5V_SYS"), (2, "GND", "GND"), (3, "AOUT", "RAW_" + key), (4, "DOUT unused", None)], 235)
        text(x - 160, 1750, key + " (10k/15k) -> " + adc, 12, bold=True)
        passive("R" + str(11 + j * 2), "10k 1%", x, 1800, "RAW_" + key, adc)
        passive("R" + str(12 + j * 2), "15k 1%", x, 1880, adc, "GND")
        passive("C" + str(11 + j), "100nF", x, 1960, adc, "GND", "C")
    text(40, 2075, "DESIGN STATUS / RELEASE GATES", 16, bold=True)
    for i, s in enumerate([
        "Based on voc_esp32.ino v1.3.0 pin defines; Rev A digital backplane documented separately in hardware/pcb/.",
        "MQ divider gain = 0.6 nominal (10k/15k, RL_eff = 7142.86 Ohm). MiCS-6814 uses 3.3V pull-ups (CO=100k, NO2=10k, NH3=100k) + A3 VDD ref.",
        "All modules must be 3.3V-logic compatible. Separate 5V sensor heater rail from 5V fan/relay rail with star common GND.",
        "Regulator dissipation = (5V - 3.3V) x sensor current: verify thermal budget. Size PSU/fuse/connectors from actual heater/fan start current.",
        "Footprints, relay polarity/input interface, expansion-board jumpers and module SKUs remain unverified. No Gerber or production release.",
    ]):
        text(40, 2110 + i * 27, s, 12)

    divider_worst = 5.25 * (15 * 1.01) / (10 * 0.99 + 15 * 1.01)
    assert len({p["reference"] for p in sheet.parts}) == len(sheet.parts)
    assert all(len(v) >= 2 for v in sheet.nets.values()), {k: v for k, v in sheet.nets.items() if len(v) < 2}
    assert divider_worst < 3.3

    outputs = {
        f"{NAME}.json": sheet.easyeda_json(NAME, 2960, 2280),
        f"{NAME}.svg": sheet.svg_document(2960, 2280),
        "connections.json": json.dumps(
            {
                "parts": sheet.parts,
                "nets": sheet.nets,
                "firmware_pin_defines": expected,
                "planned_hardware_pins": planned_hardware_pins,
            },
            ensure_ascii=False,
            indent=2,
        ),
        "verification.json": json.dumps(
            {
                "status": "source checks passed; CAD ERC and physical validation pending",
                "components": len(sheet.parts),
                "nets": len(sheet.nets),
                "firmware_pin_defines_checked": len(expected),
                "divider_worst_case_V": divider_worst,
            },
            indent=2,
        ),
    }
    return sheet, expected, outputs


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--check",
        action="store_true",
        help="Render to a temp dir and fail if committed outputs differ.",
    )
    args = parser.parse_args(argv)

    sheet, expected, outputs = build_outputs()
    rc = write_or_check(OUT, outputs, args.check)
    if rc == 0:
        verb = "Verified" if args.check else "Generated"
        print(
            f"{verb} {NAME}: {len(sheet.parts)} parts, {len(sheet.nets)} nets; "
            f"{len(expected)} firmware pin definitions verified"
        )
    return rc


if __name__ == "__main__":
    raise SystemExit(main())
