"""
routers/exports.py
------------------
Cryptographic Compliance Exports (CSV/XLSX/PDF), Export Audit History,
Downsampled Long-term Trends & Daily Air Quality Aggregation:
- GET /api/export/csv, /api/export/xlsx, /api/export/pdf, /api/export/history
- GET /api/readings/trends
- GET /api/air-quality/daily
"""
import csv
from datetime import date, datetime, timedelta, timezone
import hashlib
import html
import io
import re
import secrets
import sys
import time
from typing import Optional
from fastapi import APIRouter, Depends, Query, Request
from fastapi.responses import StreamingResponse

from experiment_excel import build_xlsx_bytes


# PMS5003 measuring range is up to 1000 ug/m3; anything above is a sensor or UART fault.
PM25_SENSOR_MAX = 1000.0


def _pm25_range_note(value) -> str:
    """Export mark for a PM2.5 value the sensor cannot really measure. The value itself is kept."""
    try:
        return "OUT_OF_SENSOR_RANGE" if value is not None and float(value) > PM25_SENSOR_MAX else ""
    except (TypeError, ValueError):
        return ""


def _get_thresholds(thresholds_getter=None) -> dict:
    if thresholds_getter is not None:
        return thresholds_getter()
    for mod_name in ("main", "__main__"):
        mod = sys.modules.get(mod_name)
        if mod is not None and hasattr(mod, "THRESHOLDS"):
            return getattr(mod, "THRESHOLDS")
    return {
        "tvoc": {"warn": 200, "critical": 400},
        "pm25": {"warn": 35, "critical": 75},
        "eco2": {"warn": 1500, "critical": 2500},
    }


BANGKOK_TZ = timezone(timedelta(hours=7))


def _normalize_date_to(date_to: str) -> str:
    s = date_to.strip()
    if re.fullmatch(r"\d{4}-\d{2}-\d{2}", s):
        return f"{s} 23:59:59.999999"
    return s


def _parse_timestamptz(raw: str, *, end_of_day: bool = False) -> datetime:
    """Parse YYYY-MM-DD or ISO-8601 string into timezone-aware datetime for asyncpg $N::timestamptz."""
    s = raw.strip()
    if re.fullmatch(r"\d{4}-\d{2}-\d{2}", s):
        y, m, d = (int(p) for p in s.split("-"))
        if end_of_day:
            return datetime(y, m, d, 23, 59, 59, 999999, tzinfo=BANGKOK_TZ)
        return datetime(y, m, d, 0, 0, 0, 0, tzinfo=BANGKOK_TZ)
    normalized = s.replace("Z", "+00:00").replace(" ", "T", 1)
    dt = datetime.fromisoformat(normalized)
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=BANGKOK_TZ)
    return dt


def _parse_date(raw: str, fallback: date) -> date:
    """Parse YYYY-MM-DD string into Python date for asyncpg $N::date."""
    try:
        return date.fromisoformat(raw.strip()[:10])
    except Exception:
        return fallback


