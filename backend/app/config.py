import os
from dataclasses import dataclass, fields

from .engines.credit_health import DEFAULT_RULES, Rules


def _parse_bool(value: str | None, default: bool) -> bool:
    if value is None:
        return default
    return value.strip().lower() in {"1", "true", "yes", "on"}


@dataclass(frozen=True)
class Settings:
    database_url: str
    cors_origins: tuple[str, ...]
    rules: Rules = DEFAULT_RULES
    groq_api_key: str | None = None
    groq_model: str = "openai/gpt-oss-20b"
    ai_enabled: bool = True
    groq_timeout_seconds: float = 12.0
    assistant_rate_limit_per_minute: int = 20
    public_demo_mode: bool = False
    demo_session_cookie_name: str = "creditpilot_demo_session"
    cookie_secure: bool = False
    demo_max_profiles_per_session: int = 12

    @classmethod
    def from_env(cls):
        origins = os.getenv("CORS_ORIGINS", os.getenv("FRONTEND_ORIGIN", "http://localhost:5173"))
        overrides = {}
        for field in fields(Rules):
            value = os.getenv("CREDITPILOT_" + field.name.upper())
            if value is not None:
                overrides[field.name] = int(value)
        rules = Rules(**overrides)
        raw_key = os.getenv("GROQ_API_KEY", "").strip() or None
        raw_model = os.getenv("GROQ_MODEL", "openai/gpt-oss-20b").strip() or "openai/gpt-oss-20b"
        ai_enabled = _parse_bool(os.getenv("AI_ENABLED"), True)
        timeout = float(os.getenv("GROQ_TIMEOUT_SECONDS", "12.0"))
        rate_limit = int(os.getenv("ASSISTANT_RATE_LIMIT_PER_MINUTE", "20"))
        public_demo = _parse_bool(os.getenv("PUBLIC_DEMO_MODE"), False)
        cookie_name = os.getenv("DEMO_SESSION_COOKIE_NAME", "creditpilot_demo_session").strip() or "creditpilot_demo_session"
        cookie_secure = _parse_bool(os.getenv("COOKIE_SECURE"), False)
        max_profiles = int(os.getenv("DEMO_MAX_PROFILES_PER_SESSION", "12"))
        return cls(
            database_url=os.getenv("DATABASE_URL", "sqlite:///./creditpilot.db"),
            cors_origins=tuple(origin.strip() for origin in origins.split(",") if origin.strip()),
            rules=rules,
            groq_api_key=raw_key,
            groq_model=raw_model,
            ai_enabled=ai_enabled,
            groq_timeout_seconds=max(1.0, timeout),
            assistant_rate_limit_per_minute=max(1, rate_limit),
            public_demo_mode=public_demo,
            demo_session_cookie_name=cookie_name,
            cookie_secure=cookie_secure,
            demo_max_profiles_per_session=max(1, max_profiles),
        )
