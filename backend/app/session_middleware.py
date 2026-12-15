import json
import time

from starlette.middleware.base import BaseHTTPMiddleware
from starlette.requests import Request
from starlette.responses import Response

from backend.app.config import settings
from backend.app.database import SessionLocal
from backend.app.models import SessionRecord
from backend.app.security import new_session_id

SESSION_COOKIE = "revolution.sid"
SESSION_TTL_SECONDS = 8 * 60 * 60


class DatabaseSessionMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next) -> Response:
        session_id = request.cookies.get(SESSION_COOKIE)
        session_data: dict[str, object] = {}
        db = SessionLocal()
        try:
            if session_id:
                stored = db.get(SessionRecord, session_id)
                now_ms = int(time.time() * 1000)
                if stored and stored.expires_at > now_ms:
                    session_data = json.loads(stored.data)
                    if "adminId" in session_data and "admin_id" not in session_data:
                        session_data["admin_id"] = session_data.pop("adminId")
                    if "csrfToken" in session_data and "csrf_token" not in session_data:
                        session_data["csrf_token"] = session_data.pop("csrfToken")
                elif stored:
                    db.delete(stored)
                    db.commit()
        finally:
            db.close()

        request.state.session = session_data
        request.state.session_id = session_id
        request.state.delete_session_ids = []
        request.state.clear_session = False
        response = await call_next(request)

        db = SessionLocal()
        try:
            for old_id in request.state.delete_session_ids:
                old_record = db.get(SessionRecord, old_id)
                if old_record:
                    db.delete(old_record)

            if request.state.clear_session:
                if request.state.session_id:
                    old_record = db.get(SessionRecord, request.state.session_id)
                    if old_record:
                        db.delete(old_record)
                response.delete_cookie(
                    SESSION_COOKIE,
                    path="/",
                    secure=settings.production,
                    httponly=True,
                    samesite="lax",
                )
            elif session_data:
                new_id = request.state.session_id or new_session_id()
                request.state.session_id = new_id
                db.merge(SessionRecord(
                    sid=new_id,
                    expires_at=int((time.time() + SESSION_TTL_SECONDS) * 1000),
                    data=json.dumps(session_data, separators=(",", ":")),
                ))
                response.set_cookie(
                    SESSION_COOKIE,
                    new_id,
                    max_age=SESSION_TTL_SECONDS,
                    httponly=True,
                    secure=settings.production,
                    samesite="lax",
                    path="/",
                )
            db.commit()
        finally:
            db.close()
        return response
