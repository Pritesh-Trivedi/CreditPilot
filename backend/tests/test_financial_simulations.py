import json
from datetime import date, timedelta
from fractions import Fraction
from pathlib import Path
from urllib.parse import urlsplit

import pytest
from fastapi.testclient import TestClient

from backend.app.api import templates
from backend.app.config import Settings
from backend.app.engines.credit_health import completed_months
from backend.app.engines.loan_savings import LoanRequest, compare_loans
from backend.app.fresh_demo import fresh_template
from backend.app.main import create_app
from backend.app.schemas import ErrorResponse


def loan(**changes):
    fields = dict(principal_paise=10000000, current_annual_rate_pct="12", alternative_annual_rate_pct="9",
                  tenure_months=24, switching_cost_paise=60000, processing_cost_paise=40000)
    return compare_loans(LoanRequest(**(fields | changes)))


def half_up(value):
    return (2 * value.numerator + value.denominator) // (2 * value.denominator)


@pytest.mark.parametrize("principal,rate,months", [
    (10000000,"12",24), (10000000,"9",24), (10001,"0",3), (1,"0",12),
    (50,"12",1), (123456789,"8.375",360), (10**15,"0.00000001",60),
])
def test_against_discounted_cash_flow_reference(principal, rate, months):
    result = loan(principal_paise=principal, current_annual_rate_pct=rate, tenure_months=months).current
    monthly = Fraction(rate) / 1200
    # Independent present value of a stream of unit payments with exact rational arithmetic.
    discount_sum = sum((1 + monthly) ** -m for m in range(1, months+1))
    expected_emi = half_up(principal / discount_sum)
    assert result.emi_paise == expected_emi
    balance = principal
    for i, row in enumerate(result.schedule, 1):
        interest = half_up(balance * monthly)
        payment = balance + interest if i == months else min(expected_emi, balance + interest)
        assert (row.month, row.opening_balance_paise, row.payment_paise, row.interest_paise) == (i, balance, payment, interest)
        assert row.principal_paise == payment - interest
        balance -= row.principal_paise
        assert row.closing_balance_paise == balance >= 0
    assert balance == 0 and sum(r.principal_paise for r in result.schedule) == principal
    assert result.total_repayment_paise == sum(r.payment_paise for r in result.schedule)
    assert result.total_interest_paise == result.total_repayment_paise - principal


def test_costs_and_break_even():
    result = loan()
    assert (result.monthly_emi_difference_paise, result.gross_interest_savings_paise,
            result.net_savings_paise, result.break_even_month) == (13888, 333297, 233297, 8)
    assert result.alternative_total_outlay_paise == 11064337
    assert result.alternative.schedule[-1].payment_paise == 456856
    for fees, expected in [(0,0), (333297,24), (333298,None)]:
        change = loan(switching_cost_paise=fees, processing_cost_paise=0)
        assert change.break_even_month == expected and change.alternative == result.alternative
    equal = loan(alternative_annual_rate_pct="12")
    assert equal.current == equal.alternative and equal.break_even_month is None
    assert equal.gross_interest_savings_paise == 0 and equal.net_savings_paise == -100000
    worse = loan(alternative_annual_rate_pct=16, switching_cost_paise=0, processing_cost_paise=0)
    assert worse.net_savings_paise < 0 and worse.break_even_month is None


@pytest.fixture
def client(tmp_path):
    with TestClient(create_app(Settings("sqlite:///"+(tmp_path/"simulation.db").as_posix(), ()))) as c:
        yield c


def create_demo(client, demo, suffix=""):
    base = "/api/v1/profiles"
    profile = client.post(base+"/from-demo/"+demo+suffix).raise_for_status().json()["data"]
    return f"{base}/{profile['id']}"


@pytest.mark.parametrize("target", [date(2024,2,29), date(2025,1,1),date(2026,10,31),date.today()])
def test_rebased_dates_and_completed_months(target):
    for fixture in templates:
        old = fixture.initial_snapshot
        before = fixture.model_dump()
        new = fresh_template(fixture, target).initial_snapshot
        shift = target - old.observation_date
        assert new.observation_date == target and new.payment_history == old.payment_history
        assert new.score_observation_date == (old.score_observation_date + shift if old.score_observation_date else None)
        for a,b in zip(old.accounts,new.accounts):
            assert completed_months(a.opening_date,old.observation_date) == completed_months(b.opening_date,target)
            for field in ("next_payment_due_date","date_reported"):
                day = getattr(a,field)
                assert getattr(b,field) == (day + shift if day else None)
            assert a.days_past_due == b.days_past_due
        assert fixture.model_dump() == before


