import hmac
import time
from collections import defaultdict, deque

from fastapi import Depends, HTTPException, Request
from sqlalchemy.orm import Session

from backend.app.database import get_db
from backend.app.models import Admin

_attempts: dict[tuple[str, str], deque[float]] = defaultdict(deque)


def verify_csrf(request: Request) -> None:
    expected = request.state.session.get("csrf_token")
    supplied = request.headers.get("x-csrf-token")
    if not expected or not supplied or not hmac.compare_digest(str(expected), supplied):
        raise HTTPException(
            status_code=403,
            detail="Invalid or missing CSRF token. Refresh the page and try again.",
        )


def require_admin(
    request: Request,
    db: Session = Depends(get_db),
) -> Admin:
    admin_id = request.state.session.get("admin_id")
    if not admin_id:
        raise HTTPException(status_code=401, detail="Sign in is required.")
    admin = db.get(Admin, str(admin_id))
    if not admin or not admin.is_active:
        request.state.session.clear()
        raise HTTPException(status_code=401, detail="Sign in is required.")
    return admin


def enforce_rate_limit(request: Request, bucket: str, limit: int, window_seconds: int) -> None:
    now = time.monotonic()
    key = (bucket, request.client.host if request.client else "unknown")
    attempts = _attempts[key]
    while attempts and now - attempts[0] >= window_seconds:
        attempts.popleft()
    if len(attempts) >= limit:
        raise HTTPException(
            status_code=429,
            detail="Too many attempts. Please wait and try again.",
        )
    attempts.append(now)
