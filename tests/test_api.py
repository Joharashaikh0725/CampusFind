"""Tests for the FastAPI backend. Run with: python -m unittest discover -s tests -v
Uses the database in DATABASE_URL (use a test project, not your live data)."""
import io
import os
import sys
import unittest
from datetime import timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from fastapi.testclient import TestClient  # noqa: E402

from backend import config  # noqa: E402
from backend.main import app  # noqa: E402
from backend.db import db  # noqa: E402

TZ = ZoneInfo(config.APP_TIMEZONE)
ADMIN = {"identifier": "admin1@college.edu", "password": "happy1100"}
STUDENT = {"identifier": "student@college.edu", "password": "student123"}


def pdf_bytes(text="Test paper"):
    return f"%PDF-1.4\n% {text}\n".encode("utf-8")


class ApiTestCase(unittest.TestCase):
    """Starts the app (which connects to the database and seeds it) once for all tests."""

    @classmethod
    def setUpClass(cls):
        if not config.DATABASE_URL:
            raise unittest.SkipTest("Set DATABASE_URL (a test project) to run these tests.")
        cls._ctx = TestClient(app)
        cls.client = cls._ctx.__enter__()

    @classmethod
    def tearDownClass(cls):
        cls._ctx.__exit__(None, None, None)

    def new_client(self):
        return TestClient(app)

    def login(self, creds):
        c = self.new_client()
        r = c.post("/api/auth/login", json=creds)
        self.assertEqual(r.status_code, 200, r.text)
        return c


class AuthTests(ApiTestCase):
    def test_register_login_me_logout(self):
        email = "api.auth.test@college.edu"
        with db() as conn:
            conn.execute("DELETE FROM users WHERE email = %s", (email,))
        c = self.new_client()
        r = c.post("/api/auth/register", json={"name": "Auth Test", "college_id": "AUTH_T1", "college_name": "Test College",
                                               "email": email, "branch": "AIML", "password": "secret1"})
        self.assertEqual(r.status_code, 201, r.text)
        self.assertEqual(c.get("/api/auth/me").json()["user"]["role"], "student")
        self.assertEqual(c.post("/api/auth/logout").json()["success"], True)
        self.assertFalse(c.get("/api/auth/me").json()["authenticated"])
        self.assertEqual(c.post("/api/auth/login", json={"identifier": email, "password": "wrong"}).status_code, 401)
        self.assertEqual(c.post("/api/auth/login", json={"identifier": email, "password": "secret1"}).status_code, 200)
        self.assertEqual(c.post("/api/auth/register", json={"name": "Dup", "college_id": "AUTH_T1", "college_name": "Test College", "email": email,
                                                            "branch": "AIML", "password": "secret1"}).status_code, 409)
        with db() as conn:
            conn.execute("DELETE FROM users WHERE email = %s", (email,))

    def test_profile_update_and_password_change(self):
        email = "api.profile.test@college.edu"
        new_email = "api.profile.new@college.edu"
        with db() as conn:
            conn.execute("DELETE FROM users WHERE email IN (%s, %s)", (email, new_email))
        c = self.new_client()
        r = c.post("/api/auth/register", json={"name": "Profile Test", "college_id": "PROF_T1",
                                               "college_name": "Test College", "email": email,
                                               "branch": "AIML", "password": "secret1"})
        self.assertEqual(r.status_code, 201, r.text)
        base = {"name": "Profile Changed", "college_name": "New College", "college_id": "PROF_T2",
                "email": new_email, "branch": "DS"}
        r = c.put("/api/auth/profile", json={**base, "current_password": "", "new_password": ""})
        self.assertEqual(r.status_code, 200, r.text)
        self.assertEqual(r.json()["user"]["college_name"], "New College")
        self.assertEqual(r.json()["user"]["branch"], "DS")
        r = c.put("/api/auth/profile", json={**base, "current_password": "wrong", "new_password": "newsecret1"})
        self.assertEqual(r.status_code, 400)
        r = c.put("/api/auth/profile", json={**base, "current_password": "secret1", "new_password": "newsecret1"})
        self.assertEqual(r.status_code, 200, r.text)
        self.assertEqual(self.new_client().post("/api/auth/login",
                         json={"identifier": new_email, "password": "newsecret1"}).status_code, 200)
        with db() as conn:
            conn.execute("DELETE FROM users WHERE email IN (%s, %s)", (email, new_email))

    def test_admins_are_seeded_and_can_sign_in(self):
        self.assertEqual(self.login(ADMIN).get("/api/auth/me").json()["user"]["role"], "admin")

    def test_admin_page_needs_admin(self):
        r = self.new_client().get("/admin", follow_redirects=False)
        self.assertEqual(r.status_code, 302)
        self.assertEqual(self.login(ADMIN).get("/admin").status_code, 200)


