"""Small shared helpers: JSON errors, the signed-in user, and admin checks."""
from fastapi import Request
from fastapi.responses import JSONResponse

from .db import db


def fail(status: int, message: str, **extra):
    return JSONResponse({"success": False, "error": message, **extra}, status_code=status)


def public_user(row):
    return {
        "id": row["id"], "name": row["name"], "college_id": row["college_id"],
        "college_name": row["college_name"],
        "email": row["email"], "branch": row["branch"], "role": row["role"],
    }


def current_user(request: Request):
    """The signed-in user's row, or None."""
    user_id = request.session.get("user_id")
    if not user_id:
        return None
    with db() as conn:
        return conn.execute(
            "SELECT id, name, college_id, college_name, email, branch, role FROM users WHERE id = %s", (user_id,)
        ).fetchone()


def require_user(request: Request):
    """Returns (user, None) or (None, error_response)."""
    user = current_user(request)
    if not user:
        return None, fail(401, "Please sign in first.")
    return user, None


def require_admin(request: Request):
    user = current_user(request)
    if not user:
        return None, fail(401, "Please sign in first.")
    if user["role"] != "admin":
        return None, fail(403, "Only administrators can do this.")
    return user, None
