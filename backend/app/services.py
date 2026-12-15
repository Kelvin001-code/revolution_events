import json
import re
import unicodedata
from datetime import datetime, timezone
from zoneinfo import ZoneInfo

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.app.config import settings
from backend.app.models import Content, Media, SeasonalOccasion

GALLERY_CATEGORIES = ["Stage & AV", "Projection", "Pyrotechnics", "Venues & Effects"]
CLIENT_LOGO_CATEGORY = "Client logo"
MEDIA_CATEGORIES = [*GALLERY_CATEGORIES, CLIENT_LOGO_CATEGORY, "general"]
CONTENT_TYPES = ["services", "posts", "testimonials", "clients"]
SEASONAL_TYPES = {"christmas", "new-year", "eid", "valentines", "custom"}
SEASONAL_ANIMATIONS = {"none", "snow", "sparkles", "fireworks", "lanterns", "hearts"}
OCCASION_TITLES = {
    "christmas": "Christmas",
    "new-year": "New Year",
    "eid": "Eid",
    "valentines": "Valentine's Day",
    "custom": "Other occasion",
}
APPEARANCE_PAGES = [
    "home", "about", "services", "ledAv", "work", "clients",
    "testimonials", "insights", "contact", "privacy",
]
APPEARANCE_VISIBILITY = ["home", "about", "services", "work", "ledAv", "insights", "contact"]
DEFAULT_APPEARANCE = {
    "defaultTheme": "night",
    "allowThemeToggle": True,
    "pages": {key: "inherit" for key in APPEARANCE_PAGES},
    "visibility": {key: True for key in APPEARANCE_VISIBILITY},
}


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def clean_text(value: object, field: str, maximum: int, required: bool = False) -> str:
    if not isinstance(value, str):
        raise HTTPException(status_code=400, detail=f"{field} must be text.")
    result = value.strip().replace("\r\n", "\n").replace("\r", "\n")
    if required and not result:
        raise HTTPException(status_code=400, detail=f"{field} is required.")
    if len(result) > maximum:
        raise HTTPException(status_code=400, detail=f"{field} must be {maximum} characters or fewer.")
    if any(ord(char) < 32 and char not in "\n\t" for char in result) or "\x7f" in result:
        raise HTTPException(status_code=400, detail=f"{field} contains unsupported characters.")
    return result


def slugify(value: str) -> str:
    normalized = unicodedata.normalize("NFKD", value)
    ascii_value = normalized.encode("ascii", "ignore").decode("ascii").lower().strip()
    return re.sub(r"-+", "-", re.sub(r"[^a-z0-9]+", "-", ascii_value)).strip("-")


def content_row(row: Content) -> dict:
    data = json.loads(row.data_json)
    return {
        **data,
        "id": row.id,
        "type": row.type,
        "slug": row.slug,
        "title": row.title,
        "status": row.status,
        "createdAt": row.created_at,
        "updatedAt": row.updated_at,
        "data": data,
    }


def media_url(media_id: str) -> str:
    if settings.api_public_url:
        return f"{settings.api_public_url.rstrip('/')}/api/v1/media/{media_id}"
    prefix = settings.base_path.rstrip("/")
    return f"{prefix}/api/v1/media/{media_id}"


def media_record(row: Media) -> dict:
    return {
        "id": row.id,
        "url": media_url(row.id),
        "originalName": row.original_name,
        "byteSize": row.byte_size,
        "altText": row.alt_text,
        "caption": row.caption,
        "category": row.category,
        "showOnHomepage": bool(row.show_homepage),
        "createdAt": row.created_at,
        "width": row.width,
        "height": row.height,
    }


def media_public(db: Session, media_id: str) -> bool:
    for row in db.scalars(select(Content).where(Content.status == "published")):
        if media_id in row.data_json:
            return True
    media = db.get(Media, media_id)
    if not media:
        return False
    if media.show_homepage or media.category in [*GALLERY_CATEGORIES, CLIENT_LOGO_CATEGORY]:
        return True
    occasion = active_occasion(db)
    return bool(occasion and occasion.hero_slideshow and media_id in json.loads(occasion.image_ids_json))


def active_occasion(db: Session) -> SeasonalOccasion | None:
    today = datetime.now(ZoneInfo("Africa/Dar_es_Salaam")).date().isoformat()
    return db.scalar(
        select(SeasonalOccasion)
        .where(
            SeasonalOccasion.enabled.is_(True),
            SeasonalOccasion.start_date <= today,
            SeasonalOccasion.end_date >= today,
        )
        .order_by(SeasonalOccasion.priority.desc(), SeasonalOccasion.updated_at.desc(), SeasonalOccasion.id.asc())
        .limit(1)
    )


