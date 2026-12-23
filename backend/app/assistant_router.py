from fastapi import APIRouter, Request

from .api import Database
from .assistant_context import build_assistant_context
from .assistant_contracts import AssistantRequest, AssistantResponse, AssistantStatus
from .assistant_service import generate_assistant_reply
from .config import Settings
from .schemas import ErrorResponse, Result

router = APIRouter(prefix="/api/v1", tags=["Assistant"], responses={404: {"model": ErrorResponse}, 422: {"model": ErrorResponse}})


def _settings_from_request(request: Request) -> Settings:
    return getattr(request.app.state, "settings", Settings.from_env())


@router.get("/assistant/status", response_model=Result[AssistantStatus])
def assistant_status(request: Request):
    settings = _settings_from_request(request)
    configured = bool(settings.groq_api_key)
    mode = "groq" if (settings.ai_enabled and configured) else "deterministic"
    return {
        "data": AssistantStatus(
            ai_enabled=settings.ai_enabled,
            provider_configured=configured,
            model=settings.groq_model,
            mode_for_demo=mode,
            public_demo_mode=settings.public_demo_mode,
        )
    }


@router.post("/profiles/{profile_id}/assistant", response_model=Result[AssistantResponse])
def ask_assistant(profile_id: int, payload: AssistantRequest, session: Database, request: Request):
    settings = _settings_from_request(request)
    ctx = build_assistant_context(session, profile_id, payload, settings.rules)
    return {"data": generate_assistant_reply(ctx, payload, settings)}
