import io
import random

import pytest
from fastapi.testclient import TestClient
from PIL import Image
from sqlalchemy.orm import Session

from backend.app import database
from backend.app.config import Settings, settings
from backend.app.main import app
from backend.app.models import Admin, Base, Media
from backend.app.security import hash_password
from backend.app.dependencies import _attempts
from backend.app.config import settings
from backend.app.services import media_url


@pytest.fixture
def client(tmp_path, monkeypatch):
    database.configure_database(f"sqlite:///{tmp_path / 'test.sqlite'}")
    monkeypatch.setattr(settings, "data_dir", tmp_path)
    Base.metadata.create_all(database.engine)
    with Session(database.engine) as db:
        db.add(Admin(
            id="admin-test-id",
            email="admin@revolutionevents.co.tz",
            password_hash=hash_password("current-password-long"),
            created_at="2025-01-01T00:00:00Z",
            name="Admin",
            role="admin",
            is_active=True,
            updated_at="2025-01-01T00:00:00Z",
        ))
        db.commit()
    _attempts.clear()
    with TestClient(app) as test_client:
        yield test_client
    Base.metadata.drop_all(database.engine)


def csrf(client: TestClient) -> str:
    response = client.get("/api/v1/auth/csrf")
    assert response.status_code == 200
    return response.json()["csrfToken"]


def login(client: TestClient) -> str:
    token = csrf(client)
    response = client.post(
        "/api/v1/auth/login",
        headers={"X-CSRF-Token": token},
        json={"email": "admin@revolutionevents.co.tz", "password": "current-password-long"},
    )
    assert response.status_code == 200
    return response.json()["csrfToken"]


def png_upload() -> bytes:
    image = Image.new("RGB", (4, 3), color="red")
    result = io.BytesIO()
    image.save(result, format="PNG")
    return result.getvalue()


def large_png_upload() -> bytes:
    image = Image.new("RGB", (3000, 2500), color="#224466")
    result = io.BytesIO()
    image.save(result, format="PNG")
    return result.getvalue()


def large_avif_upload() -> bytes:
    image = Image.frombytes("RGB", (1600, 1200), random.Random(7).randbytes(1600 * 1200 * 3))
    result = io.BytesIO()
    image.save(result, format="AVIF", quality=100)
    return result.getvalue()


def test_media_urls_use_independent_api_origin(monkeypatch):
    monkeypatch.setattr(settings, "api_public_url", "https://api.revolutionevents.co.tz/")
    assert media_url("media-id") == "https://api.revolutionevents.co.tz/api/v1/media/media-id"


def test_admin_can_configure_visitor_theme_choice_and_system_default(client):
    token = login(client)
    initial = client.get("/api/v1/admin/appearance").json()["appearance"]
    assert initial["defaultTheme"] == "night"
    assert initial["allowThemeToggle"] is True

    updated = {**initial, "defaultTheme": "system", "allowThemeToggle": False}
    response = client.put(
        "/api/v1/admin/appearance",
        headers={"X-CSRF-Token": token},
        json=updated,
    )
    assert response.status_code == 200
    assert response.json()["appearance"]["defaultTheme"] == "system"
    assert response.json()["appearance"]["allowThemeToggle"] is False
    assert client.get("/api/v1/public/appearance").json()["appearance"]["allowThemeToggle"] is False

    invalid = client.put(
        "/api/v1/admin/appearance",
        headers={"X-CSRF-Token": token},
        json={**updated, "defaultTheme": "automatic"},
    )
    assert invalid.status_code == 400


@pytest.mark.parametrize(
    ("database_url", "expected"),
    [
        ("postgres://user:pass@host/db", "postgresql+psycopg://user:pass@host/db"),
        ("postgresql://user:pass@host/db", "postgresql+psycopg://user:pass@host/db"),
        ("sqlite:///local.sqlite", "sqlite:///local.sqlite"),
    ],
)
def test_database_url_uses_installed_postgres_driver(database_url, expected):
    assert Settings(database_url=database_url).database_url == expected


