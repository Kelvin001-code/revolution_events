import json
import logging
import re
import unicodedata
from pathlib import Path
from uuid import uuid4

from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, UploadFile
from fastapi.responses import Response
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from backend.app.config import ROOT_DIR, settings
from backend.app.database import get_db
from backend.app.dependencies import require_admin, verify_csrf
from backend.app.models import (
    Admin,
    AuditLog,
    Content,
    Enquiry,
    Media,
    SeasonalOccasion,
    SiteSetting,
)
from backend.app.schemas import (
    AppearanceInput,
    ContentInput,
    EnquiryStatusInput,
    MediaUpdateInput,
    OccasionInput,
)
from backend.app.services import (
    APPEARANCE_PAGES,
    APPEARANCE_VISIBILITY,
    CLIENT_LOGO_CATEGORY,
    CONTENT_TYPES,
    DEFAULT_APPEARANCE,
    GALLERY_CATEGORIES,
    MEDIA_CATEGORIES,
    active_occasion,
    clean_text,
    content_row,
    media_public,
    media_record,
    occasion_record,
    slugify,
    utc_now,
    validate_occasion,
)
from backend.app.storage import read_upload, safe_stored_name

logger = logging.getLogger(__name__)
router = APIRouter()
APPEARANCE_KEY = "website_appearance"
IMAGE_EXTENSIONS = {".avif", ".jpg", ".jpeg", ".png", ".webp"}


def _audit(db: Session, admin: Admin, action: str, target_type: str, target_id: str) -> None:
    db.add(AuditLog(
        id=str(uuid4()),
        admin_id=admin.id,
        action=action,
        target_type=target_type,
        target_id=target_id,
        created_at=utc_now(),
    ))


def _parse_appearance(payload: AppearanceInput) -> dict:
    if payload.defaultTheme not in {"system", "night", "light"}:
        raise HTTPException(status_code=400, detail="Choose a valid default theme.")
    if set(payload.pages) - set(APPEARANCE_PAGES):
        raise HTTPException(status_code=400, detail="Appearance settings contain an unknown page.")
    if set(payload.visibility) - set(APPEARANCE_VISIBILITY):
        raise HTTPException(status_code=400, detail="Appearance settings contain an unknown visibility option.")
    valid_modes = {"inherit", "night", "light"}
    pages = {}
    for key in APPEARANCE_PAGES:
        mode = payload.pages.get(key, "inherit")
        if mode not in valid_modes:
            raise HTTPException(status_code=400, detail=f"Choose a valid theme for {key}.")
        pages[key] = mode
    visibility = {}
    for key in APPEARANCE_VISIBILITY:
        visible = payload.visibility.get(key, True)
        if not isinstance(visible, bool):
            raise HTTPException(status_code=400, detail=f"Choose whether {key} is visible.")
        visibility[key] = visible
    return {
        "defaultTheme": payload.defaultTheme,
        "allowThemeToggle": payload.allowThemeToggle,
        "pages": pages,
        "visibility": visibility,
    }


def _parse_content(payload: ContentInput, previous: Content | None = None) -> tuple[str, str, str, str, str]:
    content_type = payload.type or (previous.type if previous else "")
    if content_type not in CONTENT_TYPES:
        raise HTTPException(status_code=400, detail="Choose a supported content type.")
    title = clean_text(payload.title or (previous.title if previous else ""), "Title", 120, required=True)
    slug_input = payload.slug or (previous.slug if previous else title)
    slug = slugify(clean_text(slug_input, "Slug", 160, required=True))
    if not slug:
        raise HTTPException(status_code=400, detail="Slug must contain at least one letter or number.")
    status = payload.status or (previous.status if previous else "draft")
    if status not in {"draft", "published"}:
        raise HTTPException(status_code=400, detail="Status must be draft or published.")
    data = payload.data if payload.data is not None else (
        json.loads(previous.data_json) if previous else {}
    )
    serialized = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
    if len(serialized.encode("utf-8")) > 30_000:
        raise HTTPException(status_code=400, detail="Content fields exceed the 30 KB limit.")
    if re.search(r'"(?:__proto__|constructor|prototype)"\s*:', serialized):
        raise HTTPException(status_code=400, detail="Content fields contain a reserved property.")
    return content_type, title, slug, status, serialized


