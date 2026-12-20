"""JWT auth, RBAC dependencies, device/admin auth, rate limits and the audit trail.

Moved verbatim from main.py (2026-12-20 refactor); behaviour unchanged.
"""
import bcrypt
import json
import jwt
import secrets
import time
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from db import get_pool
from fastapi import Depends, HTTPException, Header, Request
from typing import Optional
from core.config import ACCESS_TOKEN_EXPIRE_MINUTES, ADMIN_API_KEY, DEFAULT_DEVICE_TOKEN, IS_PRODUCTION, JWT_ALGORITHM, JWT_SECRET_KEY
from core.state import _in_memory_audit_events, _in_memory_users

# ==================================================================
# RATE LIMITER — Token bucket per IP สำหรับ /api/ingest และ Login Guard
# ==================================================================
_rate_buckets: dict = defaultdict(lambda: {"tokens": 10.0, "last": time.monotonic()})
RATE_LIMIT_RPS  = 5    # requests per second ต่อ IP
RATE_LIMIT_BURST = 10  # burst สูงสุด

def _check_rate_limit(ip: str) -> bool:
    """Token bucket — คืน True ถ้า allowed, False ถ้า throttled"""
    bucket = _rate_buckets[ip]
    now    = time.monotonic()
    elapsed = now - bucket["last"]
    bucket["tokens"] = min(RATE_LIMIT_BURST, bucket["tokens"] + elapsed * RATE_LIMIT_RPS)
    bucket["last"]   = now
    if bucket["tokens"] >= 1:
        bucket["tokens"] -= 1
        return True
    return False

# Rate Limiter ป้องกันการโจมตีแบบ Brute-force ในหน้าเข้าสู่ระบบ (/api/auth/login)
_login_failures: dict = defaultdict(lambda: {"count": 0, "reset_at": 0.0})
LOGIN_RATE_LIMIT_MAX_FAILS = 5
LOGIN_RATE_LIMIT_LOCKOUT_SEC = 60.0

def _check_login_rate_limit(ip: str) -> bool:
    """คืน True ถ้า allowed, False ถ้าถูกระงับชั่วคราวจากการเดารหัสผ่านซ้ำ"""
    now = time.monotonic()
    entry = _login_failures[ip]
    if now > entry["reset_at"]:
        entry["count"] = 0
        entry["reset_at"] = now + LOGIN_RATE_LIMIT_LOCKOUT_SEC
    return entry["count"] < LOGIN_RATE_LIMIT_MAX_FAILS

def _record_login_failure(ip: str):
    now = time.monotonic()
    entry = _login_failures[ip]
    if now > entry["reset_at"]:
        entry["count"] = 1
        entry["reset_at"] = now + LOGIN_RATE_LIMIT_LOCKOUT_SEC
    else:
        entry["count"] += 1

def _reset_login_failures(ip: str):
    if ip in _login_failures:
        del _login_failures[ip]


async def log_activity(category: str, action: str, status: str = "INFO", detail: str = ""):
    """บันทึก Log ลงฐานข้อมูลถาวร เพื่อให้เรียกดูย้อนหลังได้ไม่สูญหายแม้ reload หน้าเว็บ"""
    try:
        pool = await get_pool()
        if pool:
            await pool.execute(
                "INSERT INTO system_logs (category, action, status, detail) VALUES ($1, $2, $3, $4)",
                category, action, status, detail
            )
    except Exception as e:
        print(f"[Log Error] {e}")


# ------------------------------------------------------------------
# APPEND-ONLY AUDIT TRAIL HELPER (Phase W1)
# ------------------------------------------------------------------
async def record_audit_event(
    action: str,
    resource_type: str,
    resource_id: Optional[str] = None,
    details: Optional[dict] = None,
    user: Optional[dict] = None,
    status: str = "SUCCESS",
    ip: Optional[str] = None,
):
    """
    บันทึกเหตุการณ์ลงใน Append-only Audit Trail (Phase W1)
    ไม่สามารถแก้ไขหรือลบย้อนหลังได้ เพื่อการตรวจสอบย้อนหลัง 5 ปี
    """
    entry = {
        "id": len(_in_memory_audit_events) + 1,
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "user_id": user.get("id") if user else None,
        "username": user.get("username") if user else "anonymous",
        "role": user.get("role") if user else "system",
        "ip_address": ip or "0.0.0.0",
        "action": action,
        "resource_type": resource_type,
        "resource_id": str(resource_id) if resource_id is not None else None,
        "details": details or {},
        "status": status,
    }
    _in_memory_audit_events.insert(0, entry)
    if len(_in_memory_audit_events) > 1000:
        _in_memory_audit_events.pop()

    try:
        pool = await get_pool()
        if pool:
            await pool.execute(
                """
                INSERT INTO audit_events 
                    (user_id, username, role, ip_address, action, resource_type, resource_id, details, status)
                VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9)
                """,
                entry["user_id"], entry["username"], entry["role"], entry["ip_address"],
                entry["action"], entry["resource_type"], entry["resource_id"],
                json.dumps(entry["details"], ensure_ascii=False), entry["status"]
            )
    except Exception as e:
        print(f"[Audit Trail DB Error] {e}")


# ------------------------------------------------------------------
# AUTHENTICATION & RBAC UTILITIES (Phase W1)
# ------------------------------------------------------------------
def create_access_token(data: dict, expires_delta: Optional[timedelta] = None) -> str:
    to_encode = data.copy()
    if expires_delta:
        expire = datetime.now(timezone.utc) + expires_delta
    else:
        expire = datetime.now(timezone.utc) + timedelta(minutes=ACCESS_TOKEN_EXPIRE_MINUTES)
    to_encode.update({"exp": expire, "iat": datetime.now(timezone.utc)})
    return jwt.encode(to_encode, JWT_SECRET_KEY, algorithm=JWT_ALGORITHM)


