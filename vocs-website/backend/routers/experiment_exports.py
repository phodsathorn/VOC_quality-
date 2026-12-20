"""Experiment research tables and their XLSX / ML-CSV exports.

Moved verbatim from main.py (2026-12-20 refactor); behaviour unchanged.
"""
from db import get_pool
from experiment_excel import build_ml_csv_string, build_xlsx_bytes, get_default_experiment_sheets
from fastapi import APIRouter, Depends
from fastapi.responses import StreamingResponse
from core.security import require_roles
from routers.settings import _load_persisted_experiment_state

router = APIRouter()

@router.get("/api/experiment/tables")
async def get_experiment_research_tables(
    current_user: dict = Depends(require_roles("admin", "engineer", "operator", "viewer")),
):
    """ดึงข้อมูลตารางบันทึกผลการทดลองทั้ง 5 ชีตจากข้อมูลที่บันทึกจริง (Zero-Hardcode)"""
    pool = await get_pool()
    persisted = await _load_persisted_experiment_state(pool)
    sheets = get_default_experiment_sheets(persisted_state=persisted)
    return {name: rows for name, rows in sheets}


@router.get("/api/experiment/export/xlsx")
async def download_experiment_research_xlsx(
    current_user: dict = Depends(require_roles("admin", "engineer", "viewer")),
):
    """ดาวน์โหลดไฟล์ Excel (.xlsx ครบ 5 ชีต) จากข้อมูลการทดลองจริงในฐานข้อมูล (Zero-Hardcode)"""
    pool = await get_pool()
    persisted = await _load_persisted_experiment_state(pool)
    xlsx_bytes = build_xlsx_bytes(persisted_state=persisted)
    filename = "VOC_Experiment_And_ML_Dataset.xlsx"
    return StreamingResponse(
        iter([xlsx_bytes]),
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
        },
    )


@router.get("/api/experiment/export/ml-csv")
async def download_experiment_ml_csv(
    current_user: dict = Depends(require_roles("admin", "engineer", "viewer")),
):
    """ดาวน์โหลดไฟล์ CSV ชุดข้อมูลเทรน AI จากข้อมูลการทดลองจริงในฐานข้อมูล (Zero-Hardcode)"""
    pool = await get_pool()
    persisted = await _load_persisted_experiment_state(pool)
    csv_str = build_ml_csv_string(persisted_state=persisted)
    filename = "VOC_ML_Training_Ready_Dataset.csv"
    return StreamingResponse(
        iter([csv_str.encode("utf-8")]),
        media_type="text/csv; charset=utf-8",
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
        },
    )
