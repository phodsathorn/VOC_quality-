"""Server-side ML model status, training jobs, activation and edge-header download.

Moved verbatim from main.py (2026-12-20 refactor); behaviour unchanged.
"""
import asyncio
import json
import model_loader
import os
import pickle
import re
import tempfile
from datetime import datetime, timezone
from db import get_pool
from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import JSONResponse, Response
from ml_trainer import TRAINING_DATA_SQL, create_training_job, get_training_job, run_training_benchmark, serialize_training_job
from model_loader import get_model_meta, is_loaded, load_model
from core.security import log_activity, require_roles, verify_admin_key

router = APIRouter()

# ==================================================================
# MODEL ENDPOINTS
# ==================================================================

@router.get("/api/model/status")
async def model_status():
    """สถานะ AI Model ที่โหลดอยู่ (ไม่เปิดเผย Absolute Path ภายในเซิร์ฟเวอร์)"""
    model_path = model_loader.MODEL_PATH
    return {
        "loaded":      is_loaded(),
        "artifact":    os.path.basename(model_path),
        "file_exists": os.path.exists(model_path),
        "meta":        get_model_meta(),
    }


_JOB_ID_RE = re.compile(r"^[A-Za-z0-9_-]{4,64}$")


def _validate_and_get_training_job(job_id: str) -> dict:
    if not _JOB_ID_RE.match(job_id):
        raise HTTPException(status_code=400, detail="Invalid job_id format")
    job = get_training_job(job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Training job not found")
    return job


async def _execute_training_job(job: dict, raw_rows: list[dict]) -> None:
    def _on_progress(stage: str, progress: int) -> None:
        job["stage"] = stage
        job["progress"] = progress
        if stage not in ("completed", "failed"):
            job["status"] = "running"

    try:
        job["status"] = "running"
        result = await asyncio.to_thread(run_training_benchmark, raw_rows, _on_progress)
        job["cleaning_summary"] = result["cleaning_summary"]
        job["cv_strategy"] = result["cv_strategy"]
        job["models"] = result["models"]
        job["winner"] = result["winner"]
        job["edge_summary"] = result["edge_summary"]
        job["_winner_pipeline"] = result["winner_pipeline"]
        job["_c_header"] = result["c_header"]
        job["_classes"] = result["classes"]
        job["status"] = "completed"
        job["stage"] = "completed"
        job["progress"] = 100
        job["completed_at"] = result["trained_at"]
    except Exception as exc:
        job["status"] = "failed"
        job["stage"] = "failed"
        job["error"] = str(exc)
        job["completed_at"] = datetime.now(timezone.utc).isoformat()


def _atomic_write_bytes(target_path: str, payload: bytes) -> None:
    abs_target = os.path.abspath(target_path)
    parent = os.path.dirname(abs_target) or "."
    os.makedirs(parent, exist_ok=True)
    fd, tmp_path = tempfile.mkstemp(prefix=".voc_tmp_", dir=parent)
    try:
        with os.fdopen(fd, "wb") as f:
            f.write(payload)
        os.replace(tmp_path, abs_target)
    except Exception:
        if os.path.exists(tmp_path):
            try:
                os.unlink(tmp_path)
            except OSError:
                pass
        raise


@router.post("/api/model/train", status_code=202)
async def start_model_training(
    user: dict = Depends(require_roles("admin", "engineer")),
):
    """เริ่มล้างข้อมูลจาก PostgreSQL และเทรนเปรียบเทียบ 4 โมเดลแบบ Background (512MB RAM safe)"""
    pool = await get_pool()
    if not pool:
        raise HTTPException(status_code=503, detail="Database unavailable")

    records = await pool.fetch(TRAINING_DATA_SQL)
    raw_rows = [dict(r) for r in records]

    job = create_training_job()
    asyncio.create_task(_execute_training_job(job, raw_rows))

    await log_activity(
        "ML_TRAINING",
        "START_TRAIN",
        "INFO",
        f"Job {job['job_id']} queued by {user.get('username', 'unknown')} ({len(raw_rows)} raw rows)",
    )
    return JSONResponse(
        status_code=202,
        content={
            "job_id": job["job_id"],
            "status": job["status"],
            "stage": job["stage"],
            "progress": job["progress"],
        },
    )


@router.get("/api/model/train/{job_id}")
async def get_model_training_status(
    job_id: str,
    _user: dict = Depends(require_roles("admin", "engineer", "operator")),
):
    """ตรวจสอบสถานะและผลลัพธ์ Benchmark ของงานเทรนโมเดล"""
    job = _validate_and_get_training_job(job_id)
    return serialize_training_job(job)


@router.post("/api/model/train/{job_id}/activate")
async def activate_trained_model(
    job_id: str,
    user: dict = Depends(require_roles("admin", "engineer")),
):
    """บันทึกโมเดลผู้ชนะลงดิสก์แบบ Atomic และโหลดใช้งานบน Cloud Inference ทันที"""
    job = _validate_and_get_training_job(job_id)
    if job["status"] != "completed" or job.get("_winner_pipeline") is None:
        raise HTTPException(status_code=400, detail="Training job is not completed")

    winner = job["winner"] or {}
    meta = {
        "job_id": job["job_id"],
        "model_key": winner.get("key"),
        "model_name": winner.get("name"),
        "accuracy": winner.get("accuracy"),
        "macro_f1": winner.get("macro_f1"),
        "cv_strategy": job.get("cv_strategy"),
        "classes": job.get("_classes", []),
        "cleaning_summary": job.get("cleaning_summary"),
        "edge_summary": job.get("edge_summary"),
        "trained_at": job.get("completed_at"),
        "activated_at": datetime.now(timezone.utc).isoformat(),
        "activated_by": user.get("username", "unknown"),
    }

    model_bytes = pickle.dumps(job["_winner_pipeline"])
    meta_bytes = json.dumps(meta, ensure_ascii=False, indent=2).encode("utf-8")

    await asyncio.to_thread(_atomic_write_bytes, model_loader.MODEL_PATH, model_bytes)
    await asyncio.to_thread(_atomic_write_bytes, model_loader.get_model_meta_path(), meta_bytes)
    await asyncio.to_thread(load_model)

    job["activated"] = True
    await log_activity(
        "ML_TRAINING",
        "ACTIVATE_MODEL",
        "INFO",
        f"Job {job['job_id']} ({winner.get('name')}, Macro-F1={winner.get('macro_f1')}%) activated by {user.get('username', 'unknown')}",
    )
    return {
        "status": "activated",
        "loaded": is_loaded(),
        "meta": meta,
    }


@router.get("/api/model/train/{job_id}/edge-header")
async def download_edge_header(
    job_id: str,
    _user: dict = Depends(require_roles("admin", "engineer")),
):
    """ดาวน์โหลดไฟล์ C99 Header (`voc_edge_model.h`) สำหรับรัน Edge AI บน ESP32"""
    job = _validate_and_get_training_job(job_id)
    if job["status"] != "completed" or not job.get("_c_header"):
        raise HTTPException(status_code=400, detail="Training job is not completed")

    return Response(
        content=job["_c_header"],
        media_type="text/x-chdr",
        headers={"Content-Disposition": 'attachment; filename="voc_edge_model.h"'},
    )


@router.post("/api/model/reload")
async def reload_model(_auth: bool = Depends(verify_admin_key)):
    """โหลด Model ใหม่จากไฟล์ .pkl โดยไม่ต้อง restart backend"""
    load_model()
    return {
        "status":  "ok" if is_loaded() else "warning",
        "loaded":  is_loaded(),
        "message": "Model reloaded successfully" if is_loaded() else "Model is missing or cannot be loaded; AI results are unavailable",
    }


@router.post("/api/model/upload")
async def upload_model(
    _auth: bool = Depends(verify_admin_key),
):
    """Raw pickle is executable Python data and is never accepted over HTTP."""
    raise HTTPException(
        status_code=410,
        detail="Raw pickle upload is disabled. Register a signed CI-produced artifact instead.",
    )
