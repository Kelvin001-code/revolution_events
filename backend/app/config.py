from pathlib import Path
from secrets import token_urlsafe

from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


ROOT_DIR = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=ROOT_DIR / ".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    environment: str = "development"
    database_url: str = "sqlite:///data/revolution-events.sqlite"
    data_dir: Path = ROOT_DIR / "data"
    session_secret: str = ""
    allowed_origins: list[str] = []
    trusted_hosts: list[str] = [
        "localhost",
        "127.0.0.1",
        "testserver",
        "revolutionevents.co.tz",
        "www.revolutionevents.co.tz",
        "api.revolutionevents.co.tz",
    ]
    smtp_host: str = ""
    smtp_port: int = 587
    smtp_secure: bool = False
    smtp_user: str = ""
    smtp_password: str = ""
    smtp_from: str = ""
    enquiry_to: str = "revolutioneventstzltd@gmail.com"
    base_path: str = "/"
    api_public_url: str = ""
    max_upload_bytes: int = 8 * 1024 * 1024

    @field_validator("database_url")
    @classmethod
    def use_psycopg_driver(cls, value: str) -> str:
        if value.startswith("postgres://"):
            return f"postgresql+psycopg://{value.removeprefix('postgres://')}"
        if value.startswith("postgresql://"):
            return f"postgresql+psycopg://{value.removeprefix('postgresql://')}"
        return value

    @property
    def media_dir(self) -> Path:
        return self.data_dir / "media"

    @property
    def production(self) -> bool:
        return self.environment.lower() == "production"


settings = Settings()
if not settings.session_secret and not settings.production:
    settings.session_secret = token_urlsafe(48)
if settings.production and len(settings.session_secret) < 32:
    raise RuntimeError("SESSION_SECRET must contain at least 32 characters in production.")

