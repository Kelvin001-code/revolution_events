import getpass
import re
import sys
from uuid import uuid4

from sqlalchemy import select

from backend.app.database import SessionLocal, check_database
from backend.app.models import Admin
from backend.app.security import hash_password, password_policy_issues
from backend.app.services import utc_now


def main() -> int:
    try:
        check_database()
        email = input("Administrator email: ").strip().lower()
        if len(email) > 254 or not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", email):
            raise ValueError("Enter a valid email address.")
        name = input("Administrator name: ").strip()
        if len(name) > 120:
            raise ValueError("Name must be 120 characters or fewer.")
        password = getpass.getpass("Administrator password (8–128 characters, mixed case, number and symbol): ")
        confirmation = getpass.getpass("Confirm password: ")
        if password != confirmation:
            raise ValueError("Passwords do not match.")
        if not 8 <= len(password) <= 128:
            raise ValueError("Password must be between 8 and 128 characters.")
        password_issues = password_policy_issues(password)
        if password_issues:
            raise ValueError(f"Password must satisfy: {'; '.join(password_issues)}.")
        with SessionLocal() as db:
            if db.scalar(select(Admin.id).where(Admin.email == email)):
                raise ValueError("An administrator with that email already exists.")
            db.add(Admin(
                id=str(uuid4()),
                email=email,
                name=name,
                role="admin",
                is_active=True,
                password_hash=hash_password(password),
                created_at=utc_now(),
                updated_at=utc_now(),
            ))
            db.commit()
        print(f"Administrator created: {email}")
        return 0
    except (ValueError, OSError) as error:
        print(str(error), file=sys.stderr)
        return 1
    finally:
        SessionLocal.close_all()


if __name__ == "__main__":
    raise SystemExit(main())
