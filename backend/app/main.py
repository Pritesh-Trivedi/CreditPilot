from contextlib import asynccontextmanager
import os
from pathlib import Path

from fastapi import FastAPI
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from starlette.exceptions import HTTPException

from .api import router
from .assistant_router import router as assistant_router
from .config import Settings
from .db import Base, ensure_schema_columns, open_engine
from .insights import router as insights_router
from .report_router import router as report_router
from .services import (
    DemoLimitExceeded,
    DuplicateObservation,
    MissingResource,
    PublicDemoRestricted,
    backfill_analysis_context,
)


class ReactFiles(StaticFiles):
    async def get_response(self, path, scope):
        if path.split(os.sep)[0] == "api":
            raise HTTPException(404)
        try:
            return await super().get_response(path, scope)
        except HTTPException as exc:
            if exc.status_code != 404 or path.startswith("assets" + os.sep) or Path(path).suffix:
                raise
            return await super().get_response("index.html", scope)


def create_app(settings: Settings | None = None):
    settings = settings or Settings.from_env()

    @asynccontextmanager
    async def lifespan(app):
        engine = open_engine(settings.database_url)
        try:
            Base.metadata.create_all(engine)
            ensure_schema_columns(engine)
            backfill_analysis_context(engine, settings.rules)
            app.state.engine = engine
            yield
        finally:
            engine.dispose()

    app = FastAPI(title="CreditPilot", version="0.1.0", lifespan=lifespan)
    app.state.settings = settings
    app.state.rules = settings.rules
    app.add_middleware(CORSMiddleware, allow_origins=list(settings.cors_origins),
                       allow_credentials=True,
                       allow_methods=["GET", "POST", "PATCH"], allow_headers=["Content-Type"],
                       expose_headers=["Content-Disposition"])
    app.include_router(router)
    app.include_router(insights_router)
    app.include_router(assistant_router)
    app.include_router(report_router)

    @app.exception_handler(RequestValidationError)
    async def validation_error(request, exc):
        fields = [{"location": e["loc"], "message": e["msg"]} for e in exc.errors()]
        return JSONResponse({"error": {"code": "invalid_input", "message": "Check the supplied fields",
                                       "fields": fields}}, status_code=422)

    @app.exception_handler(MissingResource)
    async def missing(request, exc):
        return JSONResponse({"error": {"code": "not_found", "message": str(exc)}}, status_code=404)

    @app.exception_handler(DuplicateObservation)
    async def conflict(request, exc):
        return JSONResponse({"error": {"code": "duplicate_observation", "message": str(exc)}},
                            status_code=409)

    @app.exception_handler(PublicDemoRestricted)
    async def forbidden_demo(request, exc):
        return JSONResponse({"error": {"code": "public_demo_restricted", "message": str(exc)}},
                            status_code=403)

    @app.exception_handler(DemoLimitExceeded)
    async def demo_limit(request, exc):
        return JSONResponse({"error": {"code": "demo_limit_exceeded", "message": str(exc)}},
                            status_code=429)

    @app.exception_handler(HTTPException)
    async def http_error(request, exc):
        return JSONResponse({"error": {"code": "http_error", "message": exc.detail}},
                            status_code=exc.status_code, headers=exc.headers)

    if directory := os.getenv("FRONTEND_DIST"):
        if not (Path(directory) / "index.html").is_file():
            raise RuntimeError("Missing frontend build in FRONTEND_DIST")
        app.mount("/", ReactFiles(directory=directory))

    return app


app = create_app()
