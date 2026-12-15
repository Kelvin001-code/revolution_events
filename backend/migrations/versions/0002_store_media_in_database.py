"""Store uploaded image bytes in the database."""

from pathlib import Path

from alembic import op
import sqlalchemy as sa

from backend.app.config import settings

revision = "0002_store_media_in_database"
down_revision = "0001_existing_cms_schema"
branch_labels = None
depends_on = None


def _columns(table: str) -> set[str]:
    inspector = sa.inspect(op.get_bind())
    return {column["name"] for column in inspector.get_columns(table)}


def upgrade() -> None:
    bind = op.get_bind()
    if "media" not in sa.inspect(bind).get_table_names():
        return
    if "image_data" not in _columns("media"):
        op.add_column("media", sa.Column("image_data", sa.LargeBinary(), nullable=True))

    records = bind.execute(
        sa.text("SELECT id, filename FROM media WHERE image_data IS NULL")
    ).fetchall()
    for media_id, filename in records:
        if not filename or Path(filename).name != filename:
            raise RuntimeError(f"Media {media_id} has an invalid legacy filename; restore or repair it before migrating.")
        file_path = settings.media_dir / filename
        try:
            image_data = file_path.read_bytes()
        except OSError as error:
            raise RuntimeError(
                f"Media file {file_path} is missing or unreadable; restore it before migrating image data."
            ) from error
        if not image_data:
            raise RuntimeError(f"Media file {file_path} is empty; repair it before migrating image data.")
        bind.execute(
            sa.text("UPDATE media SET image_data = :image_data WHERE id = :media_id"),
            {"image_data": image_data, "media_id": media_id},
        )


def downgrade() -> None:
    raise RuntimeError("The image-data migration is intentionally non-destructive.")