def test_health_readiness_and_api_not_found_are_json(client):
    assert client.get("/api/v1/health").json() == {"status": "ok"}
    assert client.get("/api/v1/ready").json() == {"status": "ready", "database": "connected"}
    missing = client.get("/api/v1/not-a-route")
    assert missing.status_code == 404
    assert missing.json() == {"error": "API endpoint not found."}


def test_csrf_login_protected_content_and_password_rotation(client):
    missing_csrf = client.post(
        "/api/v1/auth/login",
        json={"email": "admin@revolutionevents.co.tz", "password": "current-password-long"},
    )
    assert missing_csrf.status_code == 403
    token = csrf(client)
    invalid = client.post(
        "/api/v1/auth/login",
        headers={"X-CSRF-Token": token},
        json={"email": "admin@revolutionevents.co.tz", "password": "incorrect-password"},
    )
    assert invalid.status_code == 401
    assert client.get("/api/v1/admin/overview").status_code == 401

    token = login(client)
    created = client.post(
        "/api/v1/admin/content",
        headers={"X-CSRF-Token": token},
        json={
            "type": "services",
            "title": "Live production",
            "status": "published",
            "data": {"description": "Event production"},
        },
    )
    assert created.status_code == 201
    record_id = created.json()["record"]["id"]
    public = client.get("/api/v1/public/content").json()
    assert any(item["id"] == record_id for item in public["services"])

    other_session = TestClient(app)
    other_token = login(other_session)
    mismatch = client.post(
        "/api/v1/auth/password",
        headers={"X-CSRF-Token": token},
        json={
            "currentPassword": "current-password-long",
            "newPassword": "Newpass8!",
            "confirmPassword": "Different8!",
        },
    )
    assert mismatch.status_code == 400

    too_short = client.post(
        "/api/v1/auth/password",
        headers={"X-CSRF-Token": token},
        json={
            "currentPassword": "current-password-long",
            "newPassword": "short12",
            "confirmPassword": "short12",
        },
    )
    assert too_short.status_code == 422

    for weak_value, missing_requirement in (
        ("password1!", "uppercase"),
        ("PASSWORD1!", "lowercase"),
        ("Password!!", "number"),
        ("Password1", "symbol"),
    ):
        weak_password = client.post(
            "/api/v1/auth/password",
            headers={"X-CSRF-Token": token},
            json={
                "currentPassword": "current-password-long",
                "newPassword": weak_value,
                "confirmPassword": weak_value,
            },
        )
        assert weak_password.status_code == 400
        assert missing_requirement in weak_password.json()["error"]

    changed = client.post(
        "/api/v1/auth/password",
        headers={"X-CSRF-Token": token},
        json={
            "currentPassword": "current-password-long",
            "newPassword": "Pass1!aa",
            "confirmPassword": "Pass1!aa",
        },
    )
    assert changed.status_code == 200
    assert other_session.get("/api/v1/auth/me").json() == {"user": None}

    new_token = csrf(other_session)
    new_login = other_session.post(
        "/api/v1/auth/login",
        headers={"X-CSRF-Token": new_token},
        json={
            "email": "admin@revolutionevents.co.tz",
            "password": "Pass1!aa",
        },
    )
    assert new_login.status_code == 200
    logout = client.post(
        "/api/v1/auth/logout",
        headers={"X-CSRF-Token": changed.json()["csrfToken"]},
    )
    assert logout.status_code == 204
    other_session.close()


def test_media_upload_and_public_gallery_integration(client):
    token = login(client)
    upload = client.post(
        "/api/v1/admin/media",
        headers={"X-CSRF-Token": token},
        data={
            "altText": "Stage at an event",
            "caption": "Stage production",
            "category": "Stage & AV",
            "showOnHomepage": "true",
        },
        files={"file": ("stage.png", png_upload(), "image/png")},
    )
    assert upload.status_code == 201, upload.text
    media = upload.json()["media"]
    public = client.get("/api/v1/public/content").json()
    assert any(item["id"] == media["id"] for item in public["galleryImages"])
    assert any(item["id"] == media["id"] for item in public["heroImages"])
    assert any(item["id"] == media["id"] for item in public["ledAvImages"])


