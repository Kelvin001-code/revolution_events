import logging

from fastapi import APIRouter, FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.exception_handlers import http_exception_handler
from starlette.exceptions import HTTPException as StarletteHTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from starlette.middleware.trustedhost import TrustedHostMiddleware

from backend.app.config import settings
from backend.app.routes import admin, auth, public
from backend.app.session_middleware import DatabaseSessionMiddleware

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s %(name)s %(message)s",
)
logger = logging.getLogger(__name__)

app = FastAPI(
    title="Revolution Events CMS API",
    version="1.0.0",
    docs_url=None if settings.production else "/api/docs",
    redoc_url=None if settings.production else "/api/redoc",
    openapi_url=None if settings.production else "/api/openapi.json",
)
if settings.allowed_origins:
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.allowed_origins,
        allow_credentials=True,
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
        allow_headers=["Content-Type", "X-CSRF-Token"],
    )
app.add_middleware(TrustedHostMiddleware, allowed_hosts=settings.trusted_hosts)
app.add_middleware(DatabaseSessionMiddleware)


@app.middleware("http")
async def security_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    response.headers.setdefault("X-Frame-Options", "DENY")
    response.headers.setdefault("Cache-Control", "no-store")
    return response


@app.exception_handler(RequestValidationError)
async def validation_error_handler(_request: Request, error: RequestValidationError):
    first = error.errors()[0] if error.errors() else {}
    field = ".".join(str(item) for item in first.get("loc", []) if item != "body")
    message = first.get("msg", "Request validation failed.")
    detail = f"{field}: {message}" if field else message
    return JSONResponse(status_code=422, content={"error": detail})


@app.exception_handler(StarletteHTTPException)
async def api_http_error_handler(request: Request, error: StarletteHTTPException):
    if request.url.path.startswith("/api/"):
        detail = error.detail if isinstance(error.detail, str) else "The request could not be completed."
        return JSONResponse(status_code=error.status_code, content={"error": detail}, headers=error.headers)
    return await http_exception_handler(request, error)


@app.exception_handler(Exception)
async def unexpected_error_handler(request: Request, error: Exception):
    logger.exception("Unhandled API error for %s %s", request.method, request.url.path, exc_info=error)
    return JSONResponse(status_code=500, content={"error": "The request could not be completed."})


api_router = APIRouter()
api_router.include_router(auth.router)
api_router.include_router(public.router)
api_router.include_router(admin.router)


@api_router.api_route(
    "/{unknown_path:path}",
    methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    include_in_schema=False,
)
def unknown_api_route(unknown_path: str):
    del unknown_path
    return JSONResponse(status_code=404, content={"error": "API endpoint not found."})


app.include_router(api_router, prefix="/api/v1")
app.include_router(api_router, prefix="/api", include_in_schema=False)
