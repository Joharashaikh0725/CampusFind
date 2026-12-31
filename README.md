# College Resource Hub

Previous-year question papers, subject-wise attendance and student PDF tools.

- **Frontend:** HTML, CSS and JavaScript (`frontend/`)
- **Backend:** Python, FastAPI (`backend/`)
- **Database:** Supabase (PostgreSQL)

## Project layout

```
backend/            FastAPI app
  main.py           app, page routes, error formats, startup
  config.py         settings from .env
  db.py             Supabase connection pool, schema setup, seeding
  data.py           admins, demo student, sample papers, subject hierarchy
  security.py       password hashing (scrypt)
  common.py         signed-in user and admin checks
  routers/          auth.py, papers.py, attendance.py
frontend/           index.html, login.html, register.html, admin.html
  css/              style.css, auth.css, admin.css
  js/               app.js, login.js, register.js, admin.js
tests/              API tests
supabase_schema.sql database tables (run once in Supabase)
```

## Setup

1. **Create a Supabase project** at supabase.com.
2. **Create the tables:** Supabase > SQL Editor > paste `supabase_schema.sql` > Run.
3. **Copy the connection string:** Project Settings > Database > Connection string > URI.
4. **Create `.env`:** copy `.env.example` to `.env`, paste the connection string into `DATABASE_URL`, and set a long `SECRET_KEY`.
5. **Run:** double-click `run.bat` (Windows), or run:
   ```
   pip install -r requirements.txt
   python -m uvicorn backend.main:app --reload
   ```
6. Open http://127.0.0.1:8000. The admin accounts, the demo student and sample papers are created on first start.
7. **Test:** `test.bat`, or `python -m unittest discover -s tests -v`. The tests use the database in `DATABASE_URL`, so use a test project if you do not want to touch live data.

### Accounts

| Role | Email | Password |
|---|---|---|
| Admin | admin1@college.edu / admin2@college.edu / admin3@college.edu | happy1100 / prachi1100 / johara1100 |
| Student | student@college.edu | student123 |

Students can also register from the Register page.

## API overview

| Area | Endpoints |
|---|---|
| Auth | `POST /api/auth/register`, `POST /api/auth/login`, `GET /api/auth/me`, `POST /api/auth/logout` |
| Papers | `GET /api/papers`, `POST /api/papers` (admin), `DELETE /api/papers/{id}` (admin), `GET /api/papers/{id}/view`, `GET /api/papers/{id}/download`, `POST /api/papers/{id}/rate`, `GET /api/papers/{id}/ratings` |
| Credits | `GET /api/downloads/quota` |
| Archive | `GET /api/hierarchy`, `GET /api/stats` |
| Attendance | `GET/POST /api/attendance/subjects`, `GET/DELETE /api/attendance/subjects/{id}`, `POST /api/attendance/subjects/{id}/entries`, `DELETE /api/attendance/entries/{id}` |

Interactive API docs are at http://127.0.0.1:8000/docs.

## Rules

- **Download credits:** each student (or each guest, by IP) gets 7 downloads. A used credit comes back 7 hours after it was used, and all credits reset at midnight (`APP_TIMEZONE`). Admins are not limited.
- **Attendance:** each student's subjects and marks are private to that student.
- **Passwords** are stored as salted scrypt hashes. Never commit `.env`.

## Notes

- The PDF tools (merge, photo to PDF, text to PDF) run in the browser.
- PDFs are stored in `uploads/papers/`. Only the file path is saved in the database.
