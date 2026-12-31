"""Register, sign in, sign out, and who-am-I. Sessions are signed cookies."""
from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel

from ..common import current_user, fail, public_user, require_user
from ..db import db
from ..security import hash_password, verify_password

router = APIRouter()


class RegisterIn(BaseModel):
    name: str
    college_id: str
    college_name: str
    email: str
    branch: str
    password: str


class LoginIn(BaseModel):
    identifier: str
    password: str
    role: str = ""


@router.post("/register")
def register(payload: RegisterIn, request: Request):
    name = payload.name.strip()
    college_id = payload.college_id.strip()
    college_name = payload.college_name.strip()
    email = payload.email.strip().lower()
    branch = payload.branch.strip()
    if not (name and college_id and college_name and email and branch and payload.password):
        return fail(400, "Please fill in every field.")
    if "@" not in email:
        return fail(400, "Enter a valid email address.")
    if len(payload.password) < 6:
        return fail(400, "Password must be at least 6 characters.")

    with db() as conn:
        taken = conn.execute(
            "SELECT id FROM users WHERE LOWER(email) = %s OR UPPER(college_id) = UPPER(%s)", (email, college_id)
        ).fetchone()
        if taken:
            return fail(409, "An account with this email or college ID already exists.")
        row = conn.execute(
            "INSERT INTO users (name, college_id, college_name, email, branch, password_hash, role) "
            "VALUES (%s, %s, %s, %s, %s, %s, 'student') "
            "RETURNING id, name, college_id, college_name, email, branch, role",
            (name, college_id, college_name, email, branch, hash_password(payload.password)),
        ).fetchone()

    request.session["user_id"] = row["id"]
    return JSONResponse({"success": True, "message": "Account created successfully!", "user": public_user(row)},
                        status_code=201)


@router.post("/login")
def login(payload: LoginIn, request: Request):
    identifier = payload.identifier.strip()
    if not identifier or not payload.password:
        return fail(400, "Email/College ID and Password are required")

    with db() as conn:
        user = conn.execute(
            "SELECT id, name, college_id, college_name, email, branch, role, password_hash FROM users "
            "WHERE LOWER(email) = LOWER(%s) OR UPPER(college_id) = UPPER(%s)",
            (identifier, identifier),
        ).fetchone()

    if not user:
        return fail(401, "Invalid credentials or account not found")
    if not verify_password(payload.password, user["password_hash"]):
        return fail(401, "Incorrect password")
    expected = payload.role.strip().lower()
    if expected and user["role"] != expected:
        return fail(403, f"Role mismatch: This account is registered as '{user['role']}', not '{expected}'.")

    request.session["user_id"] = user["id"]
    return {"success": True, "user": public_user(user)}


@router.get("/me")
def me(request: Request):
    user = current_user(request)
    if not user:
        return {"authenticated": False, "user": None}
    return {"authenticated": True, "user": public_user(user)}


@router.post("/logout")
def logout(request: Request):
    request.session.clear()
    return {"success": True}


class ProfileIn(BaseModel):
    name: str
    college_name: str
    college_id: str
    email: str
    branch: str
    current_password: str = ""
    new_password: str = ""


@router.put("/profile")
def update_profile(payload: ProfileIn, request: Request):
    user, err = require_user(request)
    if err:
        return err
    name = payload.name.strip()
    college_name = payload.college_name.strip()
    college_id = payload.college_id.strip()
    email = payload.email.strip().lower()
    branch = payload.branch.strip()
    if not (name and college_name and college_id and email and branch):
        return fail(400, "Please fill in every field.")
    if "@" not in email:
        return fail(400, "Enter a valid email address.")

    with db() as conn:
        taken = conn.execute(
            "SELECT id FROM users WHERE id <> %s AND (LOWER(email) = %s OR UPPER(college_id) = UPPER(%s))",
            (user["id"], email, college_id),
        ).fetchone()
        if taken:
            return fail(409, "An account with this email or college ID already exists.")

        password_hash = None
        if payload.new_password:
            if len(payload.new_password) < 6:
                return fail(400, "New password must be at least 6 characters.")
            current = conn.execute("SELECT password_hash FROM users WHERE id = %s", (user["id"],)).fetchone()
            if not verify_password(payload.current_password, current["password_hash"]):
                return fail(400, "Current password is incorrect.")
            password_hash = hash_password(payload.new_password)

        if password_hash:
            row = conn.execute(
                "UPDATE users SET name = %s, college_name = %s, college_id = %s, email = %s, branch = %s, "
                "password_hash = %s WHERE id = %s "
                "RETURNING id, name, college_id, college_name, email, branch, role",
                (name, college_name, college_id, email, branch, password_hash, user["id"]),
            ).fetchone()
        else:
            row = conn.execute(
                "UPDATE users SET name = %s, college_name = %s, college_id = %s, email = %s, branch = %s "
                "WHERE id = %s RETURNING id, name, college_id, college_name, email, branch, role",
                (name, college_name, college_id, email, branch, user["id"]),
            ).fetchone()
    return {"success": True, "message": "Profile updated.", "user": public_user(row)}
