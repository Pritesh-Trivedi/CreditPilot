"""Fixed-rate monthly reducing-balance comparison. All posted amounts are paise."""
from decimal import Decimal, ROUND_HALF_UP, localcontext
from typing import Annotated

from pydantic import Field

from ..schemas import Count, Schema

Rate = Annotated[Decimal, Field(ge=0, max_digits=15, decimal_places=8, allow_inf_nan=False)]


class LoanRequest(Schema):
    principal_paise: Annotated[Count, Field(gt=0)]
    current_annual_rate_pct: Rate
    alternative_annual_rate_pct: Rate
    tenure_months: Annotated[int, Field(strict=True, ge=1, le=600)]
    switching_cost_paise: Count = 0
    processing_cost_paise: Count = 0


class Instalment(Schema):
    month: int
    opening_balance_paise: int
    payment_paise: int
    interest_paise: int
    principal_paise: int
    closing_balance_paise: int


class LoanTerms(Schema):
    annual_rate_pct: Decimal
    emi_paise: int
    total_interest_paise: int
    total_repayment_paise: int
    schedule: list[Instalment]


class LoanComparison(Schema):
    principal_paise: int
    tenure_months: int
    current: LoanTerms
    alternative: LoanTerms
    upfront_cost_paise: int
    alternative_total_outlay_paise: int
    monthly_emi_difference_paise: int
    gross_interest_savings_paise: int
    net_savings_paise: int
    break_even_month: int | None
    assumptions: list[str]


def amortize(principal: int, annual_rate: Decimal, months: int) -> LoanTerms:
    with localcontext() as ctx:
        ctx.prec = 60
        ctx.rounding = ROUND_HALF_UP
        rate = annual_rate / Decimal(1200)
        if not rate:
            nominal = Decimal(principal) / months
        elif months == 1:
            nominal = principal + principal * annual_rate / 1200
        else:
            growth = (1 + rate) ** months
            nominal = principal * rate * growth / (growth - 1)
        emi = int(nominal.to_integral_value())
        balance = principal
        schedule = []
        for month in range(1, months + 1):
            interest = int((balance * annual_rate / 1200).to_integral_value())
            repaid = balance if month == months else min(balance, emi - interest)
            schedule.append(Instalment(month=month, opening_balance_paise=balance,
                                       payment_paise=repaid + interest, principal_paise=repaid,
                                       interest_paise=interest, closing_balance_paise=balance - repaid))
            balance -= repaid
    total_interest = sum(row.interest_paise for row in schedule)
    return LoanTerms(annual_rate_pct=annual_rate, emi_paise=emi, total_interest_paise=total_interest,
                     total_repayment_paise=principal + total_interest, schedule=schedule)


def compare_loans(request: LoanRequest) -> LoanComparison:
    current = amortize(request.principal_paise, request.current_annual_rate_pct, request.tenure_months)
    alternative = amortize(request.principal_paise, request.alternative_annual_rate_pct, request.tenure_months)
    costs = request.switching_cost_paise + request.processing_cost_paise
    gross = current.total_interest_paise - alternative.total_interest_paise
    net = gross - costs
    month = None
    if net >= 0:
        if costs == 0:
            month = 0
        else:
            recovered = 0
            for original, switched in zip(current.schedule, alternative.schedule):
                recovered += original.payment_paise - switched.payment_paise
                if recovered >= costs:
                    month = original.month
                    break
    return LoanComparison(principal_paise=request.principal_paise, tenure_months=request.tenure_months,
        current=current, alternative=alternative, upfront_cost_paise=costs,
        alternative_total_outlay_paise=alternative.total_repayment_paise + costs,
        monthly_emi_difference_paise=current.emi_paise - alternative.emi_paise,
        gross_interest_savings_paise=gross, net_savings_paise=net, break_even_month=month,
        assumptions=["Both scenarios use the supplied nominal fixed rates, identical principal and tenure, "
                     "and end-of-month payments. All amounts are INR paise.",
                     "Round the EMI and each month's interest half-up to a paise. The final payment clears the balance.",
                     "Switching and processing costs are paid upfront. Break-even uses undiscounted scheduled cash flows.",
                     "Hypothetical comparison only. Regulatory APR, lender quotations and refinancing eligibility require separate assessment."])
