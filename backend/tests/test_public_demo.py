from fastapi.testclient import TestClient

from backend.app.config import Settings
from backend.app.main import create_app


def test_public_demo_mode_isolation_and_limits(tmp_path):
    settings = Settings(
        database_url=f"sqlite:///{tmp_path / 'public_demo.db'}",
        cors_origins=("http://localhost:5173",),
        public_demo_mode=True,
        demo_max_profiles_per_session=2,
    )
    app = create_app(settings)

    with TestClient(app) as visitor_a, TestClient(app) as visitor_b:
        # Status advertises public_demo_mode=True
        status = visitor_a.get("/api/v1/assistant/status").json()["data"]
        assert status["public_demo_mode"] is True

        # Manual profile creation is blocked with 403
        r_manual = visitor_a.post(
            "/api/v1/profiles",
            json={"display_name": "Manual", "financial_goal": "Test"},
        )
        assert r_manual.status_code == 403
        assert r_manual.json()["error"]["code"] == "public_demo_restricted"

        # Before creating a demo, visitor A sees no profiles
        assert visitor_a.get("/api/v1/profiles").json()["data"] == []

        # Visitor A creates Mira
        r_a = visitor_a.post("/api/v1/profiles/from-demo/three-cards")
        assert r_a.status_code == 201
        mira_a = r_a.json()["data"]

        # Visitor B creates Arun
        r_b = visitor_b.post("/api/v1/profiles/from-demo/overdue")
        assert r_b.status_code == 201
        arun_b = r_b.json()["data"]

        # Each visitor only lists their own profile
        assert [p["id"] for p in visitor_a.get("/api/v1/profiles").json()["data"]] == [mira_a["id"]]
        assert [p["id"] for p in visitor_b.get("/api/v1/profiles").json()["data"]] == [arun_b["id"]]

        # Cross-session access returns 404 across all endpoints
        assert visitor_a.get(f"/api/v1/profiles/{arun_b['id']}").status_code == 404
        assert visitor_a.patch(f"/api/v1/profiles/{arun_b['id']}", json={"display_name": "Hack"}).status_code == 404
        assert visitor_a.get(f"/api/v1/profiles/{arun_b['id']}/snapshots").status_code == 404
        assert visitor_a.get(f"/api/v1/profiles/{arun_b['id']}/analysis").status_code == 404
        assert visitor_a.get(f"/api/v1/profiles/{arun_b['id']}/actions").status_code == 404
        assert visitor_a.post(
            f"/api/v1/profiles/{arun_b['id']}/repayment-plans/compare",
            json={"budget_paise": 100000},
        ).status_code == 404
        assert visitor_a.get(f"/api/v1/profiles/{arun_b['id']}/roadmap").status_code == 404
        assert visitor_a.post(
            f"/api/v1/profiles/{arun_b['id']}/assistant",
            json={"question": "Hello"},
        ).status_code == 404
        assert visitor_a.get(f"/api/v1/profiles/{arun_b['id']}/report").status_code == 404

        # Session profile limit enforced (max 2)
        assert visitor_a.post("/api/v1/profiles/from-demo/thin-file").status_code == 201
        r_limit = visitor_a.post("/api/v1/profiles/from-demo/home-buyer")
        assert r_limit.status_code == 429
        assert r_limit.json()["error"]["code"] == "demo_limit_exceeded"
