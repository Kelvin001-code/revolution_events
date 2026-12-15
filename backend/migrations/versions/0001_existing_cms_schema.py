"""Adopt existing CMS schema and add account/media metadata."""

from alembic import op
import sqlalchemy as sa

from backend.app.database import Base
from backend.app.models import AuditLog  # noqa: F401

revision = "0001_existing_cms_schema"
down_revision = None
branch_labels = None
depends_on = None


def _columns(table: str) -> set[str]:
    inspector = sa.inspect(op.get_bind())
    return {column["name"] for column in inspector.get_columns(table)}


def upgrade() -> None:
    bind = op.get_bind()
    existing_tables = set(sa.inspect(bind).get_table_names())
    if not existing_tables:
        Base.metadata.create_all(bind)
        return

    if "admins" in existing_tables:
        admin_columns = _columns("admins")
        if "name" not in admin_columns:
            op.add_column("admins", sa.Column("name", sa.String(120), nullable=False, server_default=""))
        if "role" not in admin_columns:
            op.add_column("admins", sa.Column("role", sa.String(40), nullable=False, server_default="admin"))
        if "is_active" not in admin_columns:
            op.add_column("admins", sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.true()))
        if "updated_at" not in admin_columns:
            op.add_column(
                "admins",
                sa.Column("updated_at", sa.String(40), nullable=False, server_default=""),
            )
            op.execute("UPDATE admins SET updated_at = created_at WHERE updated_at = ''")

    if "media" in existing_tables:
        media_columns = _columns("media")
        if "width" not in media_columns:
            op.add_column("media", sa.Column("width", sa.Integer(), nullable=True))
        if "height" not in media_columns:
            op.add_column("media", sa.Column("height", sa.Integer(), nullable=True))

    if "admins" in existing_tables:
        old_admin = bind.execute(
            sa.text("SELECT id FROM admins WHERE email = :email"),
            {"email": "webadmin@revolutionevents.co.tz"},
        ).first()
        current_admin = bind.execute(
            sa.text("SELECT id FROM admins WHERE email = :email"),
            {"email": "admin@revolutionevents.co.tz"},
        ).first()
        if old_admin and current_admin:
            raise RuntimeError(
                "Both legacy and current admin accounts exist; resolve the duplicate accounts before migrating."
            )
        if old_admin:
            bind.execute(
                sa.text("UPDATE admins SET email = :new_email WHERE id = :admin_id"),
                {"new_email": "admin@revolutionevents.co.tz", "admin_id": old_admin[0]},
            )

    Base.metadata.create_all(bind)
    inspector = sa.inspect(bind)
    indexes = {
        table: {index["name"] for index in inspector.get_indexes(table)}
        for table in set(inspector.get_table_names())
    }
    for table in Base.metadata.sorted_tables:
        for index in table.indexes:
            if index.name not in indexes.get(table.name, set()):
                index.create(bind, checkfirst=True)


def downgrade() -> None:
    raise RuntimeError("The initial adoption migration is intentionally non-destructive.")
