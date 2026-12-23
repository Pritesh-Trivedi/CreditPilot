from fastapi import Request
from sqlalchemy import create_engine, event, text
from sqlalchemy.orm import DeclarativeBase, Session


class Base(DeclarativeBase):
    pass


def open_engine(url: str):
    engine = create_engine(url, connect_args={"check_same_thread": False}, hide_parameters=True)

    @event.listens_for(engine, "connect")
    def enable_foreign_keys(connection, _record):
        connection.execute("PRAGMA foreign_keys=ON").close()

    return engine


def ensure_schema_columns(engine) -> None:
    """Lightweight additive column check for existing SQLite databases."""
    with engine.begin() as connection:
        cols = {row[1] for row in connection.execute(text("PRAGMA table_info(profiles)"))}
        if "session_id" not in cols:
            connection.execute(text("ALTER TABLE profiles ADD COLUMN session_id VARCHAR(64)"))
            connection.execute(text("CREATE INDEX IF NOT EXISTS ix_profiles_session_id ON profiles (session_id)"))


def get_session(request: Request):
    settings = getattr(request.app.state, "settings", None)
    public_demo = bool(getattr(settings, "public_demo_mode", False))
    demo_session_id = None
    if public_demo and settings is not None:
        raw = request.cookies.get(settings.demo_session_cookie_name, "").strip()
        if len(raw) >= 20:
            demo_session_id = raw

    with Session(
        request.app.state.engine,
        expire_on_commit=False,
        info={
            "rules": request.app.state.rules,
            "public_demo_mode": public_demo,
            "demo_session_id": demo_session_id,
        },
    ) as session:
        yield session