class PaperTests(ApiTestCase):
    def test_browse_filter_and_search(self):
        r = self.client.get("/api/papers", params={"branch": "AIML", "semester": "Semester 3", "exam_type": "END SEM"})
        self.assertEqual(r.status_code, 200)
        self.assertTrue(all(p["exam_type"] == "END SEM" for p in r.json()["papers"]))
        found = self.client.get("/api/papers", params={"search": "Data Structures"}).json()["papers"]
        self.assertTrue(any("Data Structures" in p["subject"] for p in found))

    def test_only_admins_can_upload_and_delete(self):
        form = {"branch": "AIML", "year_of_study": "2", "semester": "Semester 3", "subject": "DBMS",
                "exam_type": "IAE 2", "exam_year": "2025", "title": "Test upload"}
        files = {"file": ("test.pdf", io.BytesIO(pdf_bytes()), "application/pdf")}
        student = self.login(STUDENT)
        self.assertEqual(student.post("/api/papers", data=form, files=files).status_code, 403)

        admin = self.login(ADMIN)
        r = admin.post("/api/papers", data=form, files={"file": ("test.pdf", io.BytesIO(pdf_bytes()), "application/pdf")})
        self.assertEqual(r.status_code, 201, r.text)
        paper_id = r.json()["paper_id"]
        self.assertEqual(admin.delete(f"/api/papers/{paper_id}").status_code, 200)
        self.assertEqual(admin.delete(f"/api/papers/{paper_id}").status_code, 404)

    def test_unsupported_file_type_rejected(self):
        admin = self.login(ADMIN)
        r = admin.post("/api/papers", data={"branch": "AIML", "year_of_study": "2", "semester": "Semester 3",
                                            "subject": "DBMS", "exam_type": "IAE 1", "exam_year": "2025"},
                       files={"file": ("virus.exe", io.BytesIO(b"x"), "application/octet-stream")})
        self.assertEqual(r.status_code, 400)
        self.assertFalse(r.json()["success"])


class DownloadLimitTests(ApiTestCase):
    def setUp(self):
        with db() as conn:
            self.paper_id = conn.execute("SELECT id FROM papers ORDER BY id LIMIT 1").fetchone()["id"]
        self.student = self.login(STUDENT)
        with db() as conn:
            uid = conn.execute("SELECT id FROM users WHERE email = %s", (STUDENT["identifier"],)).fetchone()["id"]
            self.identity = f"user:{uid}"
            conn.execute("DELETE FROM download_log WHERE identity = %s", (self.identity,))

    def download(self, client=None):
        return (client or self.student).get(f"/api/papers/{self.paper_id}/download")

    def test_seven_allowed_then_blocked(self):
        for _ in range(7):
            self.assertEqual(self.download().status_code, 200)
        r = self.download()
        self.assertEqual(r.status_code, 429)
        self.assertEqual(r.json()["remaining"], 0)
        self.assertIsNotNone(r.json()["restore_at"])

    def test_credit_returns_seven_hours_after_use(self):
        for _ in range(7):
            self.download()
        with db() as conn:
            conn.execute("UPDATE download_log SET created_at = now() - interval '8 hours' WHERE identity = %s",
                         (self.identity,))
        self.assertEqual(self.download().status_code, 200)

    def test_recent_use_does_not_restore_early(self):
        for _ in range(7):
            self.download()
        with db() as conn:
            conn.execute("UPDATE download_log SET created_at = now() - interval '6 hours' WHERE identity = %s",
                         (self.identity,))
        self.assertEqual(self.download().status_code, 429)

    def test_midnight_resets_everything(self):
        for _ in range(7):
            self.download()
        yesterday = (__import__("datetime").datetime.now(TZ) - timedelta(days=1)).date()
        with db() as conn:
            conn.execute("UPDATE download_log SET day = %s WHERE identity = %s", (yesterday, self.identity))
        self.assertEqual(self.download().status_code, 200)

    def test_quota_matches_usage(self):
        self.assertEqual(self.student.get("/api/downloads/quota").json()["remaining"], 7)
        self.download(); self.download()
        q = self.student.get("/api/downloads/quota").json()
        self.assertEqual((q["remaining"], q["unlimited"]), (5, False))

    def test_admin_is_unlimited(self):
        admin = self.login(ADMIN)
        for _ in range(9):
            self.assertEqual(self.download(admin).status_code, 200)
        self.assertTrue(admin.get("/api/downloads/quota").json()["unlimited"])