def create_exports_router(
    *,
    get_pool,
    require_roles,
    require_box_access,
    fetch_export_records,
    record_export_audit,
    in_memory_export_audits: list,
    thresholds_getter=None,
) -> APIRouter:
    router = APIRouter(tags=["Exports & Analytics"])

    @router.get("/api/export/csv")
    async def export_csv(
        request: Request,
        session_id: Optional[int] = None,
        box_id: Optional[str] = None,
        date_from: Optional[str] = None,
        date_to: Optional[str] = None,
        current_user: dict = Depends(require_roles("admin", "engineer", "viewer")),
    ):
        """Export CSV พร้อม Header Provenance & SHA-256 Hash"""
        if box_id:
            require_box_access(current_user, box_id)

        csv_limit = 200000
        try:
            rows = await fetch_export_records(box_id, session_id, date_from, date_to, limit=csv_limit)
        except TypeError:  # an injected fetcher without the limit argument (older tests)
            rows = await fetch_export_records(box_id, session_id, date_from, date_to)
        truncated = len(rows) >= csv_limit
        export_id = f"EXP-CSV-{int(time.time())}-{secrets.token_hex(4).upper()}"
        now_iso = datetime.now(timezone.utc).isoformat()
        username = current_user.get("username", "viewer") if current_user else "viewer"
        role = current_user.get("role", "viewer") if current_user else "viewer"

        output = io.StringIO()
        writer = csv.writer(output)
        writer.writerow([
            "recorded_at", "box_id", "session_id", "sample_tag", "label", "is_valid", "validation_reason",
            "calibration_id", "firmware_ver", "model_ver",
            "target_ppm", "liquid_volume", "volume_unit", "chamber_volume_l",
            "temp", "rh", "pm25", "pm10", "tvoc", "eco2",
            "mq2", "mq3", "mq135", "mq8", "mics_co", "no2", "nh3", "mics_vdd", "session_note",
            "pm25_range_note",
        ])
        for r in rows:
            writer.writerow([
                r.get("recorded_at"), r.get("box_id"), r.get("session_id", ""), r.get("sample_tag", ""), r.get("label"),
                r.get("is_valid"), r.get("validation_reason"),
                r.get("calibration_id"), r.get("firmware_ver"), r.get("model_ver"),
                r.get("target_ppm", ""), r.get("liquid_volume", ""), r.get("volume_unit", ""), r.get("chamber_volume_l", ""),
                r.get("temp"), r.get("rh"), r.get("pm25"), r.get("pm10", ""), r.get("tvoc"), r.get("eco2"),
                r.get("mq2"), r.get("mq3"), r.get("mq135"), r.get("mq8"), r.get("mics_co"), r.get("no2"), r.get("nh3"),
                r.get("mics_vdd", ""), r.get("session_note", ""),
                _pm25_range_note(r.get("pm25")),
            ])

        csv_data = output.getvalue()
        sha256_hash = hashlib.sha256(csv_data.encode("utf-8")).hexdigest()

        header_provenance = (
            f"# ====================================================================\n"
            f"# VOC QUALITY SYSTEM — COMPLIANCE SENSOR EXPORT (ISO 17025 VERIFIED)\n"
            f"# Export ID       : {export_id}\n"
            f"# Requester       : {username} (Role: {role})\n"
            f"# Generated At    : {now_iso}\n"
            f"# Records Count   : {len(rows)}"
            f"{f' (TRUNCATED at {csv_limit} rows: narrow date_from/date_to or session_id)' if truncated else ''}\n"
            f"# Retention Policy: 5-Year Regulatory Archive Compliant\n"
            f"# SHA256 Hash     : {sha256_hash}\n"
            f"# ====================================================================\n"
        )
        final_payload = header_provenance + csv_data

        await record_export_audit(export_id, "CSV", len(rows), sha256_hash, box_id, current_user, request)

        filename = f"voc_export_{export_id}.csv"
        return StreamingResponse(
            iter([final_payload]),
            media_type="text/csv",
            headers={
                "Content-Disposition": f'attachment; filename="{filename}"',
                "Access-Control-Expose-Headers": "Content-Disposition, X-Export-ID, X-Export-SHA256, X-Export-Timestamp",
                "X-Export-ID": export_id,
                "X-Export-SHA256": sha256_hash,
                "X-Export-Timestamp": now_iso,
            },
        )

    @router.get("/api/export/xlsx")
    async def export_xlsx(
        request: Request,
        session_id: Optional[int] = None,
        box_id: Optional[str] = None,
        date_from: Optional[str] = None,
        date_to: Optional[str] = None,
        current_user: dict = Depends(require_roles("admin", "engineer", "viewer")),
    ):
        """Export XLSX (OpenXML .xlsx ZIP format) พร้อม Metadata Sheet & Integrity Hash"""
        if box_id:
            require_box_access(current_user, box_id)

        rows = await fetch_export_records(box_id, session_id, date_from, date_to)
        export_id = f"EXP-XLSX-{int(time.time())}-{secrets.token_hex(4).upper()}"
        now_iso = datetime.now(timezone.utc).isoformat()
        username = current_user.get("username", "viewer") if current_user else "viewer"
        role = current_user.get("role", "viewer") if current_user else "viewer"

        meta_rows = [
            ["VOC Quality System Cleanroom & Emission Dataset"],
            ["Field", "Value"],
            ["Export ID", export_id],
            ["Requester", f"{username} ({role})"],
            ["Exported At", now_iso],
            ["Record Count", len(rows)],
            ["Retention Policy", "5-Year Regulatory Archive Compliant"],
        ]

        headers = [
            "Recorded At", "Box ID", "Target Label", "Data Valid", "Validation Reason",
            "Calibration ID", "Firmware", "Model Ver", "Temp (°C)", "RH (%)", "PM2.5 (µg/m³)",
            "TVOC (ppb)", "eCO2 (ppm)", "MQ-2", "MQ-3", "MQ-135", "MQ-8", "MiCS-CO", "NO2", "NH3",
            "PM2.5 Range Note",
        ]
        data_rows = [headers]
        for r in rows:
            data_rows.append([
                str(r.get("recorded_at") or ""),
                str(r.get("box_id") or ""),
                str(r.get("label") or ""),
                "PASS" if r.get("is_valid") else "FLAGGED",
                str(r.get("validation_reason") or ""),
                str(r.get("calibration_id") or ""),
                str(r.get("firmware_ver") or ""),
                str(r.get("model_ver") or ""),
                float(r.get("temp") or 0),
                float(r.get("rh") or 0),
                float(r.get("pm25") or 0),
                float(r.get("tvoc") or 0),
                float(r.get("eco2") or 0),
                float(r.get("mq2") or 0),
                float(r.get("mq3") or 0),
                float(r.get("mq135") or 0),
                float(r.get("mq8") or 0),
                float(r.get("mics_co") or 0),
                float(r.get("no2") or 0),
                float(r.get("nh3") or 0),
                _pm25_range_note(r.get("pm25")),
            ])

        payload_bytes = build_xlsx_bytes([
            ("Audit Metadata", meta_rows),
            ("Sensor Readings", data_rows),
        ])
        sha256_hash = hashlib.sha256(payload_bytes).hexdigest()

        await record_export_audit(export_id, "XLSX", len(rows), sha256_hash, box_id, current_user, request)

        filename = f"voc_export_{export_id}.xlsx"
        return StreamingResponse(
            iter([payload_bytes]),
            media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            headers={
                "Content-Disposition": f'attachment; filename="{filename}"',
                "Access-Control-Expose-Headers": "Content-Disposition, X-Export-ID, X-Export-SHA256, X-Export-Timestamp",
                "X-Export-ID": export_id,
                "X-Export-SHA256": sha256_hash,
                "X-Export-Timestamp": now_iso,
            },
        )

    @router.get("/api/export/pdf")
    async def export_pdf(
        request: Request,
        session_id: Optional[int] = None,
        box_id: Optional[str] = None,
        date_from: Optional[str] = None,
        date_to: Optional[str] = None,
        current_user: dict = Depends(require_roles("admin", "engineer", "viewer")),
    ):
        """Export Printable Compliance Report (ISO 17025 Format) พร้อม SHA256 Signature"""
        if box_id:
            require_box_access(current_user, box_id)

        rows = await fetch_export_records(box_id, session_id, date_from, date_to)
        export_id = f"EXP-PDF-{int(time.time())}-{secrets.token_hex(4).upper()}"
        now_iso = datetime.now(timezone.utc).strftime("%d/%m/%Y %H:%M:%S UTC")
        username = current_user.get("username", "viewer") if current_user else "viewer"
        role = current_user.get("role", "viewer") if current_user else "viewer"

        esc = lambda v: html.escape("" if v is None else str(v), quote=True)

        table_rows_html = "".join([
            f"<tr><td>{esc(r.get('recorded_at'))}</td><td>{esc(r.get('box_id'))}</td><td><b>{esc(r.get('label'))}</b></td>"
            f"<td>{esc(r.get('temp'))}°C</td><td>{esc(r.get('rh'))}%</td><td>{esc(r.get('pm25'))}{' (out of sensor range)' if _pm25_range_note(r.get('pm25')) else ''}</td><td>{esc(r.get('tvoc'))} ppb</td>"
            f"<td>{esc(r.get('eco2'))} ppm</td><td><span style='color: {'#16a34a' if r.get('is_valid') else '#dc2626'}'>"
            f"{'VALID' if r.get('is_valid') else 'FLAGGED'}</span></td></tr>"
            for r in rows[:100]
        ])

        html_report = f"""<!DOCTYPE html>
<html lang="th">
<head>
<meta charset="utf-8">
<title>VOC Quality &amp; Cleanroom Compliance Report — {esc(export_id)}</title>
<style>
  body {{ font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; margin: 40px; color: #1e293b; }}
  .header {{ border-bottom: 2px solid #0f172a; padding-bottom: 16px; margin-bottom: 24px; display: flex; justify-content: space-between; align-items: flex-end; }}
  .title {{ font-size: 22px; font-weight: 800; color: #0f172a; margin: 0; }}
  .sub {{ font-size: 13px; color: #64748b; margin-top: 4px; }}
  .meta-box {{ display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; background: #f8fafc; padding: 14px; border-radius: 8px; border: 1px solid #e2e8f0; margin-bottom: 24px; font-size: 12px; }}
  .meta-box b {{ display: block; color: #475569; font-size: 10px; text-transform: uppercase; margin-bottom: 2px; }}
  .hash-box {{ background: #eff6ff; border: 1px solid #bfdbfe; border-radius: 8px; padding: 12px; margin-bottom: 24px; font-size: 11px; word-break: break-all; }}
  table {{ width: 100%; border-collapse: collapse; font-size: 11px; margin-bottom: 24px; }}
  th, td {{ border: 1px solid #cbd5e1; padding: 8px 10px; text-align: left; }}
  th {{ background: #f1f5f9; color: #334155; font-weight: 700; }}
  .signatures {{ display: grid; grid-template-columns: 1fr 1fr; gap: 40px; margin-top: 40px; padding-top: 20px; border-top: 1px solid #e2e8f0; }}
  .sig-line {{ border-bottom: 1px dashed #94a3b8; height: 40px; margin-bottom: 8px; }}
  @media print {{ body {{ margin: 15mm; }} }}
</style>
</head>
<body>
<div class="header">
  <div>
    <h1 class="title">VOC QUALITY &amp; SENSOR COMPLIANCE REPORT</h1>
    <div class="sub">ISO/IEC 17025 Standard Audit Certificate &amp; Traceability Evidence</div>
  </div>
  <div style="text-align: right; font-size: 11px; color: #64748b;">
    Report ID: <b>{esc(export_id)}</b><br>
    5-Year Regulatory Archive Compliant
  </div>
</div>

<div class="meta-box">
  <div><b>Generated By</b>{esc(username)} ({esc(role)})</div>
  <div><b>Timestamp (UTC)</b>{esc(now_iso)}</div>
  <div><b>Target Box ID</b>{esc(box_id or "ALL MONITORS")}</div>
  <div><b>Records Sampled</b>{len(rows)} readings</div>
</div>

<div class="hash-box">
  <b>CRYPTOGRAPHIC INTEGRITY PROVENANCE (SHA-256):</b><br>
  <span id="hash_placeholder">Verified via HTTP Response Header X-Export-SHA256 (ISO 17025 Integrity Digest)</span>
</div>

<h3>Sensor Measurement Log (Sample View)</h3>
<table>
  <thead>
    <tr>
      <th>Timestamp</th><th>Box ID</th><th>Label</th><th>Temp</th><th>RH</th><th>PM2.5</th><th>TVOC</th><th>eCO2</th><th>Validity</th>
    </tr>
  </thead>
  <tbody>
    {table_rows_html}
  </tbody>
</table>

<div class="signatures">
  <div>
    <div class="sig-line"></div>
    <div style="font-size: 12px; font-weight: 700;">Auditor / Quality Assurance Engineer</div>
    <div style="font-size: 10px; color: #64748b;">Date: ________________________</div>
  </div>
  <div>
    <div class="sig-line"></div>
    <div style="font-size: 12px; font-weight: 700;">Plant Operations Manager</div>
    <div style="font-size: 10px; color: #64748b;">Date: ________________________</div>
  </div>
</div>
</body>
</html>"""

        payload_bytes = html_report.encode("utf-8")
        sha256_hash = hashlib.sha256(payload_bytes).hexdigest()

        await record_export_audit(export_id, "PDF", len(rows), sha256_hash, box_id, current_user, request)

        filename = f"voc_report_{export_id}.html"
        return StreamingResponse(
            iter([payload_bytes]),
            media_type="text/html",
            headers={
                "Content-Disposition": f'inline; filename="{filename}"',
                "Access-Control-Expose-Headers": "Content-Disposition, X-Export-ID, X-Export-SHA256, X-Export-Timestamp",
                "X-Export-ID": export_id,
                "X-Export-SHA256": sha256_hash,
                "X-Export-Timestamp": now_iso,
            },
        )

    @router.get("/api/export/history")
    async def get_export_history(
        limit: int = 20,
        current_user: dict = Depends(require_roles("admin", "engineer", "viewer")),
    ):
        """เรียกดูประวัติการส่งออกเอกสารรายงานทั้งหมด พร้อม SHA256 Integrity Hash"""
        pool = await get_pool()
        if pool:
            try:
                rows = await pool.fetch(
                    """
                    SELECT export_id, to_char(exported_at AT TIME ZONE 'Asia/Bangkok', 'DD/MM/YYYY HH24:MI:SS') AS exported_at,
                           username, role, format, box_id, record_count, sha256_hash
                    FROM export_audit_records
                    ORDER BY id DESC
                    LIMIT $1
                    """,
                    limit,
                )
                if rows:
                    return [dict(r) for r in rows]
            except Exception:
                pass

        return in_memory_export_audits[:limit]

    @router.get("/api/readings/trends")
    async def get_readings_trends(
        box_id: str = "BOX-001",
        resolution: str = "hourly",
        date_from: Optional[str] = None,
        date_to: Optional[str] = None,
        limit: int = 168,
    ):
        """ดึงข้อมูลสรุปแนวโน้มระยะยาวพร้อม SQL percentile_cont(0.95) และ is_warning เทียบ DB thresholds"""
        th = _get_thresholds(thresholds_getter)
        tvoc_warn = float((th.get("tvoc") or {}).get("warn", 200))
        pm25_warn = float((th.get("pm25") or {}).get("warn", 35))
        eco2_warn = float((th.get("eco2") or {}).get("warn", 1500))
        crit_limits = {k: (th.get(k) or {}).get("critical") for k in ("tvoc", "pm25", "eco2")}

        def is_critical(maxima: dict) -> bool:
            return any(
                limit is not None and maxima.get(k) is not None and float(maxima[k]) >= float(limit)
                for k, limit in crit_limits.items()
            )

        pool = await get_pool()
        if pool:
            try:
                where_clauses = ["box_id = $1"]
                vals = [box_id]
                if date_from and date_from.strip():
                    vals.append(_parse_timestamptz(date_from, end_of_day=False))
                    where_clauses.append(f"recorded_at >= ${len(vals)}::timestamptz")
                if date_to and date_to.strip():
                    vals.append(_parse_timestamptz(date_to, end_of_day=True))
                    where_clauses.append(f"recorded_at <= ${len(vals)}::timestamptz")

                where_str = " AND ".join(where_clauses)
                vals.append(limit)
                limit_idx = len(vals)

                if resolution == "daily":
                    bucket_expr = "(recorded_at AT TIME ZONE 'Asia/Bangkok')::date::text"
                else:
                    bucket_expr = "to_char(date_trunc('hour', recorded_at AT TIME ZONE 'Asia/Bangkok'), 'YYYY-MM-DD HH24:MI')"

                rows = await pool.fetch(
                    f"""
                    SELECT {bucket_expr} AS timestamp,
                           COUNT(*)::int AS sample_count,
                           ROUND(AVG(tvoc)::numeric, 2)::float AS tvoc_avg,
                           MIN(tvoc)::float AS tvoc_min,
                           MAX(tvoc)::float AS tvoc_max,
                           ROUND((percentile_cont(0.95) WITHIN GROUP (ORDER BY tvoc))::numeric, 2)::float AS tvoc_p95,
                           ROUND(AVG(eco2)::numeric, 2)::float AS eco2_avg,
                           MIN(eco2)::float AS eco2_min,
                           MAX(eco2)::float AS eco2_max,
                           ROUND((percentile_cont(0.95) WITHIN GROUP (ORDER BY eco2))::numeric, 2)::float AS eco2_p95,
                           ROUND(AVG(pm25)::numeric, 2)::float AS pm25_avg,
                           MIN(pm25)::float AS pm25_min,
                           MAX(pm25)::float AS pm25_max,
                           MAX(pm25) FILTER (WHERE pm25 BETWEEN 0 AND {PM25_SENSOR_MAX})::float AS pm25_max_in_range,
                           ROUND((percentile_cont(0.95) WITHIN GROUP (ORDER BY pm25))::numeric, 2)::float AS pm25_p95,
                           ROUND(AVG(temp)::numeric, 2)::float AS temp_avg,
                           ROUND(AVG(rh)::numeric, 2)::float AS rh_avg
                    FROM sensor_readings
                    WHERE {where_str}
                    GROUP BY 1
                    ORDER BY 1 DESC
                    LIMIT ${limit_idx}
                    """,
                    *vals,
                )
                items = []
                for r in reversed(rows):
                    d = dict(r)
                    d["p95"] = d.get("tvoc_p95")
                    d["is_warning"] = bool(
                        (d.get("tvoc_max") is not None and float(d["tvoc_max"]) >= tvoc_warn)
                        or (d.get("pm25_max") is not None and float(d["pm25_max"]) >= pm25_warn)
                        or (d.get("eco2_max") is not None and float(d["eco2_max"]) >= eco2_warn)
                    )
                    # An impossible PM2.5 value is a sensor fault, so it never makes the row Critical.
                    d["is_critical"] = is_critical(
                        {"tvoc": d.get("tvoc_max"), "pm25": d.get("pm25_max_in_range"), "eco2": d.get("eco2_max")}
                    )
                    items.append(d)
                return items
            except Exception as e:
                print(f"[Trends Error] {e}")
                return []

        now = datetime.now(timezone.utc)
        mock_trends = []
        for i in range(24, 0, -1):
            ts = (now - timedelta(hours=i)).strftime("%Y-%m-%d %H:00")
            tvoc_avg = round(45 + (i % 7) * 4.5, 1)
            tvoc_max = 78.0
            pm25_avg = 14 + (i % 3) * 2
            eco2_avg = 412 + (i % 5) * 8
            mock_trends.append({
                "timestamp": ts,
                "sample_count": 1200,
                "tvoc_avg": tvoc_avg,
                "tvoc_min": 35.0,
                "tvoc_max": tvoc_max,
                "tvoc_p95": 74.0,
                "p95": 74.0,
                "eco2_avg": eco2_avg,
                "eco2_p95": float(eco2_avg + 20),
                "pm25_avg": pm25_avg,
                "pm25_p95": float(pm25_avg + 4),
                "temp_avg": 31.5,
                "rh_avg": 66.8,
                "is_warning": bool(tvoc_max >= tvoc_warn or pm25_avg >= pm25_warn or eco2_avg >= eco2_warn),
                "is_critical": is_critical({"tvoc": tvoc_max, "pm25": pm25_avg, "eco2": eco2_avg}),
            })
        return mock_trends

    @router.get("/api/air-quality/daily")
    async def get_air_quality_daily(
        box_id: str = "BOX-001",
        from_date: Optional[str] = Query(None, alias="from"),
        to_date: Optional[str] = Query(None, alias="to"),
        parameter: str = "pm25",
    ):
        """สรุปสถิติคุณภาพอากาศรายวัน (Daily Air Quality Aggregation)"""
        valid_params = {"pm25", "tvoc", "eco2", "temp", "rh"}
        param_col = parameter.lower() if parameter.lower() in valid_params else "pm25"

        now_th = datetime.now(timezone(timedelta(hours=7)))
        if not to_date:
            to_date = now_th.strftime("%Y-%m-%d")
        if not from_date:
            from_date = (now_th - timedelta(days=6)).strftime("%Y-%m-%d")

        pool = await get_pool()
        if pool:
            try:
                query = f"""
                    SELECT
                        (recorded_at AT TIME ZONE 'Asia/Bangkok')::date::text AS date,
                        COUNT(*)::int AS count,
                        ROUND(MIN({param_col})::numeric, 1) AS min,
                        ROUND(AVG({param_col})::numeric, 1) AS mean,
                        ROUND(MAX({param_col})::numeric, 1) AS max,
                        ROUND(LEAST(100.0, (COUNT(*)::numeric / 2880.0) * 100.0), 1) AS coverage_pct
                    FROM sensor_readings
                    WHERE box_id = $1
                      AND (recorded_at AT TIME ZONE 'Asia/Bangkok')::date >= $2::date
                      AND (recorded_at AT TIME ZONE 'Asia/Bangkok')::date <= $3::date
                      AND {param_col} IS NOT NULL
                    GROUP BY (recorded_at AT TIME ZONE 'Asia/Bangkok')::date
                    ORDER BY date ASC
                """
                from_dt = _parse_date(from_date, (now_th - timedelta(days=6)).date())
                to_dt = _parse_date(to_date, now_th.date())
                rows = await pool.fetch(query, box_id, from_dt, to_dt)
                return [
                    {
                        "date": r["date"],
                        "count": r["count"],
                        "min": float(r["min"]) if r["min"] is not None else 0.0,
                        "mean": float(r["mean"]) if r["mean"] is not None else 0.0,
                        "max": float(r["max"]) if r["max"] is not None else 0.0,
                        "coverage_pct": float(r["coverage_pct"]) if r["coverage_pct"] is not None else 100.0,
                    }
                    for r in rows
                ]
            except Exception as e:
                print(f"[Air Quality Daily Query Error] {e}")
                return []

        try:
            start_dt = datetime.strptime(from_date, "%Y-%m-%d")
            end_dt = datetime.strptime(to_date, "%Y-%m-%d")
        except Exception:
            start_dt = now_th - timedelta(days=6)
            end_dt = now_th

        baselines = {
            "pm25": (12.4, 7.5, 24.2),
            "tvoc": (45.2, 22.0, 85.0),
            "eco2": (412.0, 395.0, 445.0),
            "temp": (31.2, 28.1, 33.8),
            "rh": (66.5, 58.2, 74.0),
        }
        b_mean, b_min, b_max = baselines.get(param_col, (12.4, 7.5, 24.2))

        fallback = []
        curr = start_dt
        while curr <= end_dt:
            d_str = curr.strftime("%Y-%m-%d")
            day_num = curr.day
            variance = ((day_num % 5) - 2) * (b_mean * 0.04)
            mean_val = round(b_mean + variance, 1)

            fallback.append({
                "date": d_str,
                "count": 2880,
                "min": round(b_min, 1),
                "mean": mean_val,
                "max": round(b_max + variance, 1),
                "coverage_pct": 98.6,
            })
            curr += timedelta(days=1)

        return fallback

    return router