def occasion_record(db: Session, row: SeasonalOccasion) -> dict:
    image_ids = json.loads(row.image_ids_json)
    images = {
        image.id: media_record(image)
        for image in db.scalars(select(Media).where(Media.id.in_(image_ids)))
    } if image_ids else {}
    return {
        "id": row.id,
        "type": row.occasion_type,
        "title": row.title,
        "greeting": row.greeting,
        "startDate": row.start_date,
        "endDate": row.end_date,
        "animation": row.animation,
        "animationEnabled": bool(row.animation_enabled),
        "heroSlideshow": bool(row.hero_slideshow),
        "imageIds": image_ids,
        "images": [images[image_id] for image_id in image_ids if image_id in images],
        "enabled": bool(row.enabled),
        "priority": row.priority,
        "showCountdown": bool(row.show_countdown),
        "createdAt": row.created_at,
        "updatedAt": row.updated_at,
    }


def validate_occasion(db: Session, data: dict) -> dict:
    occasion_type = data.get("type")
    if occasion_type not in SEASONAL_TYPES:
        raise HTTPException(status_code=400, detail="Choose a supported occasion.")
    title = clean_text(
        data.get("title") or OCCASION_TITLES[occasion_type],
        "Occasion name",
        100,
        required=True,
    )
    try:
        start = datetime.strptime(data["startDate"], "%Y-%m-%d").date()
        end = datetime.strptime(data["endDate"], "%Y-%m-%d").date()
    except (KeyError, TypeError, ValueError) as error:
        raise HTTPException(status_code=400, detail="Choose valid start and end dates.") from error
    if end < start:
        raise HTTPException(status_code=400, detail="Choose an end date on or after the start date.")
    animation = data.get("animation")
    if animation not in SEASONAL_ANIMATIONS:
        raise HTTPException(status_code=400, detail="Choose a supported occasion animation.")
    if data.get("showCountdown") and occasion_type != "new-year":
        raise HTTPException(status_code=400, detail="The countdown is only available for New Year.")
    image_ids = data.get("imageIds", [])
    if (
        not isinstance(image_ids, list)
        or len(image_ids) > 12
        or len(set(image_ids)) != len(image_ids)
        or any(not isinstance(item, str) or len(item) > 64 for item in image_ids)
    ):
        raise HTTPException(status_code=400, detail="Choose up to 12 unique occasion images.")
    found = set(db.scalars(select(Media.id).where(Media.id.in_(image_ids)))) if image_ids else set()
    if len(found) != len(image_ids):
        raise HTTPException(status_code=400, detail="One or more selected occasion images could not be found.")
    hero_slideshow = data.get("heroSlideshow")
    if not isinstance(hero_slideshow, bool) or (hero_slideshow and not image_ids):
        raise HTTPException(status_code=400, detail="Upload an image before adding the occasion to the homepage slideshow.")
    for key in ("enabled", "animationEnabled", "showCountdown"):
        if not isinstance(data.get(key, False), bool):
            raise HTTPException(status_code=400, detail=f"Choose a valid {key} value.")
    priority = data.get("priority", 1)
    if not isinstance(priority, int) or not 0 <= priority <= 2:
        raise HTTPException(status_code=400, detail="Choose a valid occasion priority.")
    return {
        "occasion_type": occasion_type,
        "title": title,
        "greeting": clean_text(data.get("greeting", ""), "Greeting", 180),
        "start_date": start.isoformat(),
        "end_date": end.isoformat(),
        "animation": animation,
        "animation_enabled": data.get("animationEnabled", True),
        "hero_slideshow": hero_slideshow,
        "image_ids_json": json.dumps(image_ids),
        "enabled": data.get("enabled", False),
        "priority": priority,
        "show_countdown": data.get("showCountdown", False),
    }


def public_seasonal(db: Session, occasion: SeasonalOccasion | None) -> dict | None:
    if not occasion:
        return None
    return {
        "id": occasion.id,
        "type": occasion.occasion_type,
        "title": occasion.title,
        "greeting": occasion.greeting,
        "animation": occasion.animation if occasion.animation_enabled else "none",
        "showCountdown": bool(occasion.show_countdown),
        "endDate": occasion.end_date,
    }