class AttendanceTests(ApiTestCase):
    EMAIL_A = "att.api.a@college.edu"
    EMAIL_B = "att.api.b@college.edu"

    def setUp(self):
        with db() as conn:
            conn.execute("DELETE FROM users WHERE email IN (%s, %s)", (self.EMAIL_A, self.EMAIL_B))

    def tearDown(self):
        with db() as conn:
            conn.execute("DELETE FROM users WHERE email IN (%s, %s)", (self.EMAIL_A, self.EMAIL_B))

    def register(self, email, college_id):
        c = self.new_client()
        r = c.post("/api/auth/register", json={"name": "Att", "college_id": college_id, "college_name": "Test College", "email": email,
                                               "branch": "AIML", "password": "att123456"})
        self.assertEqual(r.status_code, 201, r.text)
        return c

    def test_subject_marks_and_counts(self):
        c = self.register(self.EMAIL_A, "ATT_A")
        sid = c.post("/api/attendance/subjects", json={"name": "Data Structures", "attended": 3, "total": 4}).json()["subject_id"]
        s = c.get("/api/attendance/subjects").json()["subjects"][0]
        self.assertEqual((s["attended"], s["total"], s["percent"]), (3, 4, 75.0))
        r = c.post(f"/api/attendance/subjects/{sid}/entries", json={"status": "present"})
        self.assertEqual((r.json()["subject"]["attended"], r.json()["subject"]["total"]), (4, 5))
        r = c.post(f"/api/attendance/subjects/{sid}/entries", json={"status": "absent"})
        self.assertEqual((r.json()["subject"]["attended"], r.json()["subject"]["missed"]), (4, 2))
        self.assertEqual(len(c.get(f"/api/attendance/subjects/{sid}").json()["entries"]), 2)

    def test_delete_entry_and_subject(self):
        c = self.register(self.EMAIL_A, "ATT_A")
        sid = c.post("/api/attendance/subjects", json={"name": "Maths", "attended": 0, "total": 0}).json()["subject_id"]
        c.post(f"/api/attendance/subjects/{sid}/entries", json={"status": "present"})
        entry_id = c.get(f"/api/attendance/subjects/{sid}").json()["entries"][0]["id"]
        self.assertTrue(c.delete(f"/api/attendance/entries/{entry_id}").json()["success"])
        self.assertEqual(len(c.get(f"/api/attendance/subjects/{sid}").json()["entries"]), 0)
        c.delete(f"/api/attendance/subjects/{sid}")
        self.assertEqual(c.get("/api/attendance/subjects").json()["subjects"], [])

    def test_validation(self):
        c = self.register(self.EMAIL_A, "ATT_A")
        self.assertEqual(c.post("/api/attendance/subjects", json={"name": "X", "attended": 5, "total": 2}).status_code, 400)
        self.assertEqual(c.post("/api/attendance/subjects", json={"name": " ", "attended": 0, "total": 0}).status_code, 400)
        c.post("/api/attendance/subjects", json={"name": "Physics", "attended": 0, "total": 0})
        self.assertEqual(c.post("/api/attendance/subjects", json={"name": "physics", "attended": 0, "total": 0}).status_code, 409)
        sid = [s for s in c.get("/api/attendance/subjects").json()["subjects"] if s["name"] == "Physics"][0]["id"]
        self.assertEqual(c.post(f"/api/attendance/subjects/{sid}/entries", json={"status": "maybe"}).status_code, 400)

    def test_private_to_each_student(self):
        owner = self.register(self.EMAIL_A, "ATT_A")
        sid = owner.post("/api/attendance/subjects", json={"name": "Secret", "attended": 0, "total": 0}).json()["subject_id"]
        other = self.register(self.EMAIL_B, "ATT_B")
        self.assertEqual(other.get(f"/api/attendance/subjects/{sid}").status_code, 404)
        self.assertEqual(other.post(f"/api/attendance/subjects/{sid}/entries", json={"status": "present"}).status_code, 404)
        self.assertEqual(len(owner.get("/api/attendance/subjects").json()["subjects"]), 1)

    def test_needs_sign_in(self):
        self.assertEqual(self.new_client().get("/api/attendance/subjects").status_code, 401)


class PageTests(ApiTestCase):
    def test_pages_and_assets(self):
        self.assertEqual(self.client.get("/").status_code, 200)
        self.assertEqual(self.client.get("/login").status_code, 200)
        self.assertEqual(self.client.get("/register").status_code, 200)
        self.assertEqual(self.client.get("/static/css/style.css").status_code, 200)
        self.assertEqual(self.client.get("/static/js/app.js").status_code, 200)
        self.assertEqual(self.client.get("/api/hierarchy").status_code, 200)


if __name__ == "__main__":
    unittest.main()
