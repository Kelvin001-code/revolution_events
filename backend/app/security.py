import hashlib
import hmac
import re
import secrets

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError, VerifyMismatchError

password_hasher = PasswordHasher()


def password_policy_issues(password: str) -> list[str]:
    requirements = (
        ("At least 8 characters", len(password) >= 8),
        ("one uppercase letter (A–Z)", re.search(r"[A-Z]", password) is not None),
        ("one lowercase letter (a–z)", re.search(r"[a-z]", password) is not None),
        ("one number (0–9)", re.search(r"[0-9]", password) is not None),
        ("one symbol (for example, ! or #)", re.search(r"[^A-Za-z0-9\s]", password) is not None),
    )
    return [label for label, satisfied in requirements if not satisfied]


def hash_password(password: str) -> str:
    return password_hasher.hash(password)


def verify_password(password: str, encoded_hash: str) -> tuple[bool, bool]:
    if not isinstance(password, str) or len(password) > 128:
        return False, False
    if encoded_hash.startswith("$argon2"):
        try:
            valid = password_hasher.verify(encoded_hash, password)
        except (InvalidHashError, VerificationError, VerifyMismatchError):
            return False, False
        return valid, password_hasher.check_needs_rehash(encoded_hash)

    parts = encoded_hash.split("$")
    if len(parts) != 6 or parts[0] != "scrypt":
        return False, False
    try:
        n, r, p = (int(value) for value in parts[1:4])
        salt = bytes.fromhex(parts[4])
        expected = bytes.fromhex(parts[5])
        if (n, r, p) != (32768, 8, 1) or len(salt) != 16 or len(expected) != 64:
            return False, False
        actual = hashlib.scrypt(
            password.encode("utf-8"),
            salt=salt,
            n=n,
            r=r,
            p=p,
            dklen=len(expected),
            maxmem=64 * 1024 * 1024,
        )
        return hmac.compare_digest(actual, expected), True
    except (ValueError, TypeError):
        return False, False


def new_session_id() -> str:
    return secrets.token_urlsafe(48)


def new_csrf_token() -> str:
    return secrets.token_urlsafe(32)