def _published_media_reference(db: Session, media_id: str) -> bool:
    return any(
        media_id in row.data_json
        for row in db.scalars(select(Content).where(Content.status == "published"))
    )


def _used_by(db: Session, media_id: str, filename: str | None = None) -> list[dict]:
    references = []
    for row in db.scalars(select(Content)):
        data = json.loads(row.data_json)
        image = data.get("image")
        if isinstance(image, str) and (
            media_id in image if filename is None else image == filename or image.endswith(f"/{filename}")
        ):
            references.append({"id": row.id, "type": row.type, "title": row.title})
    return references


def _built_in_assets(db: Session) -> list[dict]:
    public_dir = ROOT_DIR / "public"
    if not public_dir.exists():
        return []
    assets = []
    for file_path in sorted(public_dir.iterdir(), key=lambda item: item.name.lower()):
        if not file_path.is_file() or file_path.suffix.lower() not in IMAGE_EXTENSIONS:
            continue
        used_by = _used_by(db, "", file_path.name)
        assets.append({
            "id": f"built-in:{file_path.name}",
            "url": f"{settings.base_path.rstrip('/')}/{file_path.name}",
            "originalName": file_path.name,
            "category": CLIENT_LOGO_CATEGORY if any(ref["type"] == "clients" for ref in used_by)
            else "Built-in website image",
            "isBuiltIn": True,
            "usedBy": used_by,
        })
    return assets


@router.get("/admin/overview")
def overview(
    db: Session = Depends(get_db),
    admin: Admin = Depends(require_admin),
) -> dict:
    del admin
    counts = {
        content_type: db.scalar(select(func.count()).select_from(Content).where(Content.type == content_type)) or 0
        for content_type in CONTENT_TYPES
    }
    counts["enquiries"] = db.scalar(select(func.count()).select_from(Enquiry)) or 0
    counts["newEnquiries"] = db.scalar(
        select(func.count()).select_from(Enquiry).where(Enquiry.status == "new")
    ) or 0
    return {"counts": counts}


@router.get("/admin/appearance")
def get_appearance(
    db: Session = Depends(get_db),
    admin: Admin = Depends(require_admin),
) -> dict:
    del admin
    setting = db.get(SiteSetting, APPEARANCE_KEY)
    if not setting:
        return {"appearance": DEFAULT_APPEARANCE}
    stored = json.loads(setting.value_json)
    pages = {key: stored.get("pages", {}).get(key, value) for key, value in DEFAULT_APPEARANCE["pages"].items()}
    visibility = {**DEFAULT_APPEARANCE["visibility"], **stored.get("visibility", {})}
    return {"appearance": {
        "defaultTheme": stored.get("defaultTheme", DEFAULT_APPEARANCE["defaultTheme"]),
        "allowThemeToggle": stored.get("allowThemeToggle", DEFAULT_APPEARANCE["allowThemeToggle"]),
        "pages": pages,
        "visibility": visibility,
    }}


@router.put("/admin/appearance")
def update_appearance(
    payload: AppearanceInput,
    db: Session = Depends(get_db),
    admin: Admin = Depends(require_admin),
    _: None = Depends(verify_csrf),
) -> dict:
    value = _parse_appearance(payload)
    setting = db.get(SiteSetting, APPEARANCE_KEY)
    if setting:
        setting.value_json = json.dumps(value)
        setting.updated_at = utc_now()
    else:
        db.add(SiteSetting(key=APPEARANCE_KEY, value_json=json.dumps(value), updated_at=utc_now()))
    _audit(db, admin, "appearance.update", "site_settings", APPEARANCE_KEY)
    db.commit()
    return {"appearance": value}


@router.get("/admin/occasions")
def list_occasions(
    db: Session = Depends(get_db),
    admin: Admin = Depends(require_admin),
) -> dict:
    del admin
    rows = db.scalars(
        select(SeasonalOccasion).order_by(
            SeasonalOccasion.priority.desc(),
            SeasonalOccasion.updated_at.desc(),
            func.lower(SeasonalOccasion.title),
        )
    )
    return {"occasions": [occasion_record(db, row) for row in rows]}


