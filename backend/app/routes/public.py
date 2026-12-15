import json
import logging
import re
import smtplib
import ssl
from email.message import EmailMessage
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from backend.app.config import settings
from backend.app.database import get_db
from backend.app.dependencies import enforce_rate_limit, verify_csrf
from backend.app.models import Content, Enquiry, Media, SiteSetting
from backend.app.schemas import EnquiryInput
from backend.app.security import new_csrf_token
from backend.app.services import (
    CLIENT_LOGO_CATEGORY,
    DEFAULT_APPEARANCE,
    GALLERY_CATEGORIES,
    active_occasion,
    content_row,
    media_record,
    occasion_record,
    public_seasonal,
    utc_now,
)

logger = logging.getLogger(__name__)
router = APIRouter()
EMAIL_PATTERN = re.compile(r"^[^\s@]+@[^\s@]+\.[^\s@]+$")
APPEARANCE_KEY = "website_appearance"


def get_appearance(db: Session) -> dict:
    setting = db.get(SiteSetting, APPEARANCE_KEY)
    if not setting:
        return DEFAULT_APPEARANCE
    stored = json.loads(setting.value_json)
    return {
        "defaultTheme": stored.get("defaultTheme", DEFAULT_APPEARANCE["defaultTheme"]),
        "allowThemeToggle": stored.get("allowThemeToggle", DEFAULT_APPEARANCE["allowThemeToggle"]),
        "pages": {
            key: stored.get("pages", {}).get(key, value)
            for key, value in DEFAULT_APPEARANCE["pages"].items()
        },
        "visibility": {
            **DEFAULT_APPEARANCE["visibility"],
            **stored.get("visibility", {}),
        },
    }


def ordered_content(db: Session, content_type: str, published_only: bool = True) -> list[dict]:
    query = select(Content).where(Content.type == content_type)
    if published_only:
        query = query.where(Content.status == "published").order_by(Content.created_at, Content.id)
    else:
        query = query.order_by(Content.updated_at.desc(), func.lower(Content.title))
    return [content_row(row) for row in db.scalars(query)]


def homepage_images(db: Session, occasion) -> list[dict]:
    regular = [
        media_record(row)
        for row in db.scalars(
            select(Media).where(Media.show_homepage.is_(True)).order_by(Media.created_at, Media.id)
        )
    ]
    if not occasion or not occasion.hero_slideshow:
        return regular
    already_included = {image["id"] for image in regular}
    return regular + [
        image
        for image in occasion_record(db, occasion)["images"]
        if image["id"] not in already_included
    ]


@router.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@router.get("/ready")
def ready(db: Session = Depends(get_db)) -> dict[str, str]:
    try:
        db.execute(select(1))
    except Exception as error:
        logger.exception("Readiness database check failed")
        raise HTTPException(status_code=503, detail="Database is not ready.") from error
    return {"status": "ready", "database": "connected"}


@router.get("/public/content")
def public_content(db: Session = Depends(get_db)) -> dict:
    occasion = active_occasion(db)
    clients = ordered_content(db, "clients")
    clients.extend(
        {
            "id": row.id,
            "name": row.caption or row.original_name.rsplit(".", 1)[0],
            "image": media_record(row)["url"],
            "alt": row.alt_text or row.caption or "",
        }
        for row in db.scalars(
            select(Media).where(Media.category == CLIENT_LOGO_CATEGORY)
            .order_by(Media.created_at.desc(), Media.id.desc())
        )
    )
    gallery = [
        media_record(row)
        for row in db.scalars(
            select(Media).where(Media.category.in_(GALLERY_CATEGORIES))
            .order_by(Media.created_at.desc(), Media.id.desc())
        )
    ]
    return {
        "services": ordered_content(db, "services"),
        "posts": ordered_content(db, "posts"),
        "testimonials": ordered_content(db, "testimonials"),
        "clients": clients,
        "galleryImages": gallery,
        "heroImages": homepage_images(db, occasion),
        "seasonalExperience": public_seasonal(db, occasion),
        "ledAvImages": [
            media_record(row)
            for row in db.scalars(
                select(Media).where(Media.category == GALLERY_CATEGORIES[0])
                .order_by(Media.created_at, Media.id)
            )
        ],
    }