def test_fresh_creation_and_custom_repayment(client):
    url = create_demo(client, "three-cards")
    original = client.get(url+"/snapshots/latest").json()["data"]
    fresh = create_demo(client,"three-cards","?fresh=true")
    assert client.get(fresh+"/snapshots/latest").json()["data"]["observation_date"] == date.today().isoformat()
    assert original["observation_date"] == "2026-09-30"
    endpoint = url+"/simulations/utilization"
    result = client.post(endpoint,json={"repayments_paise":{"daily":300000,"travel":200000}}).raise_for_status().json()["data"]
    assert result["known_contractual_reserve_paise"] == 877500
    assert result["discretionary_capacity_paise"] == 922500
    assert result["before_utilization"]["aggregate_percent"] == 92.37
    assert result["after_utilization"]["aggregate_percent"] == 89.74
    assert result["after_utilization"]["maximum_percent"] == 95
    assert result["monthly_interest_reduction_paise"] == 16750
    for row in result["balances"]:
        assert row["after_balance_paise"] == row["before_balance_paise"]-row["repayment_paise"]
    assert client.post(endpoint,json={"budget_paise":0,"repayments_paise":{}}).status_code == 200
    for body in [{"repayments_paise":{"daily":922501}}, {"budget_paise":99999999,"repayments_paise":{"daily":9100001}},
                 {"repayments_paise":{"daily":-1}}, {"repayments_paise":{"missing":0}}, {"repayments_paise":{"daily":True}}]:
        assert client.post(endpoint,json=body).status_code == 422
    newer = templates[0].initial_snapshot.model_dump(mode="json")
    newer["observation_date"] = (date.fromisoformat(original["observation_date"])+timedelta(days=1)).isoformat()
    client.post(url+"/snapshots",json=newer).raise_for_status()
    historical = client.post(endpoint,params={"snapshot_id":original["id"]},json={"repayments_paise":{}}).json()["data"]
    assert historical["snapshot_id"] == original["id"]
    assert client.get(url+"/snapshots").json()["data"][-1] == original
    assert client.post(fresh+"/simulations/utilization",params={"snapshot_id":original["id"]},
                       json={"repayments_paise":{}}).status_code == 404


def test_null_coverage_and_ineligible_accounts(client):
    snap = templates[-1].initial_snapshot.model_dump(mode="json")
    card, car = snap["accounts"]
    card.update(annual_interest_rate_pct=None,credit_limit_paise=None)
    car["annual_interest_rate_pct"] = None
    snap.update(monthly_repayment_budget_paise=None)
    payload = dict(display_name="Test", financial_goal="Compare", initial_snapshot=snap)
    profile = client.post("/api/v1/profiles",json=payload).json()["data"]
    endpoint = f"/api/v1/profiles/{profile['id']}/simulations/utilization"
    result = client.post(endpoint,json={"repayments_paise":{"daily":1}}).raise_for_status().json()["data"]
    assert result["budget_paise"] is None and result["monthly_interest_reduction_paise"] is None
    assert result["after_utilization"]["aggregate_percent"] is None
    assert client.post(endpoint,json={"repayments_paise":{"car":1}}).status_code == 422
    card["account_status"] = "closed"
    closed = client.post("/api/v1/profiles",json=payload).json()["data"]["id"]
    assert client.post(f"/api/v1/profiles/{closed}/simulations/utilization",json={"repayments_paise":{"daily":1}}).status_code == 422


def test_loan_http_validation(client):
    url = "/api/v1/calculators/loan-comparison"
    base = dict(principal_paise=10001, tenure_months=3, current_annual_rate_pct="0", alternative_annual_rate_pct="0")
    assert client.post(url,json=base).json()["data"]["current"]["schedule"][-1]["payment_paise"] == 3333
    for invalid in [dict(principal_paise=0), dict(principal_paise=10.5), dict(tenure_months=0),
                    dict(tenure_months=601), dict(current_annual_rate_pct="-1"),dict(processing_cost_paise=-2)]:
        assert client.post(url,json=base|invalid).status_code == 422


def test_frontend_examples_cover_every_operation(client):
    path = Path(__file__).resolve().parents[2] / "docs" / "API_EXAMPLES.json"
    examples = json.loads(path.read_text(encoding="utf-8"))
    documented = set()
    for entry in examples.values():
        method = entry["method"]
        route = next(r for r in client.app.routes if method in r.methods
                     and r.path_regex.fullmatch(urlsplit(entry["path"]).path))
        if entry["status"] < 400:
            if route.response_model is not None:
                route.response_model.model_validate(entry["response"])
            assert entry["status"] == (route.status_code or 200)
            documented.add((method.lower(), route.path))
        else:
            ErrorResponse.model_validate(entry["response"])
    paths = client.get("/openapi.json").json()["paths"]
    assert documented == {(method, path) for path, methods in paths.items() for method in methods}
