import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Calculator, Info } from 'lucide-react';
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api, ApiError } from '../api/client';
import { useWorkspace } from '../context/WorkspaceContext';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Disclosure } from '../components/ui/Disclosure';
import { RupeeInput } from '../components/ui/RupeeInput';
import { ErrorBanner, LoadingSkeleton } from '../components/ui/StateViews';
import { formatINR, parseRupeesToPaise } from '../lib/format';
import type { FieldError, LoanComparison } from '../types/api';

function formatCompactINR(rupees: number): string {
  if (rupees >= 100000) return `₹${(rupees / 100000).toFixed(1)}L`;
  if (rupees >= 1000) return `₹${Math.round(rupees / 1000)}k`;
  return `₹${rupees}`;
}

export function LoanOpportunitiesPage() {
  const { setCopilotContext } = useWorkspace();
  const [principalRupees, setPrincipalRupees] = useState('500000');
  const [currentRate, setCurrentRate] = useState('14.0');
  const [altRate, setAltRate] = useState('10.5');
  const [tenureMonths, setTenureMonths] = useState('36');
  const [switchingRupees, setSwitchingRupees] = useState('2500');
  const [processingRupees, setProcessingRupees] = useState('1500');

  const [result, setResult] = useState<LoanComparison | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isNetworkError, setIsNetworkError] = useState(false);
  const [fields, setFields] = useState<FieldError[]>([]);
  const [scheduleTab, setScheduleTab] = useState<'current' | 'alternative'>('alternative');

  const abortRef = useRef<AbortController | null>(null);

  const runComparison = useCallback(async () => {
    setError(null);
    setIsNetworkError(false);
    setFields([]);

    const principalPaise = parseRupeesToPaise(principalRupees);
    if (!principalPaise || principalPaise <= 0) {
      setError('Enter a positive loan principal in rupees.');
      return;
    }
    const tenure = Number(tenureMonths);
    if (!Number.isInteger(tenure) || tenure < 1 || tenure > 600) {
      setError('Tenure must be a whole number of months between 1 and 600.');
      return;
    }
    const switchingPaise = switchingRupees.trim() ? parseRupeesToPaise(switchingRupees) : 0;
    const processingPaise = processingRupees.trim() ? parseRupeesToPaise(processingRupees) : 0;
    if (switchingPaise === null || processingPaise === null) {
      setError('Enter valid rupee amounts for switching and processing costs.');
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setLoading(true);
    try {
      const res = await api.compareLoans(
        {
          principal_paise: principalPaise,
          current_annual_rate_pct: currentRate.trim(),
          alternative_annual_rate_pct: altRate.trim(),
          tenure_months: tenure,
          switching_cost_paise: switchingPaise,
          processing_cost_paise: processingPaise,
        },
        controller.signal
      );
      setResult(res);
      setCopilotContext({
        loanScenario: {
          principal_paise: principalPaise,
          current_annual_rate_pct: currentRate.trim(),
          alternative_annual_rate_pct: altRate.trim(),
          tenure_months: tenure,
          switching_cost_paise: switchingPaise,
          processing_cost_paise: processingPaise,
        },
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      if (err instanceof ApiError) {
        setError(err.message);
        setIsNetworkError(err.code === 'network_error');
        setFields(err.fields);
      } else {
        setError('Unable to compute loan comparison.');
      }
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, [principalRupees, currentRate, altRate, tenureMonths, switchingRupees, processingRupees, setCopilotContext]);

  useEffect(() => {
    void runComparison();
    return () => abortRef.current?.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    void runComparison();
  }

  const chartData = useMemo(() => {
    if (!result) return [];
    const cur = result.current.schedule;
    const alt = result.alternative.schedule;
    const step = cur.length > 60 ? Math.ceil(cur.length / 40) : 1;
    const rows = [];
    for (let i = 0; i < cur.length; i += step) {
      rows.push({
        month: `M${cur[i].month}`,
        'Current Balance (₹)': Math.round(cur[i].closing_balance_paise / 100),
        'Alternative Balance (₹)': Math.round((alt[i]?.closing_balance_paise ?? 0) / 100),
      });
    }
    const lastIdx = cur.length - 1;
    if (lastIdx > 0 && lastIdx % step !== 0) {
      rows.push({
        month: `M${cur[lastIdx].month}`,
        'Current Balance (₹)': Math.round(cur[lastIdx].closing_balance_paise / 100),
        'Alternative Balance (₹)': Math.round((alt[lastIdx]?.closing_balance_paise ?? 0) / 100),
      });
    }
    return rows;
  }, [result]);

  const activeSchedule = result
    ? scheduleTab === 'current'
      ? result.current.schedule
      : result.alternative.schedule
    : [];

  const isUnfavorable = result !== null && result.net_savings_paise < 0;

  return (
    <div className="space-y-8">
      <div>
        <h1 className="font-display text-2xl sm:text-3xl font-bold text-ink flex items-center gap-2.5">
          <Calculator className="h-6 w-6 text-pine" aria-hidden="true" />
          Loan Savings
        </h1>
        <p className="mt-1 text-sm text-ink-muted">
          Test whether switching to a lower fixed rate saves money after upfront fees.
        </p>
      </div>

      {/* Balanced Input Form */}
      <form
        onSubmit={handleSubmit}
        className="rounded-2xl bg-surface border border-border p-5 space-y-4"
      >
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <RupeeInput
            id="loan-principal"
            label="Remaining Principal (₹)"
            required
            value={principalRupees}
            onChange={setPrincipalRupees}
          />
          <div>
            <label htmlFor="loan-tenure" className="block text-xs font-medium text-ink mb-1">
              Remaining Tenure (Months, 1–600) *
            </label>
            <input
              id="loan-tenure"
              type="number"
              min={1}
              max={600}
              required
              value={tenureMonths}
              onChange={(e) => setTenureMonths(e.target.value)}
              className="w-full rounded-xl border border-border-strong bg-surface px-3 py-2 text-sm text-ink tabular-nums focus:border-pine focus:outline-none"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="loan-cur-rate" className="block text-xs font-medium text-ink mb-1">
                Current Rate (%) *
              </label>
              <input
                id="loan-cur-rate"
                type="text"
                inputMode="decimal"
                required
                value={currentRate}
                onChange={(e) => setCurrentRate(e.target.value)}
                className="w-full rounded-xl border border-border-strong bg-surface px-3 py-2 text-sm text-ink tabular-nums focus:border-pine focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="loan-alt-rate" className="block text-xs font-medium text-ink mb-1">
                Alternative (%) *
              </label>
              <input
                id="loan-alt-rate"
                type="text"
                inputMode="decimal"
                required
                value={altRate}
                onChange={(e) => setAltRate(e.target.value)}
                className="w-full rounded-xl border border-border-strong bg-surface px-3 py-2 text-sm text-ink tabular-nums focus:border-pine focus:outline-none"
              />
            </div>
          </div>

          <RupeeInput
            id="loan-switching"
            label="Switching / Foreclosure Cost (₹)"
            value={switchingRupees}
            onChange={setSwitchingRupees}
          />
          <RupeeInput
            id="loan-processing"
            label="New Processing Fee (₹)"
            value={processingRupees}
            onChange={setProcessingRupees}
          />
          <div className="flex items-end">
            <Button type="submit" loading={loading} loadingLabel="Calculating..." className="w-full">
              Compare Loans
            </Button>
          </div>
        </div>

        {error && (
          <ErrorBanner message={error} isNetworkError={isNetworkError} fields={fields} />
        )}

        <p className="text-[11px] text-ink-subtle flex items-center gap-1.5">
          <Info className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          Hypothetical fixed-rate terms only. Not a lender quotation, regulatory APR, or eligibility
          decision.
        </p>
      </form>

      {loading && !result && <LoadingSkeleton rows={3} />}

      {result && (
        <>
          {/* Hero Outcome Strip */}
          <section className="border-y border-border py-6 space-y-4">
            {isUnfavorable && (
              <div className="rounded-xl border border-critical-border bg-critical-soft px-4 py-3 text-xs text-critical flex items-start gap-2">
                <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" aria-hidden="true" />
                <span>
                  <strong>Unfavorable comparison:</strong> Upfront fees or the alternative rate
                  result in a net loss of {formatINR(Math.abs(result.net_savings_paise))} over the
                  remaining term.
                </span>
              </div>
            )}

            <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <span className="text-xs font-semibold uppercase tracking-wider text-ink-subtle">
                  Net Savings (After Fees)
                </span>
                <p
                  className={`mt-1 font-display text-3xl font-bold tabular-nums ${
                    result.net_savings_paise >= 0 ? 'text-pine' : 'text-critical'
                  }`}
                >
                  {formatINR(result.net_savings_paise)}
                </p>
                <p className="mt-1 text-xs text-ink-subtle tabular-nums">
                  Gross interest saved: {formatINR(result.gross_interest_savings_paise)} · Fees:{' '}
                  {formatINR(result.upfront_cost_paise)}
                </p>
              </div>

              <div>
                <span className="text-xs font-semibold uppercase tracking-wider text-ink-subtle">
                  Monthly EMI Difference
                </span>
                <p className="mt-1 font-display text-3xl font-bold text-ink tabular-nums">
                  {formatINR(result.monthly_emi_difference_paise)}
                  <span className="text-sm font-normal text-ink-muted">/mo</span>
                </p>
                <p className="mt-1 text-xs text-ink-subtle tabular-nums">
                  {formatINR(result.current.emi_paise)} → {formatINR(result.alternative.emi_paise)}
                </p>
              </div>

              <div>
                <span className="text-xs font-semibold uppercase tracking-wider text-ink-subtle">
                  Fee Break-Even
                </span>
                <p className="mt-1 font-display text-3xl font-bold text-ink tabular-nums">
                  {result.break_even_month === null
                    ? 'None'
                    : result.break_even_month === 0
                      ? 'Immediate'
                      : `Month ${result.break_even_month}`}
                </p>
                <p className="mt-1 text-xs text-ink-subtle">
                  {result.break_even_month === null
                    ? 'Fees are not recovered within this tenure.'
                    : 'Month when cumulative payment savings cover fees.'}
                </p>
              </div>

              <div>
                <span className="text-xs font-semibold uppercase tracking-wider text-ink-subtle">
                  Alternative Outlay
                </span>
                <p className="mt-1 font-display text-2xl font-bold text-ink tabular-nums">
                  {formatINR(result.alternative_total_outlay_paise)}
                </p>
                <Badge tone={isUnfavorable ? 'critical' : 'leaf'} className="mt-1">
                  {isUnfavorable ? 'Net Cost Increase' : 'Net Savings'}
                </Badge>
              </div>
            </div>
          </section>

          {/* Amortization Chart */}
          <section className="space-y-3">
            <div>
              <h2 className="font-display text-base font-bold text-ink">
                Remaining Principal Over {result.tenure_months} Months
              </h2>
              <p className="text-xs text-ink-subtle">
                Identical principal and tenure with end-of-month payments.
              </p>
            </div>
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={chartData} margin={{ top: 8, right: 16, left: 4, bottom: 8 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E6DC" />
                  <XAxis dataKey="month" tick={{ fontSize: 11, fill: '#52605B' }} />
                  <YAxis
                    tick={{ fontSize: 11, fill: '#52605B' }}
                    tickFormatter={(v) => formatCompactINR(Number(v))}
                  />
                  <Tooltip formatter={(value) => formatINR(Number(value) * 100)} />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Line
                    type="monotone"
                    dataKey="Current Balance (₹)"
                    stroke="#B86D29"
                    strokeWidth={2}
                    dot={false}
                  />
                  <Line
                    type="monotone"
                    dataKey="Alternative Balance (₹)"
                    stroke="#123D32"
                    strokeWidth={2}
                    dot={false}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </section>

          {/* Expandable Schedule + Assumptions */}
          <section className="border-t border-border pt-6 space-y-4">
            <Disclosure label={`View full ${result.tenure_months}-month amortization schedule`}>
              <div className="space-y-3">
                <div className="flex rounded-xl border border-border bg-surface p-1 text-xs w-fit">
                  <button
                    type="button"
                    onClick={() => setScheduleTab('alternative')}
                    className={`rounded-lg px-3 py-1 font-medium ${
                      scheduleTab === 'alternative' ? 'bg-pine text-white' : 'text-ink-muted'
                    }`}
                  >
                    Alternative ({result.alternative.annual_rate_pct}%)
                  </button>
                  <button
                    type="button"
                    onClick={() => setScheduleTab('current')}
                    className={`rounded-lg px-3 py-1 font-medium ${
                      scheduleTab === 'current' ? 'bg-pine text-white' : 'text-ink-muted'
                    }`}
                  >
                    Current ({result.current.annual_rate_pct}%)
                  </button>
                </div>

                <div className="overflow-x-auto border-y border-border">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-border text-ink-subtle">
                        <th className="py-2 pr-4 font-medium">Month</th>
                        <th className="py-2 pr-4 font-medium text-right">Opening</th>
                        <th className="py-2 pr-4 font-medium text-right">Payment</th>
                        <th className="py-2 pr-4 font-medium text-right">Interest</th>
                        <th className="py-2 pr-4 font-medium text-right">Principal</th>
                        <th className="py-2 font-medium text-right">Closing</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border tabular-nums">
                      {activeSchedule.map((row) => (
                        <tr key={row.month}>
                          <td className="py-2 pr-4 font-medium text-ink">Month {row.month}</td>
                          <td className="py-2 pr-4 text-right">
                            {formatINR(row.opening_balance_paise, true)}
                          </td>
                          <td className="py-2 pr-4 text-right">
                            {formatINR(row.payment_paise, true)}
                          </td>
                          <td className="py-2 pr-4 text-right text-warning">
                            {formatINR(row.interest_paise, true)}
                          </td>
                          <td className="py-2 pr-4 text-right text-pine">
                            {formatINR(row.principal_paise, true)}
                          </td>
                          <td className="py-2 text-right font-semibold">
                            {formatINR(row.closing_balance_paise, true)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </Disclosure>

            <Disclosure label="View calculator assumptions">
              <ul className="rounded-xl bg-surface border border-border p-4 list-disc pl-8 space-y-1 text-xs text-ink-muted">
                {result.assumptions.map((a, i) => (
                  <li key={i}>{a}</li>
                ))}
              </ul>
            </Disclosure>
          </section>
        </>
      )}
    </div>
  );
}
