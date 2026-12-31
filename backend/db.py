"""Supabase (PostgreSQL) connection pool, schema setup and seeding."""
import os

from psycopg.rows import dict_row
from psycopg_pool import ConnectionPool

from . import config
from .data import ADMINS, DEMO_STUDENT, SAMPLE_PAPERS
from .security import hash_password

_pool = None


def open_pool():
    global _pool
    if not config.DATABASE_URL:
        raise RuntimeError("DATABASE_URL is not set. Copy .env.example to .env and paste your Supabase connection string.")
    if _pool is None:
        _pool = ConnectionPool(
            conninfo=config.DATABASE_URL,
            min_size=1,
            max_size=5,
            open=True,
            # Works with Supabase's transaction pooler (port 6543) as well as the direct connection.
            kwargs={"row_factory": dict_row, "prepare_threshold": None},
        )
    return _pool


def close_pool():
    global _pool
    if _pool is not None:
        _pool.close()
        _pool = None


def db():
    """Use as: with db() as conn: ...  (commits on success, rolls back on error)."""
    return open_pool().connection()


def init_db():
    """Create tables if missing, then seed admins, the demo student and sample papers."""
    schema = config.SCHEMA_FILE.read_text(encoding="utf-8")
    with db() as conn:
        conn.execute(schema)

        for adm in ADMINS:
            found = conn.execute("SELECT id FROM users WHERE email = %s", (adm["email"],)).fetchone()
            if not found:
                conn.execute(
                    "INSERT INTO users (name, college_id, email, branch, password_hash, role) "
                    "VALUES (%s, %s, %s, %s, %s, %s)",
                    (adm["name"], adm["college_id"], adm["email"], adm["branch"],
                     hash_password(adm["password"]), adm["role"]),
                )
            else:
                conn.execute(
                    "UPDATE users SET name = %s, college_id = %s, password_hash = %s WHERE email = %s",
                    (adm["name"], adm["college_id"], hash_password(adm["password"]), adm["email"]),
                )

        if not conn.execute("SELECT id FROM users WHERE email = %s", (DEMO_STUDENT["email"],)).fetchone():
            conn.execute(
                "INSERT INTO users (name, college_id, email, branch, password_hash, role) "
                "VALUES (%s, %s, %s, %s, %s, %s)",
                (DEMO_STUDENT["name"], DEMO_STUDENT["college_id"], DEMO_STUDENT["email"],
                 DEMO_STUDENT["branch"], hash_password(DEMO_STUDENT["password"]), DEMO_STUDENT["role"]),
            )

        if conn.execute("SELECT COUNT(*) AS n FROM papers").fetchone()["n"] == 0:
            admin = conn.execute("SELECT id, name FROM users WHERE email = 'admin1@college.edu'").fetchone()
            admin_id = admin["id"] if admin else None
            admin_name = admin["name"] if admin else "Prof. Sharma"
            config.PAPERS_DIR.mkdir(parents=True, exist_ok=True)
            for item in SAMPLE_PAPERS:
                stored = f"papers/{item['subject'].replace(' ', '_')}_{item['exam_type'].replace(' ', '_')}_{item['exam_year']}.pdf"
                path = config.UPLOADS_ROOT / stored
                path.write_text(item["content"], encoding="utf-8")
                conn.execute(
                    "INSERT INTO papers (title, branch, year_of_study, semester, subject, exam_type, exam_year, "
                    "file_name, file_path, file_size, uploaded_by, uploader_name) "
                    "VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)",
                    (item["title"], item["branch"], item["year_of_study"], item["semester"], item["subject"],
                     item["exam_type"], item["exam_year"], os.path.basename(stored), stored,
                     path.stat().st_size, admin_id, admin_name),
                )
