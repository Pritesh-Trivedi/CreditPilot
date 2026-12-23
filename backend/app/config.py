import os
from dataclasses import dataclass, fields

from .engines.credit_health import DEFAULT_RULES, Rules


@dataclass(frozen=True)
class Settings:
    database_url: str
    cors_origins: tuple[str, ...]
    rules: Rules = DEFAULT_RULES

    @classmethod
    def from_env(cls):
        origins = os.getenv("CORS_ORIGINS", os.getenv("FRONTEND_ORIGIN", "http://localhost:5173"))
        overrides = {}
        for field in fields(Rules):
            value = os.getenv("CREDITPILOT_" + field.name.upper())
            if value is not None:
                overrides[field.name] = int(value)
        rules = Rules(**overrides)
        return cls(os.getenv("DATABASE_URL", "sqlite:///./creditpilot.db"),
                   tuple(origin.strip() for origin in origins.split(",") if origin.strip()), rules)
