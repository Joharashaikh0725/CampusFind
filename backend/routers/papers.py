"""Question papers: browse, search, upload, view, delete, ratings, stats and the download credit limit."""
import os
import uuid
from datetime import datetime, timedelta
from pathlib import Path
from typing import Optional
from zoneinfo import ZoneInfo

from fastapi import APIRouter, File, Form, Request, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel

from .. import config
from ..common import current_user, fail, require_admin, require_user
from ..data import ACADEMIC_HIERARCHY
from ..db import db

router = APIRouter()
TZ = ZoneInfo(config.APP_TIMEZONE)
MEDIA_TYPES = {"pdf": "application/pdf", "docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
               "doc": "application/msword", "jpg": "image/jpeg", "jpeg": "image/jpeg", "png": "image/png"}


def resolve_path(stored: str) -> Path:
    return config.UPLOADS_ROOT / stored


def now_local():
    return datetime.now(TZ)


# ---------- Hierarchy and stats ----------
@router.get("/hierarchy")
def hierarchy():
    return {"success": True, "hierarchy": ACADEMIC_HIERARCHY}


@router.get("/stats")
def stats():
    with db() as conn:
        papers = conn.execute("SELECT COUNT(*) AS n FROM papers").fetchone()["n"]
        downloads = conn.execute("SELECT COUNT(*) AS n FROM download_log").fetchone()["n"]
        users = conn.execute("SELECT COUNT(*) AS n FROM users").fetchone()["n"]
        admins = conn.execute("SELECT COUNT(*) AS n FROM users WHERE role = 'admin'").fetchone()["n"]
    return {"success": True, "stats": {"papers": papers, "downloads": downloads, "users": users,
                                        "admins": admins, "branches": len(ACADEMIC_HIERARCHY)}}


# ---------- Browse and search ----------
@router.get("/papers")
def list_papers(branch: Optional[str] = None, semester: Optional[str] = None, subject: Optional[str] = None,
                exam_type: Optional[str] = None, exam_year: Optional[str] = None, search: Optional[str] = None):
    query = "SELECT * FROM papers WHERE TRUE"
    params = []
    if branch:
        query += " AND branch = %s"; params.append(branch)
    if semester:
        query += " AND semester = %s"; params.append(semester)
    if subject:
        query += " AND LOWER(subject) = LOWER(%s)"; params.append(subject)
    if exam_type:
        query += " AND exam_type = %s"; params.append(exam_type)
    if exam_year:
        query += " AND exam_year = %s"; params.append(exam_year)
    if search:
        like = f"%{search.strip()}%"
        query += " AND (title ILIKE %s OR subject ILIKE %s OR branch ILIKE %s OR exam_type ILIKE %s OR exam_year ILIKE %s)"
        params += [like] * 5
    query += " ORDER BY exam_year DESC, created_at DESC"
    with db() as conn:
        rows = conn.execute(query, params).fetchall()
    return {"success": True, "papers": rows}


# ---------- Upload and delete (administrators) ----------
@router.post("/papers", status_code=201)
async def upload_paper(request: Request,
                       branch: str = Form(...), year_of_study: int = Form(...), semester: str = Form(...),
                       subject: str = Form(...), exam_type: str = Form(...), exam_year: str = Form(...),
                       title: str = Form(""), file: UploadFile = File(...)):
    admin, err = require_admin(request)
    if err:
        return err
    ext = (file.filename or "").rsplit(".", 1)[-1].lower() if "." in (file.filename or "") else ""
    if ext not in config.ALLOWED_EXTENSIONS:
        return fail(400, "Unsupported file type. Use PDF, DOC, DOCX, JPG or PNG.")
    data = await file.read()
    if not data:
        return fail(400, "The file is empty.")
    if len(data) > config.MAX_UPLOAD_BYTES:
        return fail(400, "File is larger than 20 MB.")

    config.PAPERS_DIR.mkdir(parents=True, exist_ok=True)
    stored = f"papers/{uuid.uuid4().hex}.{ext}"
    resolve_path(stored).write_bytes(data)
    display_title = title.strip() or f"{subject} - {exam_type} {exam_year}"
    with db() as conn:
        row = conn.execute(
            "INSERT INTO papers (title, branch, year_of_study, semester, subject, exam_type, exam_year, "
            "file_name, file_path, file_size, uploaded_by, uploader_name) "
            "VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s) RETURNING id",
            (display_title, branch, year_of_study, semester, subject, exam_type, exam_year,
             file.filename, stored, len(data), admin["id"], admin["name"]),
        ).fetchone()
    return {"success": True, "message": "Question paper uploaded and cataloged successfully!", "paper_id": row["id"]}


@router.delete("/papers/{paper_id}")
def delete_paper(paper_id: int, request: Request):
    _, err = require_admin(request)
    if err:
        return err
    with db() as conn:
        row = conn.execute("SELECT file_path FROM papers WHERE id = %s", (paper_id,)).fetchone()
        if not row:
            return fail(404, "Paper not found")
        conn.execute("DELETE FROM papers WHERE id = %s", (paper_id,))
    path = resolve_path(row["file_path"])
    if path.exists():
        os.remove(path)
    return {"success": True, "message": "Paper deleted."}