@router.post("/admin/occasions", status_code=201)
def create_occasion(
    payload: OccasionInput,
    db: Session = Depends(get_db),
    admin: Admin = Depends(require_admin),
    _: None = Depends(verify_csrf),
) -> dict:
    values = validate_occasion(db, payload.model_dump())
    now = utc_now()
    occasion = SeasonalOccasion(id=str(uuid4()), **values, created_at=now, updated_at=now)
    db.add(occasion)
    _audit(db, admin, "occasion.create", "seasonal_occasions", occasion.id)
    db.commit()
    return {"occasion": occasion_record(db, occasion)}


@router.put("/admin/occasions/{occasion_id}")
def update_occasion(
    occasion_id: str,
    payload: OccasionInput,
    db: Session = Depends(get_db),
    admin: Admin = Depends(require_admin),
    _: None = Depends(verify_csrf),
) -> dict:
    occasion = db.get(SeasonalOccasion, occasion_id)
    if not occasion:
        raise HTTPException(status_code=404, detail="Occasion not found.")
    for key, value in validate_occasion(db, payload.model_dump()).items():
        setattr(occasion, key, value)
    occasion.updated_at = utc_now()
    _audit(db, admin, "occasion.update", "seasonal_occasions", occasion.id)
    db.commit()
    return {"occasion": occasion_record(db, occasion)}


@router.delete("/admin/occasions/{occasion_id}", status_code=204)
def delete_occasion(
    occasion_id: str,
    db: Session = Depends(get_db),
    admin: Admin = Depends(require_admin),
    _: None = Depends(verify_csrf),
) -> None:
    occasion = db.get(SeasonalOccasion, occasion_id)
    if not occasion:
        raise HTTPException(status_code=404, detail="Occasion not found.")
    db.delete(occasion)
    _audit(db, admin, "occasion.delete", "seasonal_occasions", occasion_id)
    db.commit()


@router.get("/admin/content")
def list_content(
    type: str,
    db: Session = Depends(get_db),
    admin: Admin = Depends(require_admin),
) -> dict:
    del admin
    if type not in CONTENT_TYPES:
        raise HTTPException(status_code=400, detail="Choose a supported content type.")
    rows = db.scalars(
        select(Content).where(Content.type == type).order_by(Content.updated_at.desc(), func.lower(Content.title))
    )
    return {"records": [content_row(row) for row in rows]}


@router.post("/admin/content", status_code=201)
def create_content(
    payload: ContentInput,
    db: Session = Depends(get_db),
    admin: Admin = Depends(require_admin),
    _: None = Depends(verify_csrf),
) -> dict:
    content_type, title, slug, status, data_json = _parse_content(payload)
    now = utc_now()
    record = Content(
        id=str(uuid4()),
        type=content_type,
        title=title,
        slug=slug,
        status=status,
        data_json=data_json,
        created_at=now,
        updated_at=now,
    )
    db.add(record)
    _audit(db, admin, "content.create", content_type, record.id)
    try:
        db.commit()
    except IntegrityError as error:
        db.rollback()
        raise HTTPException(status_code=409, detail="That slug is already in use for this content type.") from error
    return {"record": content_row(record)}


@router.put("/admin/content/{content_id}")
def update_content(
    content_id: str,
    payload: ContentInput,
    db: Session = Depends(get_db),
    admin: Admin = Depends(require_admin),
    _: None = Depends(verify_csrf),
) -> dict:
    record = db.get(Content, content_id)
    if not record:
        raise HTTPException(status_code=404, detail="Content record not found.")
    content_type, title, slug, status, data_json = _parse_content(payload, record)
    if content_type != record.type:
        raise HTTPException(status_code=400, detail="A content record type cannot be changed.")
    record.title, record.slug, record.status = title, slug, status
    record.data_json, record.updated_at = data_json, utc_now()
    _audit(db, admin, "content.update", content_type, record.id)
    try:
        db.commit()
    except IntegrityError as error:
        db.rollback()
        raise HTTPException(status_code=409, detail="That slug is already in use for this content type.") from error
    return {"record": content_row(record)}


