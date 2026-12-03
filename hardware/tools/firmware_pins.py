"""Parse and cross-check integer `#define` pin assignments from `voc_esp32.ino`."""
from __future__ import annotations

from pathlib import Path
import re

_DEFINE_INT_RE = re.compile(r"^\s*#define\s+([A-Za-z_][A-Za-z0-9_]*)\s+(\d+)\b", re.M)

CURRENT_WROOM32_PINS: dict[str, int] = {
    "DHT_PIN": 27,
    "CCS_SDA_PIN": 21,
    "CCS_SCL_PIN": 22,
    "ADS_SDA_PIN": 32,
    "ADS_SCL_PIN": 13,
    "PMS_RX": 16,
    "PMS_TX": 17,
    "PMS_SET_PIN": 23,
    "MQ2_PIN": 33,
    "MQ3_PIN": 36,
    "MQ8_PIN": 34,
    "MQ135_PIN": 39,
    "FAN_INTAKE": 25,
    "FAN_EXHAUST": 26,
    "FAN_AUX": 4,
}


def parse_defines(ino_path: Path) -> dict[str, int]:
    """Return all integer `#define NAME VALUE` pairs found in an Arduino sketch."""
    text = ino_path.read_text(encoding="utf-8")
    return {match.group(1): int(match.group(2)) for match in _DEFINE_INT_RE.finditer(text)}


def assert_firmware_pins(
    ino_path: Path,
    expected: dict[str, int] | None = None,
) -> dict[str, int]:
    """Verify every expected pin `#define` exists in `ino_path` with the exact value."""
    expected_map = CURRENT_WROOM32_PINS if expected is None else expected
    defines = parse_defines(ino_path)
    mismatches: list[str] = []
    for key, val in expected_map.items():
        actual = defines.get(key)
        if actual != val:
            mismatches.append(f"{key}: expected {val}, firmware has {actual!r}")
    if mismatches:
        raise AssertionError(
            f"Firmware pin mismatch in {ino_path}:\n  " + "\n  ".join(mismatches)
        )
    return dict(expected_map)
