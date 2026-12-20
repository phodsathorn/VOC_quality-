"""Sensor health / filter maintenance view model.

Moved verbatim from main.py (2026-12-20 refactor); behaviour unchanged.
"""
import time
from core.state import SENSOR_SPECS, _MAINTENANCE_STATE

def _calculate_maintenance_view():
    sensor_list = []
    for sid, meta in SENSOR_SPECS.items():
        st = _MAINTENANCE_STATE["sensors"].get(sid, {"age": 100, "drift": 0.1, "noise": 0.05, "lastCalDaysAgo": 30})
        age = st["age"]
        drift = st["drift"]
        noise = st["noise"]
        age_factor = max(0.0, 1.0 - (age / meta["lifespan"]))
        drift_factor = max(0.0, 1.0 - (drift / 0.40))
        noise_factor = max(0.0, 1.0 - (noise / 0.25))
        hi = round((0.40 * age_factor + 0.35 * drift_factor + 0.25 * noise_factor) * 100)
        
        degrad_rate = (100.0 - hi) / max(age, 1)
        if hi <= meta["critHI"]:
            rul = 0
        elif degrad_rate > 0:
            rul = max(0, round((hi - meta["critHI"]) / degrad_rate))
        else:
            rul = max(0, meta["lifespan"] - age)
        cal_overdue = st["lastCalDaysAgo"] >= meta["calInterval"]

        trend = [max(meta["critHI"] - 5, round(hi + (29 - d) * (degrad_rate * 0.8), 1)) for d in range(30)]

        sensor_list.append({
            "id": sid,
            "label": meta["label"],
            "type": meta["type"],
            "pin": meta["pin"],
            "measurands": meta["measurands"],
            "lifespan": meta["lifespan"],
            "warnHI": meta["warnHI"],
            "critHI": meta["critHI"],
            "calInterval": meta["calInterval"],
            "notes": meta["notes"],
            "color": meta["color"],
            "age": age,
            "drift": drift,
            "noise": noise,
            "hi": hi,
            "rul": rul,
            "lastCalDaysAgo": st["lastCalDaysAgo"],
            "nextCalDays": max(0, meta["calInterval"] - st["lastCalDaysAgo"]),
            "lastCal": f"{st['lastCalDaysAgo']} วันที่แล้ว",
            "nextCal": f"ในอีก {max(0, meta['calInterval'] - st['lastCalDaysAgo'])} วัน",
            "calOverdue": cal_overdue,
            "trend": trend,
        })

    def _component_health(age_val: int, lifespan: int, warn_hi: int = 40, crit_hi: int = 20) -> dict:
        hi_val = round(max(0.0, (1.0 - (age_val / lifespan))) * 100)
        rate = (100.0 - hi_val) / max(age_val, 1)
        if hi_val <= crit_hi:
            rul_val = 0
        elif rate > 0:
            rul_val = max(0, round((hi_val - crit_hi) / rate))
        else:
            rul_val = max(0, lifespan - age_val)
        status_val = "CRITICAL" if hi_val <= crit_hi else ("WARNING" if hi_val <= warn_hi else "OK")
        return {"hi": hi_val, "rul": rul_val, "age": age_val, "lifespan": lifespan, "status": status_val}

    filter_age = _MAINTENANCE_STATE["filter"]["age"]
    filter_lifespan = 180
    filter_crit_hi = 20
    filter_hi = round(max(0.0, (1.0 - (filter_age / filter_lifespan))) * 100)
    filter_degrad_rate = (100.0 - filter_hi) / max(filter_age, 1)
    if filter_hi <= filter_crit_hi:
        filter_rul = 0
    elif filter_degrad_rate > 0:
        filter_rul = max(0, round((filter_hi - filter_crit_hi) / filter_degrad_rate))
    else:
        filter_rul = max(0, filter_lifespan - filter_age)

    hepa_health = _component_health(filter_age, 180)
    carbon_health = _component_health(filter_age, 120)
    uv_health = _component_health(filter_age, 365)

    return {
        "sensors": sensor_list,
        "filter": {
            "hi": filter_hi,
            "rul": filter_rul,
            "age": filter_age,
            "lifespan": filter_lifespan,
            "replaceBy": "30 วัน",
            "hepa": hepa_health,
            "carbon": carbon_health,
            "uv": uv_health,
            "components": {
                "hepa": hepa_health,
                "carbon": carbon_health,
                "uv": uv_health,
            },
        },
        "lastUpdate": time.strftime("%Y-%m-%d %H:%M:%S"),
        "systemUptime": 847,
    }
