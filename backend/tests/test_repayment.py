from fractions import Fraction
from itertools import product

import pytest
from fastapi.testclient import TestClient

from backend.app.api import templates
from backend.app.config import Settings
from backend.app.engines.repayment_optimizer import compare, minimax
from backend.app.main import create_app
from backend.app.schemas import SnapshotRead


def snapshot(accounts):
    defaults = dict(id=1, snapshot_id=1, lender_alias="Demo", account_type="credit_card", account_status="open",
                    opening_date="2024-01-01", outstanding_balance_paise=20, credit_limit_paise=13,
                    overdue_amount_paise=0, days_past_due=0, minimum_payment_paise=2,
                    next_payment_due_date="2025-01-15", annual_interest_rate_pct=18)
    return SnapshotRead.model_validate(dict(id=1, profile_id=1, observation_date="2025-01-01", source="synthetic",
        payment_history=dict(payments_due=1, payments_on_time=1), accounts=[defaults | row for row in accounts]))


def test_minimax_against_every_feasible_allocation():
    for balances in product(range(4), repeat=3):
        for limits in [(1, 3, 5), (3, 3, 3), (7, 4, 2)]:
            keys = ["a", "b", "c"]
            possibilities = [(sum(pay), max(Fraction(b-p, l) for b, p, l in zip(balances, pay, limits)))
                             for pay in product(*(range(b+1) for b in balances))]
            for budget in range(sum(balances)+2):
                allocation = minimax(dict(zip(keys, balances)), dict(zip(keys, limits)), budget)
                actual = max(Fraction(b-allocation.get(k, 0), l) for k, b, l in zip(keys, balances, limits))
                assert actual == min(ratio for cost, ratio in possibilities if cost <= budget)
                assert sum(allocation.values()) == min(sum(balances), budget)


def test_nearly_equal_ratios_at_large_limits():
    limit = 2**62
    assert minimax({"a":limit-1, "b":limit}, {"a":limit, "b":limit+1}, 1) == {"a":0, "b":1}


def test_order_eligibility_coverage_and_retention():
    snap = snapshot([
        dict(account_key="small", outstanding_balance_paise=4, annual_interest_rate_pct=None),
        dict(account_key="high", credit_limit_paise=None, annual_interest_rate_pct=36),
        dict(account_key="large", outstanding_balance_paise=30),
        dict(account_key="loan", account_type="auto_loan", emi_paise=3, credit_limit_paise=None,
             annual_interest_rate_pct=90),
    ])
    results = compare(snap, 11)
    assert results.known_contractual_obligations_paise == 9
    first, avalanche, snowball, optimal = results.strategies
    for strategy, key in [(avalanche,"high"), (snowball,"small"), (optimal,"large")]:
        assert strategy.conditional
        assert next(a for a in strategy.allocations if a.account_key == key).discretionary_payment_paise == 2
        assert strategy.after_utilization.covered_count == 2
        assert strategy.after_utilization.individual_percent["high"] is None
        assert strategy.missing_apr_keys == ["small"]
    assert first.unallocated_paise == 2
    assert snowball.hypothetically_cleared_keys == ["small"]
    assert optimal.after_utilization.maximum_percent <= min(s.after_utilization.maximum_percent for s in results.strategies)
    assert compare(snap, 11) == results


@pytest.mark.parametrize("budget", [0, 1, 8, 20, 10000])
def test_budget_payable_and_overlap_invariants(budget):
    snap = snapshot([dict(account_key="a", overdue_amount_paise=6, days_past_due=12, minimum_payment_paise=9),
                     dict(account_key="b", account_type="personal_loan", credit_limit_paise=None, emi_paise=3),
                     dict(account_key="c", outstanding_balance_paise=0, minimum_payment_paise=0)])
    result = compare(snap, budget)
    assert result.known_contractual_obligations_paise == 12
    assert result.potentially_overlapping_keys == ["a"]
    for s in result.strategies:
        assert s.allocated_paise + s.unallocated_paise == budget
        assert s.contractual_payment_paise == min(budget, 12)
        assert s.remaining_known_obligations_paise == max(0, 12-budget)
        if budget < 12:
            assert s.discretionary_payment_paise == 0
            assert "lenders" in result.guidance
        for a in s.allocations:
            assert 0 <= a.after_balance_paise <= a.before_balance_paise
            assert a.before_balance_paise-a.after_balance_paise == a.contractual_payment_paise+a.discretionary_payment_paise
            if a.account_key != "a":
                assert a.discretionary_payment_paise == 0


def test_short_horizon_and_unpayable_reported_obligation():
    snap = snapshot([dict(account_key="a", outstanding_balance_paise=5, minimum_payment_paise=10)])
    assert compare(snap, 20, 13).known_contractual_obligations_paise == 0
    at_due = compare(snap, 20, 14)
    assert at_due.known_contractual_obligations_paise == 10 and at_due.budget_shortfall_paise == 0
    assert at_due.discretionary_capacity_paise == 0
    assert all(s.remaining_known_obligations_paise == 5 and s.conditional for s in at_due.strategies)
    assert all(s.conditional for s in compare(snap, 20, 90).strategies)


