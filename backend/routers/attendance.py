"""Subject-wise attendance. Every subject and mark belongs to one signed-in student."""
from fastapi import APIRouter, Request
from pydantic import BaseModel

from ..common import fail, require_user
from ..db import db

router = APIRouter()

COUNTS_SQL = """
    SELECT s.id, s.name, s.base_att, s.base_total,
           COUNT(e.id) FILTER (WHERE e.status = 'present') AS present_n,
           COUNT(e.id) AS entries_n
    FROM attendance_subjects s
    LEFT JOIN attendance_entries e ON e.subject_id = s.id
"""


def summary(row):
    attended = row["base_att"] + row["present_n"]
    total = row["base_total"] + row["entries_n"]
    return {
        "id": row["id"], "name": row["name"], "attended": attended, "missed": total - attended,
        "total": total, "percent": round(attended / total * 100, 1) if total else 0,
        "opening": {"attended": row["base_att"], "total": row["base_total"]},
    }


def owned_subject(conn, subject_id: int, user_id: int):
    return conn.execute(COUNTS_SQL + " WHERE s.id = %s AND s.user_id = %s GROUP BY s.id",
                        (subject_id, user_id)).fetchone()


class SubjectIn(BaseModel):
    name: str
    attended: int = 0
    total: int = 0


class EntryIn(BaseModel):
    status: str


@router.get("/subjects")
def list_subjects(request: Request):
    user, err = require_user(request)
    if err:
        return err
    with db() as conn:
        rows = conn.execute(COUNTS_SQL + " WHERE s.user_id = %s GROUP BY s.id ORDER BY lower(s.name)",
                            (user["id"],)).fetchall()
    return {"success": True, "subjects": [summary(r) for r in rows]}


@router.post("/subjects", status_code=201)
def add_subject(payload: SubjectIn, request: Request):
    user, err = require_user(request)
    if err:
        return err
    name = payload.name.strip()
    if not name:
        return fail(400, "Enter a subject name.")
    if payload.attended < 0 or payload.total < 0 or payload.attended > payload.total:
        return fail(400, "Attended cannot be negative or more than total.")
    with db() as conn:
        if conn.execute("SELECT id FROM attendance_subjects WHERE user_id = %s AND lower(name) = lower(%s)",
                        (user["id"], name)).fetchone():
            return fail(409, "This subject is already added.")
        row = conn.execute(
            "INSERT INTO attendance_subjects (user_id, name, base_att, base_total) VALUES (%s, %s, %s, %s) RETURNING id",
            (user["id"], name, payload.attended, payload.total),
        ).fetchone()
    return {"success": True, "subject_id": row["id"]}


@router.get("/subjects/{subject_id}")
def get_subject(subject_id: int, request: Request):
    user, err = require_user(request)
    if err:
        return err
    with db() as conn:
        row = owned_subject(conn, subject_id, user["id"])
        if not row:
            return fail(404, "Subject not found.")
        entries = conn.execute(
            "SELECT id, status, created_at FROM attendance_entries WHERE subject_id = %s "
            "ORDER BY created_at DESC, id DESC", (subject_id,)).fetchall()
    return {"success": True, "subject": summary(row), "entries": entries}


@router.delete("/subjects/{subject_id}")
def delete_subject(subject_id: int, request: Request):
    user, err = require_user(request)
    if err:
        return err
    with db() as conn:
        conn.execute("DELETE FROM attendance_subjects WHERE id = %s AND user_id = %s", (subject_id, user["id"]))
    return {"success": True}


@router.post("/subjects/{subject_id}/entries", status_code=201)
def add_entry(subject_id: int, payload: EntryIn, request: Request):
    user, err = require_user(request)
    if err:
        return err
    status = payload.status.strip().lower()
    if status not in ("present", "absent"):
        return fail(400, "Status must be present or absent.")
    with db() as conn:
        if not owned_subject(conn, subject_id, user["id"]):
            return fail(404, "Subject not found.")
        conn.execute("INSERT INTO attendance_entries (subject_id, status) VALUES (%s, %s)", (subject_id, status))
        row = owned_subject(conn, subject_id, user["id"])
    return {"success": True, "subject": summary(row)}


@router.delete("/entries/{entry_id}")
def delete_entry(entry_id: int, request: Request):
    user, err = require_user(request)
    if err:
        return err
    with db() as conn:
        conn.execute(
            "DELETE FROM attendance_entries e USING attendance_subjects s "
            "WHERE e.id = %s AND e.subject_id = s.id AND s.user_id = %s",
            (entry_id, user["id"]),
        )
    return {"success": True}
