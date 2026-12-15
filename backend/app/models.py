from sqlalchemy import Boolean, ForeignKey, Index, Integer, LargeBinary, String, Text, UniqueConstraint, text
from sqlalchemy.orm import Mapped, mapped_column

from backend.app.database import Base


class Admin(Base):
    __tablename__ = "admins"

    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    email: Mapped[str] = mapped_column(String(254), unique=True, index=True)
    password_hash: Mapped[str] = mapped_column(Text)
    created_at: Mapped[str] = mapped_column(String(40))
    name: Mapped[str] = mapped_column(String(120), default="", server_default="")
    role: Mapped[str] = mapped_column(String(40), default="admin", server_default="admin")
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, server_default=text("true"))
    updated_at: Mapped[str] = mapped_column(String(40), default="", server_default="")


class SessionRecord(Base):
    __tablename__ = "sessions"

    sid: Mapped[str] = mapped_column(String(128), primary_key=True)
    expires_at: Mapped[int] = mapped_column(Integer, index=True)
    data: Mapped[str] = mapped_column(Text)


class Content(Base):
    __tablename__ = "content"
    __table_args__ = (
        UniqueConstraint("type", "slug", name="uq_content_type_slug"),
        Index("content_type_status", "type", "status", "updated_at"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    type: Mapped[str] = mapped_column(String(40), index=True)
    slug: Mapped[str] = mapped_column(String(180))
    title: Mapped[str] = mapped_column(String(120))
    status: Mapped[str] = mapped_column(String(20), index=True)
    data_json: Mapped[str] = mapped_column(Text)
    created_at: Mapped[str] = mapped_column(String(40))
    updated_at: Mapped[str] = mapped_column(String(40))


class Media(Base):
    __tablename__ = "media"

    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    filename: Mapped[str] = mapped_column(String(200), unique=True)
    original_name: Mapped[str] = mapped_column(String(160))
    mime_type: Mapped[str] = mapped_column(String(100))
    byte_size: Mapped[int] = mapped_column(Integer)
    alt_text: Mapped[str] = mapped_column(Text, default="", server_default="")
    caption: Mapped[str] = mapped_column(String(300), default="", server_default="")
    category: Mapped[str] = mapped_column(String(60), default="Stage & AV", server_default="Stage & AV")
    show_homepage: Mapped[bool] = mapped_column(Boolean, default=False, server_default=text("false"))
    created_at: Mapped[str] = mapped_column(String(40))
    width: Mapped[int | None] = mapped_column(Integer, nullable=True)
    height: Mapped[int | None] = mapped_column(Integer, nullable=True)
    image_data: Mapped[bytes | None] = mapped_column(LargeBinary, nullable=True, deferred=True)


class SiteSetting(Base):
    __tablename__ = "site_settings"

    key: Mapped[str] = mapped_column(String(120), primary_key=True)
    value_json: Mapped[str] = mapped_column(Text)
    updated_at: Mapped[str] = mapped_column(String(40))


class SeasonalOccasion(Base):
    __tablename__ = "seasonal_occasions"

    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    occasion_type: Mapped[str] = mapped_column(String(30))
    title: Mapped[str] = mapped_column(String(100))
    greeting: Mapped[str] = mapped_column(String(180), default="", server_default="")
    start_date: Mapped[str] = mapped_column(String(10), index=True)
    end_date: Mapped[str] = mapped_column(String(10), index=True)
    animation: Mapped[str] = mapped_column(String(30))
    animation_enabled: Mapped[bool] = mapped_column(Boolean, default=True, server_default=text("true"))
    hero_slideshow: Mapped[bool] = mapped_column(Boolean, default=False, server_default=text("false"))
    image_ids_json: Mapped[str] = mapped_column(Text, default="[]", server_default="[]")
    enabled: Mapped[bool] = mapped_column(Boolean, default=False, server_default=text("false"), index=True)
    priority: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    show_countdown: Mapped[bool] = mapped_column(Boolean, default=False, server_default=text("false"))
    created_at: Mapped[str] = mapped_column(String(40))
    updated_at: Mapped[str] = mapped_column(String(40))


class Enquiry(Base):
    __tablename__ = "enquiries"
    __table_args__ = (Index("enquiry_status_date", "status", "created_at"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    name: Mapped[str] = mapped_column(String(120))
    company: Mapped[str] = mapped_column(String(160), default="", server_default="")
    email: Mapped[str] = mapped_column(String(254))
    phone: Mapped[str] = mapped_column(String(60), default="", server_default="")
    event_type: Mapped[str] = mapped_column(String(120), default="", server_default="")
    event_date: Mapped[str] = mapped_column(String(30), default="", server_default="")
    location: Mapped[str] = mapped_column(String(160), default="", server_default="")
    attendance: Mapped[str] = mapped_column(String(30), default="", server_default="")
    services_json: Mapped[str] = mapped_column(Text, default="[]", server_default="[]")
    budget: Mapped[str] = mapped_column(String(80), default="", server_default="")
    description: Mapped[str] = mapped_column(Text)
    status: Mapped[str] = mapped_column(String(20), default="new", server_default="new")
    notification_status: Mapped[str] = mapped_column(String(30), default="not-configured", server_default="not-configured")
    created_at: Mapped[str] = mapped_column(String(40), index=True)


class AuditLog(Base):
    __tablename__ = "admin_audit_log"

    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    admin_id: Mapped[str | None] = mapped_column(ForeignKey("admins.id", ondelete="SET NULL"), nullable=True)
    action: Mapped[str] = mapped_column(String(80), index=True)
    target_type: Mapped[str] = mapped_column(String(80), default="", server_default="")
    target_id: Mapped[str] = mapped_column(String(80), default="", server_default="")
    created_at: Mapped[str] = mapped_column(String(40), index=True)

