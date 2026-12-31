
"""College Resource Hub: FastAPI application (API only)."""
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException
from starlette.middleware.sessions import SessionMiddleware

from . import config
from .db import close_pool, init_db, open_pool
from .routers import attendance, auth, papers


@asynccontextmanager
async def lifespan(app: FastAPI):
    open_pool()
    init_db()
    yield
    close_pool()


app = FastAPI(
    title="College Resource Hub API",
    version="2.0.0",
    lifespan=lifespan
)

# Allow the separate frontend (VS Code Live Server).
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://127.0.0.1:5500",
        "http://localhost:5500",
        "http://127.0.0.1:5501",
        "http://localhost:5501",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.add_middleware(
    SessionMiddleware,
    secret_key=config.SECRET_KEY,
    same_site="lax",
    max_age=60 * 60 * 24 * 7,
    https_only=False,
)

app.include_router(auth.router, prefix="/api/auth", tags=["auth"])
app.include_router(attendance.router, prefix="/api/attendance", tags=["attendance"])
app.include_router(papers.router, prefix="/api", tags=["papers"])


@app.exception_handler(StarletteHTTPException)
async def http_error(request: Request, exc: StarletteHTTPException):
    if request.url.path.startswith("/api/"):
        return JSONResponse(
            {"success": False, "error": str(exc.detail)},
            status_code=exc.status_code
        )
    return JSONResponse(
        {"detail": exc.detail},
        status_code=exc.status_code
    )


@app.exception_handler(RequestValidationError)
async def validation_error(request: Request, exc: RequestValidationError):
    first = exc.errors()[0] if exc.errors() else {}
    field = ".".join(
        str(p) for p in first.get("loc", [])
        if p not in ("body", "query", "path")
    )
    message = f"Invalid or missing value: {field}" if field else "Invalid request."
    return JSONResponse(
        {"success": False, "error": message},
        status_code=422
    )