@router.get("/public/seasonal")
def public_seasonal_route(db: Session = Depends(get_db)) -> dict:
    occasion = active_occasion(db)
    return {
        "seasonalExperience": public_seasonal(db, occasion),
        "heroImages": homepage_images(db, occasion),
    }


@router.get("/public/appearance")
def public_appearance(db: Session = Depends(get_db)) -> dict:
    return {"appearance": get_appearance(db)}


@router.get("/public/bootstrap")
def public_bootstrap(request: Request) -> dict[str, str]:
    token = request.state.session.get("csrf_token")
    if not token:
        token = new_csrf_token()
        request.state.session["csrf_token"] = token
    return {"csrfToken": str(token)}


@router.post("/public/enquiries", status_code=201)
def create_enquiry(
    payload: EnquiryInput,
    request: Request,
    db: Session = Depends(get_db),
    _: None = Depends(verify_csrf),
) -> dict[str, str]:
    enforce_rate_limit(request, "public-enquiry", limit=5, window_seconds=60 * 60)
    email = payload.email.strip().lower()
    if not EMAIL_PATTERN.match(email):
        raise HTTPException(status_code=400, detail="Enter a valid email address.")
    if any(len(item) > 120 for item in payload.services):
        raise HTTPException(status_code=400, detail="Service names must be 120 characters or fewer.")
    enquiry = Enquiry(
        id=str(uuid4()),
        name=payload.name.strip(),
        company=payload.company.strip(),
        email=email,
        phone=payload.phone.strip(),
        event_type=payload.eventType.strip(),
        event_date=payload.eventDate.strip(),
        location=payload.location.strip(),
        attendance=payload.attendance.strip(),
        services_json=json.dumps(payload.services),
        budget=payload.budget.strip(),
        description=payload.description.strip(),
        created_at=utc_now(),
        notification_status="not-configured",
    )
    db.add(enquiry)
    db.commit()

    notification_status = "not-configured"
    if settings.smtp_host:
        try:
            _send_enquiry_email(enquiry, payload.services)
            notification_status = "sent"
        except (OSError, smtplib.SMTPException):
            notification_status = "failed"
            logger.exception("Enquiry email notification failed for record %s", enquiry.id)
        enquiry.notification_status = notification_status
        db.commit()
    return {
        "message": "Your enquiry has been received and stored for the team to review.",
        "notificationStatus": notification_status,
    }


def _send_enquiry_email(enquiry: Enquiry, services: list[str]) -> None:
    if not settings.smtp_from:
        raise RuntimeError("SMTP_FROM must be configured when SMTP_HOST is set.")
    message = EmailMessage()
    message["From"] = settings.smtp_from
    message["To"] = settings.enquiry_to
    message["Reply-To"] = enquiry.email
    message["Subject"] = f"Website project enquiry from {enquiry.name}"
    message.set_content(
        "\n".join([
            f"Name: {enquiry.name}",
            f"Company: {enquiry.company or 'Not provided'}",
            f"Email: {enquiry.email}",
            f"Phone: {enquiry.phone or 'Not provided'}",
            f"Event type: {enquiry.event_type or 'Not provided'}",
            f"Event date: {enquiry.event_date or 'Not provided'}",
            f"Location: {enquiry.location or 'Not provided'}",
            f"Attendance: {enquiry.attendance or 'Not provided'}",
            f"Services: {', '.join(services) or 'Not provided'}",
            f"Budget: {enquiry.budget or 'Not provided'}",
            "",
            enquiry.description,
        ])
    )
    if settings.smtp_secure:
        with smtplib.SMTP_SSL(
            settings.smtp_host,
            settings.smtp_port,
            context=ssl.create_default_context(),
            timeout=15,
        ) as server:
            if settings.smtp_user:
                server.login(settings.smtp_user, settings.smtp_password)
            server.send_message(message)
    else:
        with smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=15) as server:
            server.starttls(context=ssl.create_default_context())
            if settings.smtp_user:
                server.login(settings.smtp_user, settings.smtp_password)
            server.send_message(message)

