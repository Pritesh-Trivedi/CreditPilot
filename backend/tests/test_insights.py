from dataclasses import replace

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from backend.app.api import templates
from backend.app.config import Settings
from backend.app.engines.credit_health import Rules, analyze
from backend.app.engines.recommendations import recommend
from backend.app.main import create_app
from backend.app.schemas import SnapshotRead


def account(key="card", **fields):
    return dict(id=1, snapshot_id=1, account_key=key, lender_alias="Demo", account_type="credit_card",
                account_status="open", opening_date="2024-01-31", outstanding_balance_paise=0,
                credit_limit_paise=10000) | fields


def snapshot(accounts, **fields):
    return SnapshotRead.model_validate(dict(id=1, profile_id=1, source="synthetic",
                                       observation_date="2025-02-28", accounts=accounts) | fields)


@pytest.mark.parametrize("balance,status", [(0,"healthy"), (3000,"healthy"), (3001,"moderate"),
    (5000,"moderate"), (5001,"high"), (7500,"high"), (7501,"very_high"), (10000,"very_high"),
    (10001,"over_limit")])
def test_exact_thresholds(balance, status):
    f = analyze(snapshot([account(outstanding_balance_paise=balance)])).factors["credit_utilization"]
    assert f.status == status == f.metrics["accounts"]["card"]["status"]


def test_coverage_and_integer_targets():
    accounts = [account(outstanding_balance_paise=31, credit_limit_paise=101),
                account("unknown", credit_limit_paise=None, outstanding_balance_paise=99999),
                account("loan", account_type="home_loan", credit_limit_paise=None, outstanding_balance_paise=500000),
                account("closed", account_status="closed", credit_limit_paise=500000)]
    analysis = analyze(snapshot(accounts))
    util = analysis.factors["credit_utilization"]
    assert util.data_completeness == "partial"
    assert util.metrics["eligible_count"] == 2 and util.metrics["covered_count"] == 1
    assert util.metrics["covered_limit_paise"] == 101 and util.metrics["covered_balance_paise"] == 31
    assert util.metrics["missing_limit_keys"] == ["unknown"]
    assert util.metrics["accounts"]["unknown"]["percent"] is None
    action = next(a for a in recommend(analysis, "Pay down cards", None).actions if a.category == "utilization")
    assert action.target_amount_paise == 1 and action.evidence["hypothetical"]
    assert action.evidence["with_targets_shortfall_at_least_paise"] is None
    assert analysis.factors["credit_mix"].metrics["balance_paise_by_group"]["typically_secured"] == 500000


def test_missing_history_and_limits():
    for accounts in [[], [account(credit_limit_paise=None)]]:
        analysis = analyze(snapshot(accounts))
        assert analysis.factors["credit_utilization"].metrics["covered_percent"] is None
        assert analysis.factors["credit_enquiries"].status == "unknown"
        assert analysis.factors["payment_history"].status == "insufficient_evidence"
        plan = recommend(analysis, "Review records", None)
        assert [a.category for a in plan.actions] == ["review_data"]


def test_dates_dpd_and_contradictions():
    s = snapshot([account(days_past_due=5, overdue_amount_paise=0,
                          next_payment_due_date="2025-03-30", minimum_payment_paise=None),
                  account("later", next_payment_due_date="2025-03-31", opening_date="2025-02-28")])
    analysis = analyze(s)
    assert analysis.factors["credit_age"].metrics["average_months"] == 6
    assert analysis.factors["credit_age"].metrics["oldest_months"] == 12
    payments = analysis.factors["payment_history"]
    assert payments.status == "overdue" and payments.metrics["upcoming_keys"] == ["card"]
    assert analysis.factors["data_completeness"].status == "partial"
    plan = recommend(analysis, "Review", 100)
    assert all(a.target_amount_paise is None for a in plan.actions)


