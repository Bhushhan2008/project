import os
import re
import secrets
import sqlite3
import unicodedata
from datetime import datetime, timedelta, timezone
import jwt
from fastapi import Depends, HTTPException, Request
from database import get_connection

JWT_SECRET = os.getenv("JWT_SECRET") or "dev-sqlite-jwt-secret-change-in-production"
JWT_ALGORITHM = "HS256"


def _parse_expires_delta() -> timedelta:
    raw = str(os.getenv("JWT_EXPIRES_IN", "24h")).strip().lower()
    if raw.endswith("h") and raw[:-1].isdigit():
        return timedelta(hours=int(raw[:-1]))
    if raw.endswith("d") and raw[:-1].isdigit():
        return timedelta(days=int(raw[:-1]))
    if raw.endswith("m") and raw[:-1].isdigit():
        return timedelta(minutes=int(raw[:-1]))
    return timedelta(hours=24)


def create_access_token(user: dict) -> str:
    now = datetime.now(timezone.utc)
    payload = {
        "id": user["id"],
        "name": user["name"],
        "email": user["email"],
        "role": user["role"],
        "must_change_password": bool(user.get("must_change_password")),
        "iat": now,
        "exp": now + _parse_expires_delta(),
    }
    return jwt.encode(payload, JWT_SECRET, algorithm=JWT_ALGORITHM)


def generate_temporary_password() -> str:
    token = secrets.token_urlsafe(9)
    digits = secrets.randbelow(9000) + 1000
    return f"{token}@{digits}"


def email_local_part(name: str) -> str:
    normalized = unicodedata.normalize("NFKD", str(name))
    ascii_only = "".join(ch for ch in normalized if not unicodedata.combining(ch))
    cleaned = re.sub(r"[^a-z0-9]+", ".", ascii_only.lower()).strip(".")
    return cleaned or "user"


def next_college_email(conn: sqlite3.Connection, name: str) -> str:
    base = email_local_part(name)
    email = f"{base}@college"
    suffix = 2
    while conn.execute("SELECT 1 FROM users WHERE lower(email) = lower(?)", (email,)).fetchone():
        email = f"{base}{suffix}@college"
        suffix += 1
    return email


def get_db():
    conn = get_connection()
    try:
        yield conn
    finally:
        conn.close()


class ApiError(HTTPException):
    def __init__(self, status_code: int, message: str, code: str | None = None):
        super().__init__(status_code=status_code, detail={"error": message, "code": code})


def get_current_user(request: Request, conn: sqlite3.Connection = Depends(get_db)) -> dict:
    auth_header = request.headers.get("authorization", "")
    token = auth_header[7:].strip() if auth_header.startswith("Bearer ") else ""
    if not token:
        raise ApiError(401, "Authentication required. Please sign in.")

    try:
        claims = jwt.decode(token, JWT_SECRET, algorithms=[JWT_ALGORITHM])
    except jwt.ExpiredSignatureError:
        raise ApiError(401, "Your session has expired. Please sign in again.", "TOKEN_EXPIRED")
    except jwt.InvalidTokenError:
        raise ApiError(401, "Your session is invalid. Please sign in again.", "TOKEN_INVALID")

    row = conn.execute(
        "SELECT id, name, email, role, must_change_password, is_active FROM users WHERE id = ? AND is_active = 1",
        (claims.get("id"),),
    ).fetchone()
    if not row:
        raise ApiError(401, "This account is unavailable. Please sign in again.")

    user = {
        "id": row["id"],
        "name": row["name"],
        "email": row["email"],
        "role": row["role"],
        "must_change_password": bool(row["must_change_password"]),
    }

    path = request.url.path
    allowed_setup = path.endswith("/auth/change-password") or path.endswith("/api/auth/me")
    if user["must_change_password"] and not allowed_setup:
        raise ApiError(403, "Change your temporary password to continue.", "PASSWORD_CHANGE_REQUIRED")

    return user


def require_roles(*allowed: str):
    def dependency(user: dict = Depends(get_current_user)) -> dict:
        if user["role"] not in allowed:
            raise ApiError(403, "You are not authorized for this action.")
        return user

    return dependency