def test_missing_terms_and_deterministic_ties():
    snap = snapshot([dict(account_key=k, minimum_payment_paise=None, annual_interest_rate_pct=None,
                          credit_limit_paise=None) for k in ["b","a"]])
    first, avalanche, snowball, optimal = compare(snap, 5).strategies
    assert all(s.conditional and s.estimated_monthly_interest_reduction_paise is None
               for s in (first, avalanche, snowball, optimal))
    assert avalanche.unallocated_paise == optimal.unallocated_paise == 5
    assert snowball.allocations[0].account_key == "a" and snowball.allocations[0].discretionary_payment_paise == 5


@pytest.fixture
def client(tmp_path):
    with TestClient(create_app(Settings("sqlite:///" + (tmp_path/"plans.db").as_posix(), ()))) as c:
        yield c


@pytest.mark.parametrize("name,category,focus", [
    ("three-cards","utilization","92.37%"), ("overdue","overdue","lender"),
    ("thin-file","build_history","on-time"), ("home-buyer","maintain","commitments")])
def test_roadmaps_and_immutable_simulation(client, name, category, focus):
    base = "/api/v1/profiles"
    profile = client.post(base+"/from-demo/"+name).raise_for_status().json()["data"]
    url = f"{base}/{profile['id']}"
    snapshot_before = client.get(url+"/snapshots").json()
    actions_before = client.get(url+"/actions").json()
    plan = client.post(url+"/repayment-plans/compare", json={"budget_paise":0}).raise_for_status().json()["data"]
    assert all(s["allocated_paise"] == 0 for s in plan["strategies"])
    road = client.get(url+"/roadmap").raise_for_status().json()["data"]
    assert road["financial_goal"] == profile["financial_goal"]
    assert [m["day"] for m in road["milestones"]] == [30,60,90]
    assert road["milestones"][2]["review_date"] == "2026-12-29"
    assert focus in str([m["suggested_actions"] for m in road["milestones"]])
    assert category in [a["category"] for a in road["recommendations"]]
    assert client.get(url+"/snapshots").json() == snapshot_before
    assert client.get(url+"/actions").json() == actions_before
    key = road["recommendations"][0]["action_key"]
    client.patch(url+"/actions/"+key, json={"status":"user_completed"}).raise_for_status()
    updated = client.get(url+"/roadmap?budget_paise=0").json()["data"]
    assert updated["budget_paise"] == 0 and updated["recommendations"][0]["status"] == "user_completed"
    assert "Verify the reported completion" in str(updated["milestones"][0]["suggested_actions"])


def test_selection_validation_and_missing_budget(client):
    base = "/api/v1/profiles"
    one, two = [client.post(base+"/from-demo/thin-file").json()["data"]["id"] for _ in range(2)]
    url = f"{base}/{one}"
    sid = client.get(url+"/snapshots/latest").json()["data"]["id"]
    other = f"{base}/{two}"
    assert client.get(other+f"/roadmap?snapshot_id={sid}").status_code == 404
    assert client.post(other+f"/repayment-plans/compare?snapshot_id={sid}",json={}).status_code == 404
    for body in [{"budget_paise":-1},{"budget_paise":False},{"horizon_days":0},{"horizon_days":366}]:
        assert client.post(url+"/repayment-plans/compare",json=body).status_code == 422
    assert client.get(url+"/roadmap?budget_paise=-1").status_code == 422
    selected = client.get(url+"/roadmap?strategy=debt_avalanche").raise_for_status().json()["data"]
    assert selected["selected_strategy"] == "debt_avalanche"
    assert "debt avalanche" in str(selected["milestones"][1]["suggested_actions"])
    assert client.get(url+"/roadmap?strategy=unknown").status_code == 422
    later = next(t for t in templates if t.template_id=="thin-file").initial_snapshot.model_dump(mode="json")
    later.update(observation_date="2026-10-01",monthly_repayment_budget_paise=None)
    client.post(url+"/snapshots",json=later).raise_for_status()
    assert client.post(url+"/repayment-plans/compare",json={}).status_code == 422
    assert client.post(url+"/repayment-plans/compare",json={"budget_paise":0}).status_code == 200
    assert client.get(url+"/roadmap").json()["data"]["budget_paise"] is None
    assert client.get(url+"/roadmap?strategy=debt_avalanche").status_code == 422
    assert client.post(url+f"/repayment-plans/compare?snapshot_id={sid}",json={}).json()["data"]["snapshot_id"] == sid
    assert client.get(url+f"/roadmap?snapshot_id={sid}").json()["data"]["snapshot_id"] == sid