def verify_password(plain_password: str, hashed_password: str) -> bool:
    try:
        return bcrypt.checkpw(plain_password.encode("utf-8"), hashed_password.encode("utf-8"))
    except Exception:
        return False


def get_password_hash(password: str) -> str:
    return bcrypt.hashpw(password.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")


async def get_current_user_optional(
    request: Request,
    authorization: Optional[str] = Header(None, alias="Authorization"),
) -> Optional[dict]:
    """ดึงข้อมูลผู้ใช้จาก JWT Token ถ้ามี (ไม่บังคับ — คืน None ถ้าไม่มีหรือหมดอายุ)"""
    token = None
    if authorization and authorization.lower().startswith("bearer "):
        token = authorization[7:].strip()
    
    if not token:
        return None

    try:
        payload = jwt.decode(token, JWT_SECRET_KEY, algorithms=[JWT_ALGORITHM])
        user_id = payload.get("sub")
        username = payload.get("username")
        role = payload.get("role")
        if not user_id or not username or not role:
            return None
        user = {
            "id": int(user_id),
            "username": username,
            "role": role,
            "full_name": payload.get("full_name", username),
            "site": payload.get("site", "Main Plant"),
        }
        pool = await get_pool()
        if pool:
            row = await pool.fetchrow(
                "SELECT is_active, role, site, assigned_boxes FROM users WHERE id = $1", user["id"]
            )
            if not row or not row["is_active"]:
                return None
            user["role"] = row["role"]
            user["site"] = row["site"]
            user["assigned_boxes"] = list(row["assigned_boxes"] or [])
        else:
            in_mem = _in_memory_users.get(username.lower())
            if in_mem:
                user["role"] = in_mem.get("role", role)
                user["site"] = in_mem.get("site", "Main Plant")
                user["assigned_boxes"] = list(in_mem.get("assigned_boxes") or ["BOX-001", "BOX-002"])
            else:
                user["assigned_boxes"] = ["BOX-001", "BOX-002"]
        return user
    except Exception:
        return None


async def get_current_user(
    request: Request,
    authorization: Optional[str] = Header(None, alias="Authorization"),
) -> dict:
    """ดึงข้อมูลผู้ใช้จาก JWT Token (บังคับ — คืน 401 Unauthorized ถ้าไม่มีสิทธิ์)"""
    user = await get_current_user_optional(request, authorization)
    if not user:
        raise HTTPException(
            status_code=401,
            detail="Authentication required: Please provide a valid Bearer token.",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return user


def require_roles(*allowed_roles: str):
    """Dependency สำหรับตรวจสอบ Role-based Access Control (RBAC)"""
    async def role_checker(current_user: dict = Depends(get_current_user)):
        if current_user["role"] not in allowed_roles:
            raise HTTPException(
                status_code=403,
                detail=f"Forbidden: Role '{current_user['role']}' does not have permission. Allowed roles: {list(allowed_roles)}"
            )
        return current_user
    return role_checker


def require_box_access(user: dict, box_id: str) -> None:
    """Admin is global; all other users need an explicit box assignment."""
    if user["role"] == "admin":
        return
    if box_id not in (user.get("assigned_boxes") or []):
        raise HTTPException(status_code=403, detail="Forbidden: user is not assigned to this box.")


async def _verify_device_auth(box_id: str, device_token: Optional[str], pool) -> bool:
    """ตรวจสอบความถูกต้องของ Device Token สำหรับ ESP32 Ingest"""
    if not device_token:
        return False
    # รองรับ dev tokens เฉพาะโหมด development เท่านั้น (ห้ามใช้ใน production)
    if not IS_PRODUCTION and device_token in (DEFAULT_DEVICE_TOKEN, "voc_device_secret_2026", "voc-device-box001-secret-token"):
        return True
    if pool:
        try:
            token_hash = await pool.fetchval(
                "SELECT device_token_hash FROM devices WHERE box_id = $1 AND is_active = TRUE",
                box_id
            )
            if token_hash and verify_password(device_token, token_hash):
                return True
        except Exception as e:
            print(f"[Device Auth Error] {e}")
    return False

async def verify_admin_key(
    request: Request,
    x_admin_key: Optional[str] = Header(None, alias="X-Admin-Key"),
    authorization: Optional[str] = Header(None, alias="Authorization"),
):
    """
    ตรวจสอบสิทธิ์ Admin สำหรับ API ที่มีความเสี่ยงสูง:
    1. รองรับ Header 'X-Admin-Key' สำหรับ Script / CI / Tooling
    2. รองรับ JWT Bearer Token ของ User ที่มี Role 'admin'
    """
    token = None
    if x_admin_key:
        token = x_admin_key.strip()
    elif authorization and not authorization.lower().startswith("bearer "):
        token = authorization.strip()

    # ตรวจสอบกับ ADMIN_API_KEY
    if ADMIN_API_KEY and token and secrets.compare_digest(token, ADMIN_API_KEY):
        return True

    # ตรวจสอบกับ JWT User Token
    jwt_user = await get_current_user_optional(request, authorization)
    if jwt_user:
        if jwt_user.get("role") == "admin":
            return True
        raise HTTPException(
            status_code=403,
            detail=f"Forbidden: Role '{jwt_user.get('role')}' does not have admin privileges."
        )

    raise HTTPException(
        status_code=401,
        detail="Unauthorized: Admin privileges or valid Admin API Key required."
    )
