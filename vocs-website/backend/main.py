"""VOC / E-Nose backend entry point: app setup, middleware and router wiring only.

Layout (split out of this file on 2026-12-20):
  core/      config + env, shared runtime state, auth / RBAC / rate limits / audit
  services/  background loops, notifications, OTA file store, export helpers, DB bootstrap
  routers/   HTTP endpoints, one module per area (devices, ingest, dashboard, settings, ...)
  migrations/ the only place the DB schema is defined
"""
import asyncio
import os
import time
from contextlib import asynccontextmanager
from db import connect_db, disconnect_db, get_pool
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from model_loader import load_model
from core.config import ACCESS_TOKEN_EXPIRE_MINUTES, IS_PRODUCTION, KIOSK_EMERGENCY_PIN, THRESHOLDS, _KIOSK_PIN_FAILURES, _KIOSK_PIN_MAX_ATTEMPTS, _KIOSK_PIN_WINDOW_SEC, _SYSTEM_CONFIG_STATE
from core.security import _check_login_rate_limit, _record_login_failure, _reset_login_failures, _verify_device_auth, create_access_token, get_current_user, get_current_user_optional, get_password_hash, log_activity, record_audit_event, require_box_access, require_roles, verify_admin_key, verify_password
from core.state import SENSOR_SPECS, _APP_START_TIME, _MAINTENANCE_STATE, _METRICS, _dashboard_cache, _in_memory_alerts, _in_memory_audit_events, _in_memory_export_audits, _in_memory_line_subscribers, _in_memory_users, _in_memory_work_orders, _on_training_session_state_change, clear_ota_in_progress, is_experiment_alert_muted, is_ota_in_progress, mark_ota_in_progress
from routers.alerts import create_alerts_router
from routers.auth import create_auth_router
from routers.dashboard import router as dashboard_router
from routers.devices import router as devices_router
from routers.emissions import create_emissions_router
from routers.experiment_exports import router as experiment_exports_router
from routers.exports import create_exports_router
from routers.ingest import router as ingest_router
from routers.line import create_line_router
from routers.maintenance import create_maintenance_router
from routers.models import router as models_router
from routers.operational import create_operational_router
from routers.ota import create_ota_router
from routers.settings import router as settings_router
from routers.training import create_training_router
from schemas import WorkOrderCreateRequest
from services.background import check_offline_devices_once, device_offline_watchdog_task, downsampling_retention_task, purge_old_data_task, sla_escalation_monitor_task
from services.export_records import _fetch_export_records, _record_export_audit
from services.maintenance_view import _calculate_maintenance_view
from services.notify import notify_ota_event
from services.ota_store import OTA_BIN_PATH, OTA_DIR, OTA_META_PATH, _get_ota_signing_key, _load_ota_meta, _save_ota_meta
from services.schema_bootstrap import _init_db_tables

@asynccontextmanager
async def lifespan(app: FastAPI):
    if IS_PRODUCTION:
        required = ("JWT_SECRET_KEY", "ADMIN_API_KEY", "OTA_SIGNING_KEY", "DEFAULT_DEVICE_TOKEN")
        missing = [name for name in required if not os.getenv(name)]
        if missing:
            raise RuntimeError(f"CRITICAL: Production configuration missing environment variables: {', '.join(missing)}")
        insecure_defaults = {
            "JWT_SECRET_KEY": {
                "voc-dev-secret-key-change-in-production",
                "voc-secret-key-change-in-production",
                "secret",
                "change-me",
                "default",
            },
            "OTA_SIGNING_KEY": {"voc_ota_root_signing_key_2026", "secret", "change-me"},
            "ADMIN_API_KEY": {"voc_admin_secret_key_2026", "secret", "change-me"},
            "DEFAULT_DEVICE_TOKEN": {"voc-device-box001-secret-token", "secret", "change-me"},
        }
        for key, bad_vals in insecure_defaults.items():
            val = os.getenv(key, "").strip()
            if val in bad_vals:
                raise RuntimeError(f"CRITICAL: {key} is configured with an insecure default value in production.")
        kiosk_pin = os.getenv("KIOSK_EMERGENCY_PIN", "1234").strip()
        if kiosk_pin in {"1234", "0000", "9999", ""}:
            raise RuntimeError("CRITICAL: KIOSK_EMERGENCY_PIN is configured with an insecure default value in production.")
    await connect_db()
    await _init_db_tables()
    load_model()  # โหลด AI Model ตอนเริ่มต้น
    
    # เริ่ม Background Tasks
    purge_task = asyncio.create_task(purge_old_data_task())
    sla_task = asyncio.create_task(sla_escalation_monitor_task())
    downsample_task = asyncio.create_task(downsampling_retention_task())
    watchdog_task = asyncio.create_task(device_offline_watchdog_task())
    
    yield
    
    # ปิดการเชื่อมต่อเมื่อหยุดการทำงาน
    watchdog_task.cancel()
    downsample_task.cancel()
    sla_task.cancel()
    purge_task.cancel()
    await disconnect_db()


