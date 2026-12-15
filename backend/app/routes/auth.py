import json
import secrets
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.app.database import get_db
from backend.app.dependencies import enforce_rate_limit, require_admin, verify_csrf
from backend.app.models import Admin, AuditLog, SessionRecord
from backend.app.schemas import LoginInput, PasswordChangeInput
from backend.app.security import (
    hash_password,
    new_csrf_token,
    new_session_id,
    password_policy_issues,
    verify_password,
)
from backend.app.services import utc_now

router = APIRouter()
DUMMY_HASH = hash_password(secrets.token_urlsafe(32))


@router.get("/auth/csrf")
@router.get("/admin/csrf", include_in_schema=False)
def csrf_token(request: Request) -> dict[str, str]:
    token = request.state.session.get("csrf_token")
    if not token:
        token = new_csrf_token()
        request.state.session["csrf_token"] = token
    return {"csrfToken": str(token)}


@router.get("/auth/me")
@router.get("/admin/session", include_in_schema=False)
def current_session(
    request: Request,
    db: Session = Depends(get_db),
) -> dict:
    admin_id = request.state.session.get("admin_id")
    if not admin_id:
        return {"user": None}
    admin = db.get(Admin, str(admin_id))
    if not admin or not admin.is_active:
        request.state.session.clear()
        return {"user": None}
    return {"user": {"id": admin.id, "email": admin.email}}


@router.post("/auth/login")
@router.post("/admin/login", include_in_schema=False)
def login(
    payload: LoginInput,
    request: Request,
    db: Session = Depends(get_db),
    _: None = Depends(verify_csrf),
) -> dict:
    enforce_rate_limit(request, "admin-login", limit=5, window_seconds=15 * 60)
    email = payload.email.strip().lower()
    admin = db.scalar(select(Admin).where(Admin.email == email))
    valid, needs_rehash = verify_password(payload.password, admin.password_hash if admin else DUMMY_HASH)
    if not admin or not admin.is_active or not valid:
        raise HTTPException(status_code=401, detail="Email or password is incorrect.")

    if needs_rehash:
        admin.password_hash = hash_password(payload.password)
        admin.updated_at = utc_now()

    old_session_id = request.state.session_id
    new_id = new_session_id()
    if old_session_id:
        request.state.delete_session_ids.append(old_session_id)
    request.state.session_id = new_id
    request.state.session.clear()
    request.state.session.update({
        "admin_id": admin.id,
        "csrf_token": new_csrf_token(),
    })
    db.add(AuditLog(
        id=str(uuid4()),
        admin_id=admin.id,
        action="auth.login",
        target_type="admin",
        target_id=admin.id,
        created_at=utc_now(),
    ))
    db.commit()
    return {
        "user": {"id": admin.id, "email": admin.email},
        "csrfToken": request.state.session["csrf_token"],
    }


@router.post("/auth/logout", status_code=204)
@router.post("/admin/logout", status_code=204, include_in_schema=False)
def logout(
    request: Request,
    admin: Admin = Depends(require_admin),
    _: None = Depends(verify_csrf),
) -> None:
    request.state.session.clear()
    request.state.clear_session = True
    request.state.session_id = request.cookies.get("revolution.sid")
    request.state.session = {}
    del admin


@router.post("/auth/password")
def change_password(
    payload: PasswordChangeInput,
    request: Request,
    db: Session = Depends(get_db),
    admin: Admin = Depends(require_admin),
    _: None = Depends(verify_csrf),
) -> dict[str, str]:
    valid, _needs_rehash = verify_password(payload.currentPassword, admin.password_hash)
    if not valid:
        raise HTTPException(status_code=400, detail="Current password is incorrect.")
    if not secrets.compare_digest(payload.newPassword, payload.confirmPassword):
        raise HTTPException(status_code=400, detail="New passwords do not match.")
    if secrets.compare_digest(payload.currentPassword, payload.newPassword):
        raise HTTPException(status_code=400, detail="Choose a new password different from the current password.")
    password_issues = password_policy_issues(payload.newPassword)
    if password_issues:
        raise HTTPException(
            status_code=400,
            detail=f"Password must satisfy: {'; '.join(password_issues)}.",
        )

    admin.password_hash = hash_password(payload.newPassword)
    admin.updated_at = utc_now()
    current_session_id = request.state.session_id
    for session_record in db.scalars(select(SessionRecord)).all():
        try:
            session_data = json.loads(session_record.data)
        except ValueError:
            db.delete(session_record)
            continue
        if not isinstance(session_data, dict):
            db.delete(session_record)
            continue
        if (
            session_data.get("admin_id", session_data.get("adminId")) == admin.id
            and session_record.sid != current_session_id
        ):
            db.delete(session_record)
    audit = AuditLog(
        id=str(uuid4()),
        admin_id=admin.id,
        action="auth.password_change",
        target_type="admin",
        target_id=admin.id,
        created_at=utc_now(),
    )
    db.add(audit)
    new_token = new_csrf_token()
    request.state.session["csrf_token"] = new_token
    db.commit()
    return {"message": "Password changed successfully.", "csrfToken": new_token}