@pytest.mark.parametrize("template_id,categories,percentage,contractual,combined", [
    ("three-cards", ["upcoming","utilization"], 92.37, 877500, 11850000),
    ("overdue", ["overdue","upcoming","utilization","enquiries"], 105, 800000, 3480000),
    ("thin-file", ["upcoming","build_history"], 9, 20000, 20000),
    ("home-buyer", ["upcoming","maintain"], 6.67, 1180000, 1180000),
])
def test_persona_results(template_id, categories, percentage, contractual, combined):
    fixture = next(t for t in templates if t.template_id == template_id)
    payload = fixture.initial_snapshot.model_dump()
    for n, a in enumerate(payload["accounts"]):
        a.update(id=n+1, snapshot_id=1)
    s = snapshot(**payload)
    analysis = analyze(s)
    plan = recommend(analysis, fixture.financial_goal, s.monthly_repayment_budget_paise)
    assert plan == recommend(analyze(s), fixture.financial_goal, s.monthly_repayment_budget_paise)
    assert [a.category for a in plan.actions] == categories
    assert analysis.factors["credit_utilization"].metrics["covered_percent"] == percentage
    assert plan.capacity["contractual_lower_bound_paise"] == contractual
    assert plan.capacity["with_targets_lower_bound_paise"] == combined


def test_history_progress_isolation_and_restart(tmp_path):
    settings = Settings("sqlite:///" + (tmp_path/"history.db").as_posix(), ())
    root = "/api/v1/profiles"
    with TestClient(create_app(settings)) as c:
        one, two = [c.post(root+"/from-demo/overdue").json()["data"]["id"] for _ in range(2)]
        base = f"{root}/{one}"
        old = c.get(base+"/analysis").json()["data"]
        sid = old["snapshot_id"]
        plan = c.get(base+"/actions").json()["data"]
        url = base+"/actions/"+plan["actions"][0]["action_key"]
        first = c.patch(url, json={"status":"user_completed"}).json()["data"]
        assert first["completed_at"] and not first["financially_verified"]
        assert first == c.patch(url, json={"status":"user_completed"}).json()["data"]
        assert c.patch(url, json={"status":"verified"}).status_code == 422
        assert c.patch(base+"/actions/fake", json={"status":"pending"}).status_code == 404
        assert c.get(f"{root}/{two}/actions").json()["data"]["actions"][0]["status"] == "pending"
        for route in ["/analysis", "/actions"]:
            assert c.get(f"{root}/{two}{route}?snapshot_id={sid}").status_code == 404
        assert c.patch(url.replace(base, f"{root}/{two}")+f"?snapshot_id={sid}",
                       json={"status":"pending"}).status_code == 404
        c.patch(base, json={"financial_goal":"New goal"}).raise_for_status()
    changed = replace(settings, rules=Rules(healthy_pct=20))
    with TestClient(create_app(changed)) as c:
        payload = next(t for t in templates if t.template_id=="overdue").initial_snapshot.model_dump(mode="json")
        payload["observation_date"] = "2026-10-01"
        c.post(base+"/snapshots", json=payload).raise_for_status()
        assert c.get(base+"/analysis").json()["data"]["thresholds"]["healthy_pct"] == 20
        assert c.get(base+"/analysis", params={"snapshot_id":sid}).json()["data"] == old
        later = c.get(base+"/actions").json()["data"]
        assert later["financial_goal"] == "New goal"
        assert later["actions"][0]["category"] == "overdue" and later["actions"][0]["status"] == "pending"
        historical = c.get(base+"/actions", params={"snapshot_id":sid}).json()["data"]
        assert historical["financial_goal"] == plan["financial_goal"]
        assert historical["actions"][0] == first
        assert c.patch(url, json={"status":"pending"}).status_code == 404
        assert c.patch(url, params={"snapshot_id":sid}, json={"status":"pending"}).json()["data"]["completed_at"] is None
        # Reproduce the schema of a database saved before the insights phase.
        with c.app.state.engine.begin() as conn:
            conn.execute(text("DROP TABLE analysis_contexts"))
    with TestClient(create_app(changed)) as c:
        assert c.get(base+"/actions", params={"snapshot_id":sid}).json()["data"]["financial_goal"] == "New goal"
        assert c.get(base+"/analysis", params={"snapshot_id":sid}).status_code == 200