app = FastAPI(title="VOC / E-Nose API", lifespan=lifespan)

# ------------------------------------------------------------------
# CORS CONFIGURATION (Restricted to verified origins — W0 Security)
# ------------------------------------------------------------------
cors_origins_env = os.getenv("CORS_ORIGINS", "")
if cors_origins_env.strip():
    allowed_origins = [orig.strip() for orig in cors_origins_env.split(",") if orig.strip()]
else:
    allowed_origins = [
        "http://localhost:5173",
        "http://localhost:3000",
        "http://127.0.0.1:5173",
        "http://127.0.0.1:3000",
        "https://voc-quality.vercel.app",
        "https://voc-quality.web.app",
        "https://voc-backend-api.onrender.com",
    ]

app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_origin_regex=r"https://voc-quality(-[a-z0-9-]+)?\.vercel\.app",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["Content-Disposition"],
)

@app.middleware("http")
async def security_and_metrics_middleware(request: Request, call_next):
    start = time.perf_counter()
    response = None
    try:
        response = await call_next(request)
        if response.status_code >= 500:
            _METRICS["total_errors"] += 1
        return response
    except Exception:
        _METRICS["total_errors"] += 1
        raise
    finally:
        duration_ms = (time.perf_counter() - start) * 1000.0
        _METRICS["total_requests"] += 1
        _METRICS["total_latency_ms"] += duration_ms
        if request.url.path in ("/api/ingest", "/api/readings"):
            _METRICS["ingest_requests"] += 1
        if response is not None:
            response.headers["X-Content-Type-Options"] = "nosniff"
            response.headers["X-Frame-Options"] = "DENY"
            response.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"
            response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
            response.headers["Permissions-Policy"] = "camera=(), geolocation=(), microphone=()"
            response.headers["Content-Security-Policy"] = "frame-ancestors 'none'; object-src 'none'; base-uri 'none'"
            response.headers["X-Response-Time"] = f"{duration_ms:.2f}ms"

# Register Operational Health & SRE Metrics Router (Phase 6.1 Modularization)
app.include_router(
    create_operational_router(
        get_pool=get_pool,
        app_start_time=_APP_START_TIME,
        metrics=_METRICS,
        in_memory_alerts=_in_memory_alerts,
    )
)


# ==================================================================
# Phase W1: AUTHENTICATION, USER MANAGEMENT & AUDIT TRAIL ENDPOINTS
# ==================================================================
# Auth, Users & Audit Trail — Registered via routers/auth.py (Phase 6.1)
app.include_router(
    create_auth_router(
        get_pool=get_pool,
        get_current_user=get_current_user,
        require_roles=require_roles,
        verify_password=verify_password,
        get_password_hash=get_password_hash,
        create_access_token=create_access_token,
        record_audit_event=record_audit_event,
        check_login_rate_limit=_check_login_rate_limit,
        record_login_failure=_record_login_failure,
        reset_login_failures=_reset_login_failures,
        access_token_expire_minutes=ACCESS_TOKEN_EXPIRE_MINUTES,
        in_memory_users=_in_memory_users,
        in_memory_audit_events=_in_memory_audit_events,
    )
)

# Routes moved out of main.py; included here to keep the original route order.
app.include_router(devices_router)