@router.delete("/admin/content/{content_id}", status_code=204)
def delete_content(
    content_id: str,
    db: Session = Depends(get_db),
    admin: Admin = Depends(require_admin),
    _: None = Depends(verify_csrf),
) -> None:
    record = db.get(Content, content_id)
    if not record:
        raise HTTPException(status_code=404, detail="Content record not found.")
    db.delete(record)
    _audit(db, admin, "content.delete", record.type, record.id)
    db.commit()


@router.get("/admin/media")
def list_media(
    db: Session = Depends(get_db),
    admin: Admin = Depends(require_admin),
) -> dict:
    del admin
    records = []
    for row in db.scalars(select(Media).order_by(Media.created_at.desc())):
        item = media_record(row)
        item["usedBy"] = _used_by(db, row.id)
        records.append(item)
    return {"media": records, "assets": _built_in_assets(db)}


@router.post("/admin/media", status_code=201)
async def upload_media(
    file: UploadFile = File(...),
    alt_text: str = Form("", alias="altText"),
    caption: str = Form(""),
    category: str = Form(GALLERY_CATEGORIES[0]),
    show_on_homepage: str = Form("false", alias="showOnHomepage"),
    db: Session = Depends(get_db),
    admin: Admin = Depends(require_admin),
    _: None = Depends(verify_csrf),
) -> dict:
    if category not in MEDIA_CATEGORIES:
        raise HTTPException(status_code=400, detail="Choose a supported media category.")
    if show_on_homepage not in {"true", "false"}:
        raise HTTPException(status_code=400, detail="Homepage slideshow visibility must be true or false.")
    clean_alt = clean_text(alt_text, "Alt text", 300)
    clean_caption = clean_text(caption, "Caption", 300, required=category == CLIENT_LOGO_CATEGORY)
    image_data, mime_type, extension, width, height = await read_upload(file)
    media_id = str(uuid4())
    filename = safe_stored_name(extension)
    original_name = Path(file.filename or "upload").name[:160]
    record = Media(
        id=media_id,
        filename=filename,
        original_name=original_name,
        mime_type=mime_type,
        byte_size=len(image_data),
        alt_text=clean_alt,
        caption=clean_caption,
        category=category,
        show_homepage=(category != CLIENT_LOGO_CATEGORY and show_on_homepage == "true"),
        created_at=utc_now(),
        width=width,
        height=height,
        image_data=image_data,
    )
    db.add(record)
    _audit(db, admin, "media.upload", "media", media_id)
    db.commit()
    return {"media": media_record(record)}


@router.post("/admin/media/{media_id}/replace")
async def replace_media(
    media_id: str,
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    admin: Admin = Depends(require_admin),
    _: None = Depends(verify_csrf),
) -> dict:
    record = db.get(Media, media_id)
    if not record:
        raise HTTPException(status_code=404, detail="Media record not found.")
    image_data, mime_type, extension, width, height = await read_upload(file)
    record.filename = safe_stored_name(extension)
    record.original_name = Path(file.filename or "upload").name[:160]
    record.mime_type = mime_type
    record.byte_size = len(image_data)
    record.width, record.height = width, height
    record.image_data = image_data
    _audit(db, admin, "media.replace", "media", media_id)
    db.commit()
    logger.info("Media %s replaced.", media_id)
    return {"media": media_record(record)}


@router.patch("/admin/media/{media_id}")
def update_media(
    media_id: str,
    payload: MediaUpdateInput,
    db: Session = Depends(get_db),
    admin: Admin = Depends(require_admin),
    _: None = Depends(verify_csrf),
) -> dict:
    record = db.get(Media, media_id)
    if not record:
        raise HTTPException(status_code=404, detail="Media record not found.")
    if payload.category is not None:
        if payload.category not in MEDIA_CATEGORIES:
            raise HTTPException(status_code=400, detail="Choose a supported media category.")
        record.category = payload.category
    if payload.altText is not None:
        record.alt_text = clean_text(payload.altText, "Alt text", 300)
    if payload.caption is not None:
        record.caption = clean_text(
            payload.caption,
            "Caption",
            300,
            required=record.category == CLIENT_LOGO_CATEGORY,
        )
    if record.category == CLIENT_LOGO_CATEGORY and not record.caption:
        raise HTTPException(status_code=400, detail="Client logo name is required.")
    if payload.showOnHomepage is not None:
        record.show_homepage = payload.showOnHomepage
    if record.category == CLIENT_LOGO_CATEGORY:
        record.show_homepage = False
    _audit(db, admin, "media.update", "media", media_id)
    db.commit()
    return {"media": media_record(record)}


