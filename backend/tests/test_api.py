from copy import deepcopy

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError

from backend.app.config import Settings
from backend.app.main import create_app

API = "/api/v1"
PROFILES = API + "/profiles"
ACCOUNT = dict(account_key="daily", lender_alias="Cedar", account_type="credit_card",
               account_status="open", opening_date="2024-01-01", outstanding_balance_paise=11000,
               credit_limit_paise=10000)
SNAPSHOT = dict(observation_date="2025-05-01", accounts=[ACCOUNT])
PROFILE = dict(display_name="Test alias", financial_goal="Pay down a card", initial_snapshot=SNAPSHOT)


@pytest.fixture
def settings(tmp_path):
    return Settings("sqlite:///" + (tmp_path / "test.db").as_posix(), ("http://localhost:5173",))


@pytest.fixture
def client(settings):
    with TestClient(create_app(settings)) as client:
        yield client


def data(response, status=200):
    assert response.status_code == status, response.text
    return response.json()["data"]


def test_startup_contract_and_cors(client):
    assert data(client.get(API + "/health")) == {"status": "ok"}
    assert client.get("/docs").status_code == 200
    paths = client.get("/openapi.json").json()["paths"]
    assert sum(len(operations) for operations in paths.values()) == 20
    response = client.options(PROFILES, headers={"Origin": "http://localhost:5173",
                              "Access-Control-Request-Method": "POST"})
    assert response.headers["access-control-allow-origin"] == "http://localhost:5173"


def test_restart_persistence_and_isolation(settings):
    with TestClient(create_app(settings)) as first:
        manual = data(first.post(PROFILES, json=PROFILE), 201)
        demo = data(first.post(PROFILES + "/from-demo/thin-file"), 201)
    with TestClient(create_app(settings)) as second:
        assert data(second.get(PROFILES)) == [manual, demo]
        manual_url = f"{PROFILES}/{manual['id']}"
        demo_url = f"{PROFILES}/{demo['id']}"
        initial = data(second.get(manual_url + "/snapshots/latest"))
        assert initial["source"] == "manual"
        assert initial["accounts"][0]["annual_interest_rate_pct"] is None
        assert initial["payment_history"] is None
        assert initial["monthly_repayment_budget_paise"] is None
        earlier = deepcopy(SNAPSHOT)
        earlier["observation_date"] = "2025-04-01"
        earlier["accounts"][0]["outstanding_balance_paise"] = 0
        saved = data(second.post(manual_url + "/snapshots", json=earlier), 201)
        assert data(second.get(manual_url + "/snapshots")) == [initial, saved]
        assert data(second.get(manual_url + "/snapshots/latest")) == initial
        assert initial["accounts"][0]["account_key"] == saved["accounts"][0]["account_key"]
        assert initial["accounts"][0]["id"] != saved["accounts"][0]["id"]
        assert second.post(manual_url + "/snapshots", json=earlier).status_code == 409
        synthetic, = data(second.get(demo_url + "/snapshots"))
        assert synthetic["source"] == "synthetic" and synthetic["bureau_score"] is None
        assert synthetic["accounts"][0]["account_key"] == "first"
        assert data(second.patch(manual_url, json={"display_name": "Edited"}))["display_name"] == "Edited"
        assert data(second.get(demo_url)) == demo
        assert second.patch(manual_url + "/snapshots/latest", json=earlier).status_code == 405


def test_demo_templates_create_independent_copies(client):
    templates = data(client.get(API + "/demo-templates"))
    assert len(templates) == 4
    for template in templates:
        assert template["source"] == "synthetic"
        profile = data(client.post(PROFILES + "/from-demo/" + template["template_id"]), 201)
        current = data(client.get(f"{PROFILES}/{profile['id']}/snapshots/latest"))
        assert current["accounts"][0]["outstanding_balance_paise"] == (
            template["initial_snapshot"]["accounts"][0]["outstanding_balance_paise"])
        assert current["source"] == profile["source"] == "synthetic"
    second = data(client.post(PROFILES + "/from-demo/home-buyer"), 201)
    assert second["id"] != profile["id"]
    assert data(client.get(f"{PROFILES}/{second['id']}/snapshots/latest"))["id"] != current["id"]


