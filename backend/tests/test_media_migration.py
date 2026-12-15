import importlib

import pytest
from alembic.migration import MigrationContext
from alembic.operations import Operations
from sqlalchemy import create_engine, text

from backend.app.config import settings


migration = importlib.import_module("backend.migrations.versions.0002_store_media_in_database")


def _create_legacy_media_table(engine, filename: str) -> None:
    with engine.begin() as connection:
        connection.execute(text(
            "CREATE TABLE media (id VARCHAR(36) PRIMARY KEY, filename VARCHAR(200), byte_size INTEGER)"
        ))
        connection.execute(
            text("INSERT INTO media (id, filename, byte_size) VALUES ('media-id', :filename, 12)"),
            {"filename": filename},
        )


def _upgrade(connection) -> None:
    with Operations.context(MigrationContext.configure(connection)):
        migration.upgrade()


def test_migration_copies_existing_media_into_database(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "data_dir", tmp_path)
    media_dir = settings.media_dir
    media_dir.mkdir()
    (media_dir / "legacy.webp").write_bytes(b"legacy-image")
    engine = create_engine(f"sqlite:///{tmp_path / 'legacy.sqlite'}")
    _create_legacy_media_table(engine, "legacy.webp")

    with engine.begin() as connection:
        _upgrade(connection)
        stored = connection.execute(
            text("SELECT image_data FROM media WHERE id = 'media-id'")
        ).scalar_one()

    assert stored == b"legacy-image"
    engine.dispose()


def test_migration_fails_if_existing_media_file_is_missing(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "data_dir", tmp_path)
    engine = create_engine(f"sqlite:///{tmp_path / 'missing.sqlite'}")
    _create_legacy_media_table(engine, "missing.webp")

    with pytest.raises(RuntimeError, match="missing or unreadable"):
        with engine.begin() as connection:
            _upgrade(connection)

    engine.dispose()