@router.delete("/admin/media/{media_id}", status_code=204)
def delete_media(
    media_id: str,
    db: Session = Depends(get_db),
    admin: Admin = Depends(require_admin),
    _: None = Depends(verify_csrf),
) -> None:
    record = db.get(Media, media_id)
    if not record:
        raise HTTPException(status_code=404, detail="Media record not found.")
    for occasion in db.scalars(select(SeasonalOccasion)):
        if media_id in json.loads(occasion.image_ids_json):
            raise HTTPException(
                status_code=409,
                detail="This image is attached to a seasonal occasion. Remove it from that occasion first.",
            )
    if _published_media_reference(db, media_id):
        raise HTTPException(
            status_code=409,
            detail="This image is used by published content. Replace or unpublish that content first.",
        )
    db.delete(record)
    _audit(db, admin, "media.delete", "media", media_id)
    db.commit()


@router.get("/media/{media_id}")
def get_media(
    media_id: str,
    request: Request,
    db: Session = Depends(get_db),
) -> Response:
    record = db.get(Media, media_id)
    if not record:
        raise HTTPException(status_code=404, detail="Image not found.")
    if not media_public(db, media_id) and not request.state.session.get("admin_id"):
        raise HTTPException(status_code=404, detail="Image not found.")
    if record.image_data is None:
        logger.error("Media record %s has no image data.", media_id)
        raise HTTPException(status_code=500, detail="Stored image data is unavailable.")
    return Response(
        content=record.image_data,
        media_type=record.mime_type,
        headers={"Cache-Control": "public, max-age=0, must-revalidate" if media_public(db, media_id) else "private, no-store"},
    )


@router.get("/admin/enquiries")
def list_enquiries(
    status: str | None = None,
    db: Session = Depends(get_db),
    admin: Admin = Depends(require_admin),
) -> dict:
    del admin
    if status and status not in {"new", "reviewed", "archived"}:
        raise HTTPException(status_code=400, detail="Choose a supported enquiry status.")
    query = select(Enquiry)
    if status:
        query = query.where(Enquiry.status == status)
    rows = db.scalars(query.order_by(Enquiry.created_at.desc()).limit(200))
    return {
        "enquiries": [
            {
                "id": row.id,
                "name": row.name,
                "company": row.company,
                "email": row.email,
                "phone": row.phone,
                "eventType": row.event_type,
                "eventDate": row.event_date,
                "location": row.location,
                "attendance": row.attendance,
                "services": json.loads(row.services_json),
                "budget": row.budget,
                "description": row.description,
                "status": row.status,
                "notificationStatus": row.notification_status,
                "createdAt": row.created_at,
            }
            for row in rows
        ]
    }


@router.patch("/admin/enquiries/{enquiry_id}")
def update_enquiry(
    enquiry_id: str,
    payload: EnquiryStatusInput,
    db: Session = Depends(get_db),
    admin: Admin = Depends(require_admin),
    _: None = Depends(verify_csrf),
) -> dict[str, str]:
    if payload.status not in {"new", "reviewed", "archived"}:
        raise HTTPException(status_code=400, detail="Choose a supported enquiry status.")
    enquiry = db.get(Enquiry, enquiry_id)
    if not enquiry:
        raise HTTPException(status_code=404, detail="Enquiry not found.")
    enquiry.status = payload.status
    _audit(db, admin, "enquiry.status", "enquiries", enquiry_id)
    db.commit()
    return {"status": payload.status}


@router.delete("/admin/enquiries/{enquiry_id}", status_code=204)
def delete_enquiry(
    enquiry_id: str,
    db: Session = Depends(get_db),
    admin: Admin = Depends(require_admin),
    _: None = Depends(verify_csrf),
) -> None:
    enquiry = db.get(Enquiry, enquiry_id)
    if not enquiry:
        raise HTTPException(status_code=404, detail="Enquiry not found.")
    _audit(db, admin, "enquiry.delete", "enquiries", enquiry_id)
    db.delete(enquiry)
    db.commit()