# ---------- View ----------
@router.get("/papers/{paper_id}/view")
def view_paper(paper_id: int):
    with db() as conn:
        paper = conn.execute("SELECT file_path, file_name FROM papers WHERE id = %s", (paper_id,)).fetchone()
    if not paper or not resolve_path(paper["file_path"]).exists():
        return fail(404, "File not found")
    ext = paper["file_path"].rsplit(".", 1)[-1].lower()
    return FileResponse(resolve_path(paper["file_path"]), media_type=MEDIA_TYPES.get(ext, "application/octet-stream"),
                        headers={"Content-Disposition": f'inline; filename="{paper["file_name"]}"'})


# ---------- Download credits ----------
def download_identity(request: Request, user) -> str:
    if user:
        return f"user:{user['id']}"
    ip = request.client.host if request.client else "unknown"
    if ip in config.LOCAL_ADDRESSES:  # request came through the Cloudflare tunnel
        ip = request.headers.get("cf-connecting-ip", ip)
    return f"ip:{ip}"


def credit_usage(conn, identity: str):
    """(credits used in the rolling window today, next credit return time or None)."""
    now = now_local()
    cutoff = now - timedelta(hours=config.DOWNLOAD_RESTORE_HOURS)
    row = conn.execute(
        "SELECT COUNT(*) AS c, MIN(created_at) AS oldest FROM download_log "
        "WHERE identity = %s AND day = %s AND created_at > %s",
        (identity, now.date(), cutoff),
    ).fetchone()
    used = row["c"]
    restore_at = None
    if used >= config.DOWNLOAD_LIMIT and row["oldest"]:
        slot_back = row["oldest"].astimezone(TZ) + timedelta(hours=config.DOWNLOAD_RESTORE_HOURS)
        midnight = datetime.combine(now.date() + timedelta(days=1), datetime.min.time(), tzinfo=TZ)
        restore_at = min(slot_back, midnight)
    return used, restore_at


@router.get("/papers/{paper_id}/download")
def download_paper(paper_id: int, request: Request):
    user = current_user(request)
    is_admin = bool(user and user["role"] == "admin")
    identity = download_identity(request, user)

    with db() as conn:
        paper = conn.execute("SELECT * FROM papers WHERE id = %s", (paper_id,)).fetchone()
        if not paper:
            return fail(404, "File not found")
        path = resolve_path(paper["file_path"])
        if not path.exists():
            return fail(404, "Physical file missing on server")

        if not is_admin:
            # One download at a time per visitor, so two clicks cannot both take the last credit.
            conn.execute("SELECT pg_advisory_xact_lock(hashtext(%s))", (identity,))
            used, restore_at = credit_usage(conn, identity)
            if used >= config.DOWNLOAD_LIMIT:
                when = restore_at.strftime("%d %b %Y, %I:%M %p") if restore_at else "the next day"
                return fail(429, f"Download limit reached ({config.DOWNLOAD_LIMIT} downloads). "
                                 f"Your next download credit returns at {when}.",
                            limit=config.DOWNLOAD_LIMIT, remaining=0,
                            restore_at=restore_at.isoformat() if restore_at else None)
            now = now_local()
            conn.execute("INSERT INTO download_log (identity, paper_id, day, created_at) VALUES (%s, %s, %s, %s)",
                         (identity, paper_id, now.date(), now))
        conn.execute("UPDATE papers SET download_count = download_count + 1 WHERE id = %s", (paper_id,))

    name = f"{paper['subject']}_{paper['exam_type']}_{paper['exam_year']}.pdf".replace(" ", "_")
    ext = paper["file_path"].rsplit(".", 1)[-1].lower()
    return FileResponse(path, media_type=MEDIA_TYPES.get(ext, "application/octet-stream"), filename=name)


@router.get("/downloads/quota")
def download_quota(request: Request):
    user = current_user(request)
    if user and user["role"] == "admin":
        return {"success": True, "unlimited": True, "limit": None, "remaining": None, "restore_at": None}
    with db() as conn:
        used, restore_at = credit_usage(conn, download_identity(request, user))
    return {"success": True, "unlimited": False, "limit": config.DOWNLOAD_LIMIT,
            "remaining": max(0, config.DOWNLOAD_LIMIT - used),
            "restore_at": restore_at.isoformat() if restore_at else None}


# ---------- Ratings (signed-in students) ----------
class RatingIn(BaseModel):
    rating: int
    comment: str = ""


@router.post("/papers/{paper_id}/rate")
def rate_paper(paper_id: int, payload: RatingIn, request: Request):
    user, err = require_user(request)
    if err:
        return err
    if not 1 <= payload.rating <= 5:
        return fail(400, "Rating must be an integer between 1 and 5")
    with db() as conn:
        if not conn.execute("SELECT id FROM papers WHERE id = %s", (paper_id,)).fetchone():
            return fail(404, "Paper not found")
        conn.execute(
            "INSERT INTO ratings (paper_id, user_id, user_name, rating, comment) VALUES (%s, %s, %s, %s, %s) "
            "ON CONFLICT (paper_id, user_id) DO UPDATE SET rating = EXCLUDED.rating, "
            "comment = EXCLUDED.comment, created_at = now()",
            (paper_id, user["id"], user["name"], payload.rating, payload.comment.strip()),
        )
    return {"success": True, "message": "Rating saved successfully!"}


@router.get("/papers/{paper_id}/ratings")
def paper_ratings(paper_id: int):
    with db() as conn:
        rows = conn.execute(
            "SELECT user_name, rating, comment, created_at FROM ratings WHERE paper_id = %s ORDER BY created_at DESC",
            (paper_id,),
        ).fetchall()
    avg = round(sum(r["rating"] for r in rows) / len(rows), 1) if rows else 0
    return {"success": True, "ratings": rows, "average": avg, "count": len(rows)}