@pytest.mark.parametrize("score", [300, 900])
def test_cibil_boundaries(client, score):
    snapshot = SNAPSHOT | {"bureau_name": "CIBIL", "score_observation_date": "2025-05-01",
                           "bureau_score": score}
    profile = data(client.post(PROFILES, json=PROFILE | {"initial_snapshot": snapshot}), 201)
    assert data(client.get(f"{PROFILES}/{profile['id']}/snapshots/latest"))["bureau_score"] == score


@pytest.mark.parametrize("change", [
    {"outstanding_balance_paise": -1}, {"minimum_payment_paise": 1.2}, {"emi_paise": True},
    {"credit_limit_paise": 0}, {"opening_date": "2024-02-30"}, {"opening_date": "2026-01-01"},
    {"date_reported": "2022-01-01"}, {"account_type": "personal_loan"}, {"account_number": "private"},
])
def test_invalid_nested_account_is_atomic(client, change):
    payload = deepcopy(PROFILE)
    payload["initial_snapshot"]["accounts"].append(dict(ACCOUNT, account_key="second") | change)
    response = client.post(PROFILES, json=payload)
    assert response.status_code == 422 and response.json()["error"]["fields"]
    assert data(client.get(PROFILES)) == []


@pytest.mark.parametrize("change", [
    {"accounts": [ACCOUNT, ACCOUNT]}, {"observation_date": "2100-01-01"},
    {"monthly_repayment_budget_paise": -2}, {"enquiries_last_6_months": -1},
    {"bureau_score": 899}, {"bureau_score": 299, "bureau_name": "CIBIL", "score_observation_date": "2025-01-01"},
    {"bureau_score": 901, "bureau_name": "TransUnion CIBIL", "score_observation_date": "2025-01-01"},
    {"payment_history": {"payments_due": 2, "payments_on_time": 3}},
    {"payment_history": {"window_months": 6, "payments_due": 1, "payments_on_time": 1}},
])
def test_invalid_observation(client, change):
    assert client.post(PROFILES, json=PROFILE | {"initial_snapshot": SNAPSHOT | change}).status_code == 422
    assert data(client.get(PROFILES)) == []


def test_storage_failure_rolls_back_parent_and_children(client):
    engine = client.app.state.engine
    with engine.begin() as connection:
        connection.exec_driver_sql("""CREATE TRIGGER reject_second BEFORE INSERT ON account_snapshots
            WHEN NEW.account_key = 'second' BEGIN SELECT RAISE(ABORT, 'forced failure'); END""")
    snapshot = SNAPSHOT | {"accounts": [ACCOUNT, ACCOUNT | {"account_key": "second"}]}
    with pytest.raises(IntegrityError, match="forced failure"):
        client.post(PROFILES, json=PROFILE | {"initial_snapshot": snapshot})
    with engine.connect() as connection:
        for table in ["profiles", "credit_snapshots", "account_snapshots"]:
            assert connection.scalar(text(f"SELECT COUNT(*) FROM {table}")) == 0
        assert connection.scalar(text("PRAGMA foreign_keys")) == 1
        with pytest.raises(IntegrityError):
            connection.execute(text("INSERT INTO action_progress(profile_id, action_key, status) "
                                    "VALUES (999, 'review', 'pending')"))


def test_missing_resources_and_protected_fields(client):
    empty = data(client.post(PROFILES, json={"display_name": "Empty", "financial_goal": "Review"}), 201)
    url = f"{PROFILES}/{empty['id']}"
    assert data(client.get(url + "/snapshots")) == []
    for path in [url + "/snapshots/latest", PROFILES + "/999", PROFILES + "/999/snapshots"]:
        assert client.get(path).status_code == 404
    assert client.post(PROFILES + "/from-demo/missing").status_code == 404
    assert client.post(PROFILES + "/999/snapshots", json=SNAPSHOT).status_code == 404
    assert client.patch(PROFILES + "/999", json={"financial_goal": "Review"}).status_code == 404
    for patch in [{}, {"source": "synthetic"}, {"display_name": None}, {"financial_goal": "  "}]:
        assert client.patch(url, json=patch).status_code == 422
    assert client.post(PROFILES, json=PROFILE | {"source": "synthetic"}).status_code == 422
