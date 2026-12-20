"""Outbound notifications: email (Resend / SMTP) and OTA lifecycle messages.

Moved verbatim from main.py (2026-12-20 refactor); behaviour unchanged.
"""
import asyncio
import json
import os
import urllib.request
from datetime import datetime, timedelta, timezone
from line_adapter import send_escalation_alert_async
from core.config import _SYSTEM_CONFIG_STATE

async def notify_ota_event(
    *,
    event_type: str,
    box_id: str,
    version: str,
    message: str,
    level: str = "Info",
    pool=None,
) -> None:
    """Broadcast OTA lifecycle events (publish/rollback/success/failed) to Alerts audit trail, LINE OA, and Email."""
    now_utc = datetime.now(timezone.utc)
    if pool:
        try:
            # Record resolved Info entry in alerts so operators see OTA history without a false red alarm
            if level != "Critical":
                await pool.execute(
                    """
                    INSERT INTO alerts (box_id, level, message, status, resolved_at, resolved_by, source_screen)
                    VALUES ($1, $2, $3, 'Resolved', NOW(), 'OTA System', 'OTA System')
                    """,
                    box_id, level, message,
                )
        except Exception as e:
            print(f"[OTA Notify DB Notice] {e}")

    # LINE OA push (best-effort, non-blocking)
    try:
        sub_ids: list[str] = []
        if pool:
            subs = await pool.fetch("SELECT line_user_id FROM line_subscribers WHERE is_active = TRUE")
            sub_ids = [s["line_user_id"] for s in subs if s.get("line_user_id")]
        cfg_group = ((_SYSTEM_CONFIG_STATE.get("lineConfig") or {}).get("groupId") or "").strip()
        if cfg_group and cfg_group not in sub_ids:
            sub_ids.append(cfg_group)
        if sub_ids:
            await send_escalation_alert_async(
                {
                    "id": 0,
                    "box_id": box_id,
                    "level": level,
                    "message": message,
                    "created_at": now_utc.isoformat(),
                },
                sub_ids,
            )
    except Exception as e:
        print(f"[OTA LINE Notify Notice] {e}")

    # Email push via Resend/SMTP (best-effort, non-blocking)
    try:
        raw_rcpts = ((_SYSTEM_CONFIG_STATE.get("emailConfig") or {}).get("recipients") or "").strip()
        rcpts = [r.strip() for r in raw_rcpts.split(",") if "@" in r]
        if rcpts and _is_email_configured():
            now_th = datetime.now(timezone(timedelta(hours=7))).strftime("%Y-%m-%d %H:%M:%S ICT")
            subj = f"[VOC / E-Nose OTA] {event_type} — {box_id} (v{version})"
            body = (
                f"{message}\n\n"
                f"Device: {box_id}\n"
                f"Version: v{version}\n"
                f"Event: {event_type}\n"
                f"Timestamp: {now_th}\n"
            )
            if _is_resend_configured():
                await asyncio.to_thread(_send_resend_email_sync, rcpts, subj, body)
            else:
                await asyncio.to_thread(_send_smtp_email_sync, rcpts, subj, body)
    except Exception as e:
        print(f"[OTA Email Notify Notice] {e}")


def _is_resend_configured() -> bool:
    return bool((os.getenv("RESEND_API_KEY") or "").strip())


def _is_smtp_configured() -> bool:
    return bool(
        (os.getenv("SMTP_HOST") or "").strip()
        and (os.getenv("SMTP_USER") or "").strip()
        and (os.getenv("SMTP_PASS") or "").strip()
    )


def _is_email_configured() -> bool:
    return _is_resend_configured() or _is_smtp_configured()


def _send_resend_email_sync(recipients: list[str], subject: str, body_text: str) -> dict:
    api_key = (os.getenv("RESEND_API_KEY") or "").strip()
    sender = (os.getenv("RESEND_FROM") or "VOC / E-Nose Alert <onboarding@resend.dev>").strip()
    payload = json.dumps({
        "from": sender,
        "to": recipients,
        "subject": subject,
        "text": body_text,
    }).encode("utf-8")
    req = urllib.request.Request(
        "https://api.resend.com/emails",
        data=payload,
        method="POST",
        headers={
            "Authorization": f"Bearer {api_key}",
            "Content-Type": "application/json",
            "User-Agent": "VOC-ENose-Platform/1.0",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=12) as resp:
            raw = resp.read().decode("utf-8", errors="replace")
            return json.loads(raw) if raw else {"status": resp.status}
    except urllib.error.HTTPError as he:
        err_body = he.read().decode("utf-8", errors="replace")
        raise RuntimeError(f"Resend API HTTP {he.code}: {err_body}") from he


def _send_smtp_email_sync(recipients: list[str], subject: str, body_text: str) -> None:
    import smtplib
    from email.message import EmailMessage

    host = (os.getenv("SMTP_HOST") or "").strip()
    port = int((os.getenv("SMTP_PORT") or "587").strip())
    user = (os.getenv("SMTP_USER") or "").strip()
    password = (os.getenv("SMTP_PASS") or "").strip()
    sender = (os.getenv("SMTP_FROM") or user).strip()

    msg = EmailMessage()
    msg["Subject"] = subject
    msg["From"] = sender
    msg["To"] = ", ".join(recipients)
    msg.set_content(body_text)

    if port == 465:
        with smtplib.SMTP_SSL(host, port, timeout=8) as server:
            server.login(user, password)
            server.send_message(msg)
    else:
        with smtplib.SMTP(host, port, timeout=8) as server:
            server.ehlo()
            server.starttls()
            server.ehlo()
            server.login(user, password)
            server.send_message(msg)
