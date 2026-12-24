"""PROVISIONAL MiCS-6814 alert limits relative to a clean-air baseline.

Not used by live alerting. Nothing here is valid until a clean-air R0 has been captured
on a warmed-up box whose readings have settled.

The sensor sits between the ADS1115 input and GND with a pull-up to the 3.3 V rail, so
V = VDD * Rs / (Rs + Rpu). For a clean-air voltage V0 and a gas ratio k = Rs/R0 the pull-up cancels out:
V = VDD * k*x / (1 + k*x), where x = V0 / (VDD - V0).
"""

# Rs/R0 at (warning, critical): the ratios already documented next to THRESHOLDS in core/config.py.
GAS_RATIOS = {
    "mics": (0.25, 0.10),  # CO: resistance falls as gas rises
    "nh3": (0.35, 0.15),   # NH3: resistance falls as gas rises
    "no2": (2.0, 4.0),     # NO2: resistance rises as gas rises
}


def provisional_limits_mv(field: str, clean_air_mv: float, vdd_mv: float) -> dict:
    """Return the warning and critical voltages for one MiCS channel."""
    if not 0 < clean_air_mv < vdd_mv:
        raise ValueError("clean-air voltage must be between 0 and the supply voltage")
    x = clean_air_mv / (vdd_mv - clean_air_mv)
    warn, critical = (vdd_mv * k * x / (1 + k * x) for k in GAS_RATIOS[field])
    return {"warn": round(warn), "critical": round(critical), "provisional": True}
