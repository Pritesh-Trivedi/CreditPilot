from fastapi import Request
from sqlalchemy import create_engine, event
from sqlalchemy.orm import DeclarativeBase, Session


class Base(DeclarativeBase):
    pass


def open_engine(url: str):
    engine = create_engine(url, connect_args={"check_same_thread": False}, hide_parameters=True)

    @event.listens_for(engine, "connect")
    def enable_foreign_keys(connection, _record):
        connection.execute("PRAGMA foreign_keys=ON").close()

    return engine


def get_session(request: Request):
    with Session(request.app.state.engine, expire_on_commit=False,
                 info={"rules": request.app.state.rules}) as session:
        yield session
