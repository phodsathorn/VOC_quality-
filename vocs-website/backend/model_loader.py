"""
model_loader.py
---------------
โหลด ML Model (.pkl) เมื่อ Backend เริ่มต้น
และให้บริการ predict() สำหรับเรียกใช้จาก endpoint อื่น
"""
import json
import pickle
import os
import pandas as pd

MODEL_PATH = os.getenv("MODEL_PATH", "voc_model.pkl")
CONFIDENCE_THRESHOLD = float(os.getenv("ML_CONFIDENCE_THRESHOLD", "65.0"))

# Feature columns ต้องตรงกับที่ใช้ตอนเทรน
FEATURE_COLS = [
    "temp", "rh", "pm25", "tvoc", "eco2",
    "mq2", "mq3", "mq135", "mq8", "mics_co", "no2", "nh3"
]

DANGEROUS_LABELS = {
    "THINNER", "TURPENTINE", "ALCOHOL", "ETHANOL", "IPA", "ACETONE",
    "BENZENE", "TOLUENE", "GASOLINE", "BLEACH", "AMMONIA", "แอลกอฮอล"
}

_pipeline = None


def get_model_meta_path() -> str:
    """Return path to model_meta.json in the same directory as MODEL_PATH."""
    model_dir = os.path.dirname(os.path.abspath(MODEL_PATH))
    return os.path.join(model_dir, "model_meta.json")


def get_model_meta() -> dict:
    """Read persisted model metadata JSON safely (returns {} if absent or unreadable)."""
    meta_path = get_model_meta_path()
    if not os.path.exists(meta_path):
        return {}
    try:
        with open(meta_path, "r", encoding="utf-8") as f:
            data = json.load(f)
        if isinstance(data, dict):
            # Never expose absolute filesystem paths
            return {k: v for k, v in data.items() if not str(k).endswith("_path")}
    except Exception:
        pass
    return {}


def load_model():
    """โหลด model จากไฟล์ .pkl — เรียกตอน app startup. A missing or broken file leaves the AI unavailable."""
    global _pipeline
    _pipeline = None
    if not os.path.exists(MODEL_PATH):
        print(f"WARNING: Model file not found at {MODEL_PATH}. AI results are unavailable.")
        return
    try:
        # Ensure custom top-level transformers (e.g. VocPhysicsTransformer) are importable for pickle
        import ml_trainer  # noqa: F401
    except Exception:
        pass
    try:
        with open(MODEL_PATH, "rb") as f:
            _pipeline = pickle.load(f)
        print(f"AI Model loaded from {MODEL_PATH}")
    except Exception as e:
        print(f"WARNING: Model file {MODEL_PATH} cannot be loaded ({e}). AI results are unavailable.")


def is_loaded() -> bool:
    return _pipeline is not None


def _unavailable() -> dict:
    """No AI result. is_dangerous is None: without a model nothing is known, so it must not read as safe."""
    return {
        "available": False,
        "prediction": None,
        "confidence": None,
        "is_dangerous": None,
        "low_confidence": False,
    }


def predict(reading: dict) -> dict:
    """
    รับ dict ของค่าเซนเซอร์ คืน dict ที่มี prediction และ confidence
    ถ้าโมเดลยังไม่ได้โหลดหรือทำนายไม่สำเร็จ คืน available=False และ prediction/confidence เป็น None
    """
    if _pipeline is None:
        return _unavailable()

    try:
        # เตรียม DataFrame ให้ตรงกับที่ pipeline คาดหวัง
        X = pd.DataFrame([{col: reading.get(col) for col in FEATURE_COLS}])
        raw_label = str(_pipeline.predict(X)[0])
        conf = round(float(max(_pipeline.predict_proba(X)[0])) * 100, 2)
    except Exception as e:
        print(f"[AI Predict Error] {e}")
        return _unavailable()

    if conf < CONFIDENCE_THRESHOLD:
        return {
            "available": True,
            "prediction": "UNKNOWN",
            "raw_prediction": raw_label,
            "confidence": conf,
            "is_dangerous": False,
            "low_confidence": True,
        }

    return {
        "available": True,
        "prediction": raw_label,
        "confidence": conf,
        "is_dangerous": raw_label.upper() in DANGEROUS_LABELS,
        "low_confidence": False,
    }
