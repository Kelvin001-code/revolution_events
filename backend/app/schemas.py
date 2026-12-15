from typing import Any

from pydantic import BaseModel, ConfigDict, Field


class StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid", populate_by_name=True)


class LoginInput(StrictModel):
    email: str = Field(min_length=3, max_length=254)
    password: str = Field(min_length=1, max_length=128)


class PasswordChangeInput(StrictModel):
    currentPassword: str = Field(min_length=1, max_length=128)
    newPassword: str = Field(min_length=8, max_length=128)
    confirmPassword: str = Field(min_length=8, max_length=128)


class ContentInput(StrictModel):
    type: str
    title: str = Field(min_length=1, max_length=120)
    slug: str | None = Field(default=None, max_length=160)
    status: str = "draft"
    data: dict[str, Any] = Field(default_factory=dict)


class AppearanceInput(StrictModel):
    defaultTheme: str
    allowThemeToggle: bool = True
    pages: dict[str, str]
    visibility: dict[str, bool] = Field(default_factory=dict)


class OccasionInput(StrictModel):
    type: str
    title: str | None = Field(default=None, max_length=100)
    greeting: str = Field(default="", max_length=180)
    startDate: str
    endDate: str
    animation: str
    animationEnabled: bool
    heroSlideshow: bool
    imageIds: list[str] = Field(default_factory=list, max_length=12)
    enabled: bool
    priority: int = Field(default=1, ge=0, le=2)
    showCountdown: bool = False


class EnquiryInput(StrictModel):
    name: str = Field(min_length=1, max_length=120)
    company: str = Field(default="", max_length=160)
    email: str = Field(min_length=3, max_length=254)
    phone: str = Field(default="", max_length=60)
    eventType: str = Field(default="", max_length=120)
    eventDate: str = Field(default="", max_length=30)
    location: str = Field(default="", max_length=160)
    attendance: str = Field(default="", max_length=30)
    services: list[str] = Field(default_factory=list, max_length=20)
    budget: str = Field(default="", max_length=80)
    description: str = Field(min_length=1, max_length=5000)


class EnquiryStatusInput(StrictModel):
    status: str


class MediaUpdateInput(StrictModel):
    altText: str | None = Field(default=None, max_length=300)
    caption: str | None = Field(default=None, max_length=300)
    category: str | None = Field(default=None, max_length=60)
    showOnHomepage: bool | None = None