# OTA Firmware Lifecycle & Model Artifact Governance — Registered via routers/ota.py (Phase 6.1)
app.include_router(
    create_ota_router(
        get_pool=get_pool,
        verify_admin_key=verify_admin_key,
        require_roles=require_roles,
        get_current_user_optional=get_current_user_optional,
        verify_device_auth=_verify_device_auth,
        record_audit_event=record_audit_event,
        log_activity=log_activity,
        get_ota_signing_key=_get_ota_signing_key,
        load_ota_meta=_load_ota_meta,
        save_ota_meta=_save_ota_meta,
        ota_dir=OTA_DIR,
        ota_bin_path=OTA_BIN_PATH,
        ota_meta_path=OTA_META_PATH,
        is_production=IS_PRODUCTION,
        mark_ota_in_progress=mark_ota_in_progress,
        clear_ota_in_progress=clear_ota_in_progress,
        notify_ota_event=notify_ota_event,
    )
)

# Routes moved out of main.py; included here to keep the original route order.
app.include_router(settings_router)

# Routes moved out of main.py; included here to keep the original route order.
app.include_router(models_router)

# Routes moved out of main.py; included here to keep the original route order.
app.include_router(dashboard_router)


# Alert Lifecycle & Kiosk Emergency — Registered via routers/alerts.py (Phase 6.1)
app.include_router(
    create_alerts_router(
        get_pool=get_pool,
        require_roles=require_roles,
        require_box_access=require_box_access,
        record_audit_event=record_audit_event,
        in_memory_alerts=_in_memory_alerts,
        kiosk_emergency_pin=KIOSK_EMERGENCY_PIN,
        kiosk_pin_failures=_KIOSK_PIN_FAILURES,
        kiosk_pin_max_attempts=_KIOSK_PIN_MAX_ATTEMPTS,
        kiosk_pin_window_sec=_KIOSK_PIN_WINDOW_SEC,
        get_current_user_optional=get_current_user_optional,
    )
)

# Routes moved out of main.py; included here to keep the original route order.
app.include_router(ingest_router)


app.include_router(
    create_training_router(
        get_pool=get_pool,
        on_session_state_change=_on_training_session_state_change,
    )
)

# Routes moved out of main.py; included here to keep the original route order.
app.include_router(experiment_exports_router)


# Compliance Exports, Downsampled Trends & Daily Air Quality — Registered via routers/exports.py (Phase 6.1)
app.include_router(
    create_exports_router(
        get_pool=get_pool,
        require_roles=require_roles,
        require_box_access=require_box_access,
        fetch_export_records=_fetch_export_records,
        record_export_audit=_record_export_audit,
        in_memory_export_audits=_in_memory_export_audits,
        thresholds_getter=lambda: THRESHOLDS,
    )
)


# ==================================================================
# Phase W5: EXHAUST STACKS, EMISSION PERMITS & ANNUAL MASS REPORTS
# ==================================================================
# Emissions & Statutory Stack Reporting — Registered via routers/emissions.py (Phase 6.1)
app.include_router(
    create_emissions_router(
        get_pool=get_pool,
        require_roles=require_roles,
        record_audit_event=record_audit_event,
        is_production=IS_PRODUCTION,
    )
)

# Maintenance, Work Orders & Diagnostics — Registered via routers/maintenance.py (Phase 6.1)
app.include_router(
    create_maintenance_router(
        get_pool=get_pool,
        require_roles=require_roles,
        require_box_access=require_box_access,
        record_audit_event=record_audit_event,
        work_order_model=WorkOrderCreateRequest,
        in_memory_work_orders=_in_memory_work_orders,
        maintenance_state=_MAINTENANCE_STATE,
        sensor_specs=SENSOR_SPECS,
        calculate_maintenance_view=_calculate_maintenance_view,
    )
)



# ==================================================================
# LINE BOT WEBHOOK — Registered via routers/line.py (Phase 6.1)
# ==================================================================
app.include_router(
    create_line_router(
        get_pool=get_pool,
        require_roles=require_roles,
        in_memory_line_subscribers=_in_memory_line_subscribers,
    )
)


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8000)
