"""Settings, read from environment variables (or the .env file in the project root)."""
import os
from pathlib import Path

from dotenv import load_dotenv

PROJECT_ROOT = Path(__file__).resolve().parent.parent
load_dotenv(PROJECT_ROOT / ".env")

DATABASE_URL = os.environ.get("DATABASE_URL", "").strip()
SECRET_KEY = os.environ.get("SECRET_KEY", "").strip() or "dev-only-change-me-please"
APP_TIMEZONE = os.environ.get("APP_TIMEZONE", "Asia/Kolkata")

FRONTEND_DIR = PROJECT_ROOT / "frontend"
UPLOADS_ROOT = PROJECT_ROOT / "uploads"
PAPERS_DIR = UPLOADS_ROOT / "papers"
SCHEMA_FILE = PROJECT_ROOT / "supabase_schema.sql"

DOWNLOAD_LIMIT = 7
DOWNLOAD_RESTORE_HOURS = 7
MAX_UPLOAD_BYTES = 20 * 1024 * 1024
ALLOWED_EXTENSIONS = {"pdf", "docx", "doc", "jpg", "jpeg", "png"}
LOCAL_ADDRESSES = ("127.0.0.1", "::1", "testclient")