def test_large_media_upload_is_resized_optimized_and_stored_in_database(client, tmp_path):
    token = login(client)
    original = large_png_upload()
    upload = client.post(
        "/api/v1/admin/media",
        headers={"X-CSRF-Token": token},
        data={"category": "Stage & AV"},
        files={"file": ("large.png", original, "image/png")},
    )
    assert upload.status_code == 201, upload.text
    media = upload.json()["media"]

    stored = client.get(media["url"])
    assert stored.status_code == 200
    assert stored.headers["content-type"] == "image/webp"
    assert len(stored.content) < len(original)
    with Image.open(io.BytesIO(stored.content)) as optimized:
        assert optimized.size == (2400, 2000)
    assert media["byteSize"] == len(stored.content)
    with Session(database.engine) as db:
        record = db.get(Media, media["id"])
        assert record.image_data == stored.content
    assert not (tmp_path / "media").exists()


def test_avif_upload_is_optimized_to_webp(client):
    token = login(client)
    original = large_avif_upload()
    upload = client.post(
        "/api/v1/admin/media",
        headers={"X-CSRF-Token": token},
        data={"category": "Stage & AV"},
        files={"file": ("large.avif", original, "image/avif")},
    )
    assert upload.status_code == 201, upload.text
    media = upload.json()["media"]

    stored = client.get(media["url"])
    assert stored.status_code == 200
    assert stored.headers["content-type"] == "image/webp"
    assert len(stored.content) < len(original)
    assert media["byteSize"] == len(stored.content)


def test_replacing_media_updates_database_image(client):
    token = login(client)
    upload = client.post(
        "/api/v1/admin/media",
        headers={"X-CSRF-Token": token},
        data={"category": "Stage & AV"},
        files={"file": ("first.png", png_upload(), "image/png")},
    )
    media_id = upload.json()["media"]["id"]
    replacement = client.post(
        f"/api/v1/admin/media/{media_id}/replace",
        headers={"X-CSRF-Token": token},
        files={"file": ("replacement.png", large_png_upload(), "image/png")},
    )
    assert replacement.status_code == 200
    stored = client.get(replacement.json()["media"]["url"])
    assert stored.status_code == 200
    with Session(database.engine) as db:
        record = db.get(Media, media_id)
        assert record.image_data == stored.content
        assert record.byte_size == len(stored.content)


def test_invalid_media_and_enquiry_requirements(client):
    token = login(client)
    invalid_media = client.post(
        "/api/v1/admin/media",
        headers={"X-CSRF-Token": token},
        data={"category": "Stage & AV"},
        files={"file": ("not-image.png", b"not an image", "image/png")},
    )
    assert invalid_media.status_code == 415
    malformed_avif = client.post(
        "/api/v1/admin/media",
        headers={"X-CSRF-Token": token},
        data={"category": "Stage & AV"},
        files={"file": ("not-image.avif", b"\x00\x00\x00\x18ftypavif" + b"\x00" * 12, "image/avif")},
    )
    assert malformed_avif.status_code == 415

    token = csrf(client)
    no_csrf = client.post(
        "/api/v1/public/enquiries",
        json={"name": "Alex", "email": "alex@example.com", "description": "Event request"},
    )
    assert no_csrf.status_code == 403
    accepted = client.post(
        "/api/v1/public/enquiries",
        headers={"X-CSRF-Token": token},
        json={"name": "Alex", "email": "alex@example.com", "description": "Event request"},
    )
    assert accepted.status_code == 201
    assert accepted.json()["notificationStatus"] == "not-configured"
