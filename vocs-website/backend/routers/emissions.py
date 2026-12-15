"""
routers/emissions.py
--------------------
Statutory Emissions Compliance & Stack Reporting endpoints:
- GET /api/emissions/stacks
- GET /api/emissions/permits
- POST /api/emissions/stack-measurement (admin/engineer)
- GET /api/reports/yearly-emissions
"""
from datetime import datetime, timezone
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel


class StackMeasurementCreate(BaseModel):
    stack_id: str
    pollutant: str
    concentration_mg_m3: float
    verified_flow_m3_h: float
    operating_hours_annual: float
    lab_cert_id: str
    is_accredited_lab: bool
    year: Optional[int] = None


def create_emissions_router(
    *,
    get_pool,
    require_roles,
    record_audit_event,
    is_production: bool,
) -> APIRouter:
    router = APIRouter(tags=["Emissions"])

    @router.get("/api/emissions/stacks")
    async def list_exhaust_stacks():
        """เรียกดูรายชื่อปล่องระบายไอเสียโรงงาน (Exhaust Stacks — Estimated Internal Reference, Non-CEMS)"""
        pool = await get_pool()
        if pool:
            try:
                rows = await pool.fetch(
                    """
                    SELECT stack_id, name, process_type, flow_rate_m3_h, diameter_m, temp_c, is_verified_cems,
                           to_char(cems_calibrated_at AT TIME ZONE 'Asia/Bangkok', 'DD/MM/YYYY') AS cems_calibrated_at, active
                    FROM exhaust_stacks
                    ORDER BY stack_id ASC
                    """
                )
                return [dict(r) for r in rows]
            except Exception as e:
                print(f"[List Exhaust Stacks DB Error] {e}")
                return []

        return [
            {
                "stack_id": "STACK-01",
                "name": "Exhaust Stack 01 (Painting Booth A)",
                "process_type": "Automotive Primer Spraying",
                "flow_rate_m3_h": 12500.0,
                "diameter_m": 0.85,
                "temp_c": 38.0,
                "is_verified_cems": True,
                "cems_calibrated_at": "01/10/2026",
                "active": True,
            },
            {
                "stack_id": "STACK-02",
                "name": "Exhaust Stack 02 (Drying Oven Line B)",
                "process_type": "Thermal Cure Oven",
                "flow_rate_m3_h": 8200.0,
                "diameter_m": 0.65,
                "temp_c": 85.0,
                "is_verified_cems": False,
                "cems_calibrated_at": None,
                "active": True,
            },
        ]

    @router.get("/api/emissions/permits")
    async def list_emission_permits():
        """เรียกดูเกณฑ์อ้างอิงภายในสำหรับการประเมินการปล่อยสาร (Internal Reference Thresholds — Non-Statutory Estimate)"""
        pool = await get_pool()
        if pool:
            try:
                rows = await pool.fetch(
                    "SELECT permit_no, pollutant, max_annual_kg, concentration_limit_mg_m3, "
                    "to_char(valid_until, 'YYYY-MM-DD') AS valid_until, authority "
                    "FROM emission_permits ORDER BY permit_no ASC"
                )
                return [dict(r) for r in rows]
            except Exception as e:
                print(f"[List Emission Permits DB Error] {e}")
                return []

        if is_production:
            return []

        return [
            {
                "permit_no": "PERMIT-IEAT-2026-VOC",
                "pollutant": "Total VOCs (as Carbon)",
                "max_annual_kg": 5000.0,
                "concentration_limit_mg_m3": 150.0,
                "valid_until": "2026-12-31",
                "authority": "Industrial Estate Authority of Thailand (IEAT)",
            },
            {
                "permit_no": "PERMIT-DIW-2026-BENZENE",
                "pollutant": "Benzene",
                "max_annual_kg": 250.0,
                "concentration_limit_mg_m3": 5.0,
                "valid_until": "2026-12-31",
                "authority": "Department of Industrial Works (DIW)",
            },
        ]

    @router.post("/api/emissions/stack-measurement")
    async def record_stack_measurement(
        body: StackMeasurementCreate,
        request: Request,
        current_user: dict = Depends(require_roles("admin", "engineer")),
    ):
        """บันทึกผลการตรวจวัดปล่องระบายมลพิษจากห้องปฏิบัติการที่ได้รับการรับรอง (ISO 17025 Lab Test)"""
        pool = await get_pool()
        new_id = 1
        now_utc = datetime.now(timezone.utc)
        target_year = body.year if body.year is not None else now_utc.year
        sampled_at = now_utc if target_year == now_utc.year else datetime(target_year, 6, 15, 12, 0, tzinfo=timezone.utc)
        if pool:
            try:
                new_id = await pool.fetchval(
                    """
                    INSERT INTO stack_measurements
                    (stack_id, sampled_at, pollutant, concentration_mg_m3, verified_flow_m3_h, operating_hours_annual, lab_cert_id, is_accredited_lab)
                    VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
                    RETURNING id
                    """,
                    body.stack_id,
                    sampled_at,
                    body.pollutant,
                    body.concentration_mg_m3,
                    body.verified_flow_m3_h,
                    body.operating_hours_annual,
                    body.lab_cert_id,
                    body.is_accredited_lab,
                )
            except Exception as e:
                print(f"[Stack Measurement DB Error] {e}")
                raise HTTPException(status_code=500, detail=f"Failed to record stack measurement: {e}")

        await record_audit_event(
            action="RECORD_STACK_MEASUREMENT",
            resource_type="EMISSION_REPORT",
            resource_id=body.stack_id,
            details={"pollutant": body.pollutant, "concentration": body.concentration_mg_m3, "lab_cert": body.lab_cert_id, "year": target_year},
            user=current_user,
            status="SUCCESS",
            ip=request.client.host if request.client else "unknown",
        )
        return {"status": "ok", "measurement_id": new_id, "year": target_year, "message": "Certified stack measurement recorded"}

    @router.get("/api/reports/yearly-emissions")
    async def get_yearly_emissions_report(
        year: int = 2026,
        stack_id: Optional[str] = "STACK-01",
        pollutant: str = "Total VOCs (as Carbon)",
    ):
        """
        คำนวณมวลการปล่อยมลพิษรายปีตามสูตรกฎหมายโรงงาน:
        Annual Mass (kg/yr) = Concentration (mg/m³) × Verified Exhaust Flow (m³/h) × Operating Duration (h) / 10^6
        """
        pool = await get_pool()
        stack_data = None
        permit_data = None
        measurement = None

        if pool:
            try:
                stack_row = await pool.fetchrow("SELECT * FROM exhaust_stacks WHERE stack_id = $1", stack_id)
                if stack_row:
                    stack_data = dict(stack_row)
                permit_row = await pool.fetchrow("SELECT * FROM emission_permits WHERE pollutant = $1", pollutant)
                if permit_row:
                    permit_data = dict(permit_row)
                meas_row = await pool.fetchrow(
                    """
                    SELECT * FROM stack_measurements
                    WHERE stack_id = $1 AND pollutant = $2 AND EXTRACT(YEAR FROM sampled_at) = $3
                    ORDER BY id DESC LIMIT 1
                    """,
                    stack_id,
                    pollutant,
                    year,
                )
                if meas_row:
                    measurement = dict(meas_row)
            except Exception as e:
                print(f"[Yearly Report Fetch Error] {e}")
                raise HTTPException(status_code=500, detail=f"Failed to fetch yearly emissions report: {e}")
        else:
            stack_data = {
                "stack_id": stack_id or "STACK-01",
                "name": f"Exhaust Stack ({stack_id or 'STACK-01'})",
                "flow_rate_m3_h": 12500.0,
                "diameter_m": 0.85,
                "temp_c": 38.0,
                "is_verified_cems": True,
                "cems_calibrated_at": "01/10/2026",
                "active": True,
            }
            permit_data = {
                "permit_no": "PERMIT-IEAT-2026-VOC",
                "pollutant": pollutant,
                "max_annual_kg": 5000.0,
                "concentration_limit_mg_m3": 150.0,
                "valid_until": f"{year}-12-31",
                "authority": "Industrial Estate Authority of Thailand (IEAT)",
            }
            measurement = {
                "id": 1,
                "stack_id": stack_id or "STACK-01",
                "pollutant": pollutant,
                "concentration_mg_m3": 42.50,
                "verified_flow_m3_h": float(stack_data.get("flow_rate_m3_h", 12500.0)),
                "operating_hours_annual": 2400.0,
                "lab_cert_id": "LAB-ISO17025-2026-0982",
                "is_accredited_lab": True,
                "sampled_at": f"{year}-10-15T09:00:00+07:00",
            }

        has_verified_evidence = bool(
            measurement
            and (
                (stack_data and stack_data.get("is_verified_cems", False))
                or measurement.get("is_accredited_lab", False)
            )
        )
        conc = float(measurement["concentration_mg_m3"]) if measurement else 0.0
        flow = (
            float(measurement["verified_flow_m3_h"])
            if measurement
            else (float(stack_data["flow_rate_m3_h"]) if stack_data and stack_data.get("flow_rate_m3_h") is not None else 0.0)
        )
        hours = float(measurement["operating_hours_annual"]) if measurement else 0.0

        annual_mass_kg = round((conc * flow * hours) / 1_000_000.0, 2)
        max_allowed_kg = float(permit_data["max_annual_kg"]) if permit_data and permit_data.get("max_annual_kg") is not None else 0.0
        limit_conc = float(permit_data["concentration_limit_mg_m3"]) if permit_data and permit_data.get("concentration_limit_mg_m3") is not None else 0.0
        quota_utilization_pct = round((annual_mass_kg / max_allowed_kg) * 100, 1) if max_allowed_kg > 0 else 0.0

        if not measurement or not has_verified_evidence:
            compliance_status = "INSUFFICIENT EVIDENCE"
            status_color = "#d97706"
            reason = "ปล่องไอเสียขาดการรับรอง CEMS หรือขาดใบรายงานผลจากห้องปฏิบัติการ ISO/IEC 17025 ที่ขึ้นทะเบียนตามกฎหมายกรมโรงงานอุตสาหกรรม (ค่าเซนเซอร์ E-Nose ภายในอาคารไม่สามารถใช้เป็นหลักฐานทางกฎหมายแทนการวัดปล่องได้)"
        elif (max_allowed_kg > 0 and annual_mass_kg > max_allowed_kg) or (limit_conc > 0 and conc > limit_conc):
            compliance_status = "EXCEEDANCE"
            status_color = "#dc2626"
            reason = f"การปล่อยมลพิษเกินเกณฑ์มาตรฐานที่ได้รับอนุญาต ({annual_mass_kg} kg/ปี เกินขีดจำกัด {max_allowed_kg} kg/ปี หรือความเข้มข้น {conc} mg/m³ เกิน {limit_conc} mg/m³)"
        else:
            compliance_status = "COMPLIANT"
            status_color = "#16a34a"
            reason = f"อยู่ในเกณฑ์มาตรฐานที่กฎหมายกำหนด (มวลสะสม {annual_mass_kg} kg/ปี ต่ำกว่าเพดาน {max_allowed_kg} kg/ปี)"

        return {
            "year": year,
            "stack": stack_data,
            "permit": permit_data,
            "measurement": measurement,
            "calculation": {
                "formula": "Annual Mass (kg) = Concentration (mg/m³) × Flow Rate (m³/h) × Operating Hours / 1,000,000",
                "concentration_mg_m3": conc,
                "flow_rate_m3_h": flow,
                "operating_hours": hours,
                "calculated_annual_mass_kg": annual_mass_kg,
                "statutory_limit_kg": max_allowed_kg,
                "quota_utilization_pct": quota_utilization_pct,
            },
            "compliance_status": compliance_status,
            "status_color": status_color,
            "evaluation_summary": reason,
            "statutory_caveat": "ประกาศกรมโรงงานอุตสาหกรรม และการนิคมอุตสาหกรรมแห่งประเทศไทย: ระบบเซนเซอร์ตรวจวัดไอระเหยสารอินทรีย์ภายในโรงงาน (Indoor E-Nose) มีวัตถุประสงค์เพื่อการเฝ้าระวังความปลอดภัยและการควบคุมกระบวนการผลิตเท่านั้น ห้ามนำมาใช้อ้างอิงแทนการตรวจวัดมวลมลพิษที่ปากปล่องระบายไอเสียจริง (Certified Stack CEMS / US-EPA Reference Methods)",
        }

    return router
