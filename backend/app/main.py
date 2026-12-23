from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException

from .api import router
from .config import Settings
from .db import Base, open_engine
from .insights import router as insights_router
from .services import DuplicateObservation, MissingResource, backfill_analysis_context


def create_app(settings: Settings | None = None):
    settings = settings or Settings.from_env()

    @asynccontextmanager
    async def lifespan(app):
        engine = open_engine(settings.database_url)
        try:
            Base.metadata.create_all(engine)
            backfill_analysis_context(engine, settings.rules)
            app.state.engine = engine
            yield
        finally:
            engine.dispose()

    app = FastAPI(title="CreditPilot", version="0.1.0", lifespan=lifespan)
    app.state.rules = settings.rules
    app.add_middleware(CORSMiddleware, allow_origins=list(settings.cors_origins),
                       allow_methods=["GET", "POST", "PATCH"], allow_headers=["Content-Type"])
    app.include_router(router)
    app.include_router(insights_router)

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

    @app.exception_handler(HTTPException)
    async def http_error(request, exc):
        return JSONResponse({"error": {"code": "http_error", "message": exc.detail}},
                            status_code=exc.status_code, headers=exc.headers)

    return app


app = create_app()
