import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  CheckCircle2,
  FlaskConical,
  Info,
  Play,
} from 'lucide-react';
import { api, ApiError } from '../api/client';
import { useWorkspace } from '../context/WorkspaceContext';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Disclosure } from '../components/ui/Disclosure';
import { ProvenanceBanner } from '../components/ui/ProvenanceBanner';
import { ReportDownloadButton } from '../components/ui/ReportDownloadButton';
import { RupeeInput } from '../components/ui/RupeeInput';
import { EmptyState, ErrorBanner, LoadingSkeleton } from '../components/ui/StateViews';
import {
  formatDate,
  formatINR,
  formatPercent,
  paiseToRupeesInput,
  parseRupeesToPaise,
  strategyLabel,
} from '../lib/format';
import type {
  Comparison,
  FieldError,
  StrategyName,
  UtilizationSimulation,
} from '../types/api';

const STRATEGY_OBJECTIVES: Record<StrategyName, string> = {
  obligations_first: 'Keep cash after required payments',
  debt_avalanche: 'Pay the highest known rate first',
  debt_snowball: 'Clear the smallest balance first',
  utilization_optimizer: 'Reduce the highest individual usage',
};

function Usage({ label, value, ceiling }: { label: string; value: number | null; ceiling: number }) {
  return (
    <span>
      <span className="strategy-label">{label}</span>
      {formatPercent(value, 2)}
      {value !== null && (
        <span className="block mt-1.5 h-1.5 bg-pine/10" aria-hidden="true">
          <span className="block h-full bg-pine" style={{ width: `${100 * value / ceiling}%` }} />
        </span>
      )}
    </span>
  );
}

export function RepaymentLabPage() {
  const { activeProfile, activeSnapshot, loadingSnapshots, setCopilotContext } = useWorkspace();

  const [budgetRupees, setBudgetRupees] = useState('');
  const [horizonDays, setHorizonDays] = useState('30');
  const [comparison, setComparison] = useState<Comparison | null>(null);
  const [selectedStrategy, setSelectedStrategy] = useState<StrategyName>('utilization_optimizer');
  const [loadingCompare, setLoadingCompare] = useState(false);
  const [compareError, setCompareError] = useState<string | null>(null);
  const [compareNetworkError, setCompareNetworkError] = useState(false);
  const [compareFields, setCompareFields] = useState<FieldError[]>([]);

  // Custom simulation state
  const [customInputs, setCustomInputs] = useState<Record<string, string>>({});
  const [simulation, setSimulation] = useState<UtilizationSimulation | null>(null);
  const [loadingSim, setLoadingSim] = useState(false);
  const [simError, setSimError] = useState<string | null>(null);
  const [simNetworkError, setSimNetworkError] = useState(false);
  const [simFields, setSimFields] = useState<FieldError[]>([]);

  const compareAbortRef = useRef<AbortController | null>(null);
  const simAbortRef = useRef<AbortController | null>(null);

  const openRevolvingAccounts = useMemo(
    () =>
      (activeSnapshot?.accounts ?? []).filter(
        (a) =>
          (a.account_type === 'credit_card' || a.account_type === 'credit_line') &&
          a.account_status === 'open'
      ),
    [activeSnapshot]
  );

  const accountLookup = useMemo(() => {
    return new Map(activeSnapshot?.accounts.map((a) => [a.account_key, a.lender_alias]));
  }, [activeSnapshot]);

  const runComparison = useCallback(
    async (profileId: number, snapshotId: number, budgetPaise: number | null, days: number) => {
      compareAbortRef.current?.abort();
      const controller = new AbortController();
      compareAbortRef.current = controller;

      setLoadingCompare(true);
      setCompareError(null);
      setCompareNetworkError(false);
      setCompareFields([]);
      try {
        const res = await api.compareRepaymentPlans(
          profileId,
          { budget_paise: budgetPaise, horizon_days: days },
          snapshotId,
          controller.signal
        );
        setComparison(res);
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        if (err instanceof ApiError) {
          setCompareError(err.message);
          setCompareNetworkError(err.code === 'network_error');
          setCompareFields(err.fields);
        } else {
          setCompareError('Unable to compare repayment strategies.');
        }
      } finally {
        if (!controller.signal.aborted) setLoadingCompare(false);
      }
    },
    []
  );

  useEffect(() => {
    compareAbortRef.current?.abort();
    simAbortRef.current?.abort();
    setLoadingCompare(false);
    setLoadingSim(false);
    setComparison(null);
    setSimulation(null);
    setCompareError(null);
    setCompareNetworkError(false);
    setSimError(null);
    setSimNetworkError(false);
    setCompareFields([]);
    setSimFields([]);

    if (!activeProfile || !activeSnapshot) {
      setBudgetRupees('');
      setCustomInputs({});
      return;
    }

    const initialBudget = activeSnapshot.monthly_repayment_budget_paise;
    setBudgetRupees(
      initialBudget !== null && initialBudget !== undefined
        ? paiseToRupeesInput(initialBudget)
        : ''
    );
    setHorizonDays('30');

    setCustomInputs({});

    if (initialBudget !== null && initialBudget !== undefined) {
      void runComparison(activeProfile.id, activeSnapshot.id, initialBudget, 30);
    }

    return () => {
      compareAbortRef.current?.abort();
      simAbortRef.current?.abort();
    };
  }, [activeProfile, activeSnapshot, runComparison]);

  function handleCompareSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!activeProfile || !activeSnapshot) return;
    const budgetPaise = budgetRupees.trim() ? parseRupeesToPaise(budgetRupees) : null;
    if (budgetPaise === null) {
      setCompareError('Enter a valid monthly budget in rupees to compare strategies.');
      return;
    }
    const days = Number(horizonDays);
    if (!Number.isInteger(days) || days < 1 || days > 365) {
      setCompareError('Horizon days must be a whole number between 1 and 365.');
      return;
    }
    void runComparison(activeProfile.id, activeSnapshot.id, budgetPaise, days);
  }

  async function handleCustomSimulate(e: React.FormEvent) {
    e.preventDefault();
    if (!activeProfile || !activeSnapshot) return;
    setSimError(null);
    setSimNetworkError(false);
    setSimFields([]);

    const repaymentsPaise: Record<string, number> = {};
    if (needsComparison) {
      setSimError('Apply your budget and days with Compare Strategies first.');
      return;
    }
    for (const acc of openRevolvingAccounts) {
      const raw = customInputs[acc.account_key] ?? '0';
      const paise = raw.trim() === '' ? 0 : parseRupeesToPaise(raw);
      if (paise === null) {
        setSimError(`Enter a valid rupee amount for ${acc.lender_alias} (${acc.account_key}).`);
        return;
      }
      if (paise > 0) {
        repaymentsPaise[acc.account_key] = paise;
      }
    }

    const budgetPaise = budgetRupees.trim() ? parseRupeesToPaise(budgetRupees) : null;

    simAbortRef.current?.abort();
    const controller = new AbortController();
    simAbortRef.current = controller;

    setLoadingSim(true);
    try {
      const res = await api.simulateUtilization(
        activeProfile.id,
        { repayments_paise: repaymentsPaise, budget_paise: budgetPaise, horizon_days: Number(horizonDays) },
        activeSnapshot.id,
        controller.signal
      );
      setSimulation(res);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      if (err instanceof ApiError) {
        setSimError(err.message);
        setSimNetworkError(err.code === 'network_error');
        setSimFields(err.fields);
      } else {
        setSimError('Unable to run custom repayment simulation.');
      }
    } finally {
      if (!controller.signal.aborted) setLoadingSim(false);
    }
  }

  const activeStrategy = useMemo(
    () =>
      comparison?.strategies.find((s) => s.strategy === selectedStrategy) ??
      comparison?.strategies[0] ??
      null,
    [comparison, selectedStrategy]
  );

  const ceiling = Math.max(100, ...(comparison?.strategies.map(
    (strategy) => strategy.after_utilization.maximum_percent ?? 0
  ) ?? []));
  const needsComparison = comparison
    ? comparison.budget_paise !== parseRupeesToPaise(budgetRupees) || comparison.horizon_days !== Number(horizonDays)
    : Boolean(budgetRupees.trim()) || Number(horizonDays) !== 30;

  function clearPreview() {
    simAbortRef.current?.abort();
    setLoadingSim(false);
    setSimulation(null);
    setSimError(null);
  }

  const liveCustomMap = useMemo(() => {
    const map: Record<string, number> = {};
    for (const acc of openRevolvingAccounts) {
      const raw = customInputs[acc.account_key] ?? '0';
      const parsed = raw.trim() === '' ? 0 : parseRupeesToPaise(raw);
      if (parsed !== null && parsed > 0) map[acc.account_key] = parsed;
    }
    return map;
  }, [openRevolvingAccounts, customInputs]);

  const liveCustomTotalPaise = useMemo(
    () => Object.values(liveCustomMap).reduce((a, b) => a + b, 0),
    [liveCustomMap]
  );

  useEffect(() => {
    setCopilotContext({
      selectedStrategy: comparison ? selectedStrategy : null,
      scenarioBudgetPaise: comparison?.budget_paise ?? null,
      scenarioHorizonDays: comparison?.horizon_days ?? 30,
      customRepaymentsPaise: simulation ? Object.fromEntries(
        simulation.balances.filter((b) => b.repayment_paise > 0).map((b) => [b.account_key, b.repayment_paise])
      ) : null,
    });
    return () => setCopilotContext({
      selectedStrategy: null, scenarioBudgetPaise: null, scenarioHorizonDays: 30, customRepaymentsPaise: null,
    });
  }, [comparison, selectedStrategy, simulation, setCopilotContext]);

  const liveRemainingDiscretionaryPaise =
    comparison !== null ? comparison.discretionary_capacity_paise - liveCustomTotalPaise : null;

  if (!activeProfile) {
    return (
      <EmptyState
        title="No active profile selected"
        description="Choose a profile or load a demo persona to use Repayment Lab."
        action={
          <Link to="/onboarding">
            <Button variant="accent">Go to Onboarding</Button>
          </Link>
        }
      />
    );
  }

  if (loadingSnapshots) {
    return <LoadingSkeleton rows={4} />;
  }

  if (!activeSnapshot) {
    return (
      <EmptyState
        title="No credit record available"
        description="Add a credit record before simulating repayment strategies."
        action={
          <Link to="/journey">
            <Button variant="accent">Add Credit Record</Button>
          </Link>
        }
      />
    );
  }

  return (
    <div className="space-y-8">
      <div className="page-heading flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-ink flex items-center gap-2.5">

            Repayment Lab
          </h1>
          <p className="mt-1 text-sm text-ink-muted">
            Use one budget for the entire period. Required payments come first.
          </p>
        </div>
        <ReportDownloadButton
          profileId={activeProfile.id}
          snapshotId={activeSnapshot.id}
          strategy={selectedStrategy}
          budgetPaise={comparison?.budget_paise ?? null}
          horizonDays={comparison?.horizon_days ?? 30}
          label="Download Strategy PDF"
        />
      </div>

      <ProvenanceBanner
        source={activeSnapshot.source}
        observationDate={activeSnapshot.observation_date}
        bureauName={activeSnapshot.bureau_name}
        bureauScore={activeSnapshot.bureau_score}
        scoreObservationDate={activeSnapshot.score_observation_date}
        isHypothetical
        hypotheticalNote="Hypothetical · Saved records stay unchanged"
      />

      <section className="space-y-5 border-b border-border pb-7">
        <form
          onSubmit={handleCompareSubmit}
          className="rounded-lg bg-surface p-4 sm:p-5 space-y-4"
        >
          <div className="flex flex-col gap-4 md:flex-row md:flex-wrap md:items-start">
            <div className="flex-1 min-w-[200px]">
              <RupeeInput
                id="lab-budget"
                label="Total budget"
                required
                value={budgetRupees}
                onChange={(value) => { clearPreview(); setBudgetRupees(value); }}
                placeholder="e.g. 18000"
                helperText={
                  activeSnapshot.monthly_repayment_budget_paise !== null &&
                  activeSnapshot.monthly_repayment_budget_paise !== undefined
                    ? `Recorded budget: ${formatINR(activeSnapshot.monthly_repayment_budget_paise)}`
                    : 'Enter a budget to compare strategies.'
                }
              />
            </div>

            <div className="shrink-0">
              <label htmlFor="lab-horizon" className="block text-xs font-medium text-ink mb-1">
                Period in days (1–365)
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  id="lab-horizon"
                  type="number"
                  min={1}
                  max={365}
                  value={horizonDays}
                  onChange={(e) => { clearPreview(); setHorizonDays(e.target.value); }}
                  className="w-20 rounded-xl border border-border-strong bg-surface px-3 py-2 text-sm text-ink tabular-nums focus:border-pine focus:outline-none focus:ring-2 focus:ring-pine/25"
                />
                {[30, 60, 90].map((d) => (
                  <button
                    key={d}
                    type="button"
                    aria-pressed={horizonDays === String(d)}
                    onClick={() => { clearPreview(); setHorizonDays(String(d)); }}
                    className={`rounded-lg border px-2.5 py-2 text-xs font-medium ${
                      horizonDays === String(d)
                        ? 'border-pine bg-pine text-white'
                        : 'border-border-strong bg-canvas text-ink-muted hover:text-ink'
                    }`}
                  >
                    {d}d
                  </button>
                ))}
              </div>
            </div>

            <div className="shrink-0">
              <Button
                type="submit"
                loading={loadingCompare}
                loadingLabel="Comparing..."
                className="w-full md:w-auto md:mt-5"
              >
                <Play className="h-4 w-4" aria-hidden="true" />
                Compare Strategies
              </Button>
            </div>
          </div>

          {needsComparison && !loadingCompare && (
            <p role="status" className="text-sm text-warning">Compare strategies to apply edits. Results, Copilot and the PDF use the last applied budget.</p>
          )}
          {compareError && (
            <ErrorBanner
              message={compareError}
              isNetworkError={compareNetworkError}
              fields={compareFields}
            />
          )}
        </form>

        {comparison && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <dl className="metrics grid grid-cols-2 sm:grid-cols-4 gap-4 flex-auto sm:flex-1 text-xs">
                <div>
                  <dt className="text-ink-subtle">{comparison.horizon_days}-day budget</dt>
                  <dd className="mt-0.5 font-display text-xl font-bold text-ink tabular-nums">
                    {formatINR(comparison.budget_paise)}
                  </dd>
                </div>
                <div>
                  <dt className="text-ink-subtle">Known obligations</dt>
                  <dd className="mt-0.5 font-display text-xl font-bold text-ink tabular-nums">
                    {formatINR(comparison.known_contractual_obligations_paise)}
                  </dd>
                </div>
                <div>
                  <dt className="text-ink-subtle">Available for extras</dt>
                  <dd className="mt-0.5 font-display text-xl font-bold text-pine tabular-nums">
                    {formatINR(comparison.discretionary_capacity_paise)}
                  </dd>
                </div>
                <div>
                  <dt className="text-ink-subtle">Funding gap</dt>
                  <dd
                    className={`mt-0.5 font-display text-xl font-bold tabular-nums ${
                      comparison.budget_shortfall_paise > 0 ? 'text-critical' : 'text-pine'
                    }`}
                  >
                    {formatINR(comparison.budget_shortfall_paise)}
                  </dd>
                </div>
              </dl>

              <Badge
                tone={
                  comparison.assessment === 'known_obligations_covered'
                    ? 'leaf'
                    : comparison.assessment === 'conditional'
                      ? 'warning'
                      : 'critical'
                }
              >
                {comparison.assessment === 'known_obligations_covered'
                  ? 'Obligations Covered'
                  : comparison.assessment === 'conditional'
                    ? 'Conditional Coverage'
                    : 'Funding Shortfall'}
              </Badge>
            </div>

            {comparison.budget_shortfall_paise > 0 ? (
              <div role="alert" className="border-l-4 border-critical bg-critical-soft px-4 py-3 text-sm text-critical">
                <strong>At least {formatINR(comparison.budget_shortfall_paise)} short. Extra payments are blocked.</strong>
                <p>{comparison.guidance}</p>
              </div>
            ) : <p className="text-xs text-ink-muted">{comparison.guidance}</p>}

            {(comparison.potentially_overlapping_keys.length > 0 ||
              comparison.obligation_data_issues.length > 0) && (
              <div className="rounded-xl border border-warning-border bg-warning-soft px-4 py-3 text-xs text-warning space-y-1">
                {comparison.potentially_overlapping_keys.length > 0 && (
                  <p className="flex items-start gap-1.5">
                    <AlertTriangle className="h-3.5 w-3.5 mt-0.5 shrink-0" aria-hidden="true" />
                    <span>
                      Potentially overlapping arrears and scheduled amounts on{' '}
                      <strong>{comparison.potentially_overlapping_keys.join(', ')}</strong>. Confirm
                      billed totals with lenders.
                    </span>
                  </p>
                )}
                {comparison.obligation_data_issues.map((issue, idx) => (
                  <p key={idx}>{issue}</p>
                ))}
              </div>
            )}
          </div>
        )}
      </section>

      {loadingCompare && !comparison && <LoadingSkeleton rows={4} />}

      {comparison && (
        <>

          <section aria-labelledby="strategies-heading" className="space-y-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 id="strategies-heading" className="text-xl font-bold">Compare four strategies</h2>
              <a href="#custom" className="text-sm font-semibold text-pine underline underline-offset-4">Test your own payments</a>
            </div>
            <p className="text-sm text-ink-muted">
              {activeStrategy?.before_utilization.aggregate_percent == null ? 'Usage is unavailable without reported open revolving limits.' : <>
              Before payment, overall usage was <strong>{formatPercent(activeStrategy?.before_utilization.aggregate_percent, 2)}</strong> across known limits.
              The highest single account was <strong>{formatPercent(activeStrategy?.before_utilization.maximum_percent, 2)}</strong>.
              </>}
            </p>
            <div className="divide-y divide-border border-y border-border">
              <div className="strategy-row strategy-header text-xs text-ink-muted" aria-hidden="true">
                <span>Select to see payments</span><span>Extra paid</span><span>Overall after</span>
                <span>Highest after</span><span>Est. saved / month</span>
              </div>
              {comparison.strategies.map((strat) => {
                const selected = activeStrategy?.strategy === strat.strategy;
                return (
                  <div key={strat.strategy} className={`strategy-row relative text-sm tabular-nums ${selected ? 'bg-leaf-soft' : 'hover:bg-pine-soft'}`}>
                    <div>
                      <h3 className="font-bold text-pine">
                        <button type="button" aria-pressed={selected} onClick={() => setSelectedStrategy(strat.strategy)}
                          className="after:absolute after:inset-0 text-left focus-visible:after:outline">
                          {strategyLabel(strat.strategy)}
                        </button>
                        {selected && <CheckCircle2 aria-hidden="true" className="ml-2 inline h-4 w-4" />}
                      </h3>
                      <p className="text-xs text-ink-muted">{STRATEGY_OBJECTIVES[strat.strategy]}{strat.conditional && ' · Conditional'}</p>
                    </div>
                    <span><span className="strategy-label">Extra paid</span>{formatINR(strat.discretionary_payment_paise)}</span>
                    <Usage label="Overall after" value={strat.after_utilization.aggregate_percent} ceiling={ceiling} />
                    <Usage label="Highest after" value={strat.after_utilization.maximum_percent} ceiling={ceiling} />
                    <strong><span className="strategy-label">Est. saved / month</span>{formatINR(strat.estimated_monthly_interest_reduction_paise, true)}</strong>
                  </div>
                );
              })}
            </div>
            <p className="text-xs text-ink-muted">{activeStrategy?.before_utilization.maximum_percent != null && `Bars use the same 0–${formatPercent(ceiling, 2)} scale. `}Estimated monthly interest reductions use known rates only.</p>
          </section>

          {activeStrategy && (
            <section className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-display text-lg font-bold text-ink">
                    Account Allocations · {strategyLabel(activeStrategy.strategy)}
                  </h2>
                  <p className="text-xs text-ink-muted">
                    Contractual minimums and overdue amounts are allocated first.
                  </p>
                </div>
                {activeStrategy.hypothetically_cleared_keys.length > 0 && (
                  <Badge tone="leaf">
                    <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                    Cleared: {activeStrategy.hypothetically_cleared_keys.join(', ')}
                  </Badge>
                )}
              </div>

              {activeStrategy.limitations.length > 0 && (
                <div className="rounded-xl border border-warning-border bg-warning-soft p-3 text-xs text-warning space-y-1">
                  {activeStrategy.limitations.map((lim, i) => (
                    <p key={i}>{lim}</p>
                  ))}
                </div>
              )}

              <div className="overflow-x-auto border-y border-border">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-border text-ink-subtle">
                      <th className="py-2.5 pr-4 font-medium">Account</th>
                      <th className="py-2.5 pr-4 font-medium text-right">Before</th>
                      <th className="py-2.5 pr-4 font-medium text-right">Due</th>
                      <th className="py-2.5 pr-4 font-medium text-right">Required paid</th>
                      <th className="py-2.5 pr-4 font-medium text-right">Extra Paid</th>
                      <th className="py-2.5 pr-4 font-medium text-right">After</th>
                      <th className="py-2.5 font-medium text-right">Est. saved/mo</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {activeStrategy.allocations.map((al) => {
                      const info = accountLookup.get(al.account_key);
                      return (
                        <tr key={al.account_key}>
                          <td className="py-3 pr-4">
                            <p className="font-semibold text-ink">
                              {info ?? al.account_key}
                            </p>
                            <p className="text-xs text-ink-subtle">
                              {al.account_key}
                              {al.next_payment_due_date
                                ? ` · Due ${formatDate(al.next_payment_due_date)}`
                                : ''}
                            </p>
                          </td>
                          <td className="py-3 pr-4 text-right tabular-nums text-ink">
                            {formatINR(al.before_balance_paise)}
                          </td>
                          <td className="py-3 pr-4 text-right tabular-nums">
                            <p className="text-ink">{formatINR(al.known_obligation_paise)}</p>
                            {al.remaining_known_obligation_paise > 0 && (
                              <p className="text-[11px] text-critical">
                                Unpaid: {formatINR(al.remaining_known_obligation_paise)}
                              </p>
                            )}
                          </td>
                          <td className="py-3 pr-4 text-right tabular-nums text-ink">
                            {formatINR(al.contractual_payment_paise)}
                          </td>
                          <td className="py-3 pr-4 text-right tabular-nums font-semibold text-pine">
                            {formatINR(al.discretionary_payment_paise)}
                          </td>
                          <td className="py-3 pr-4 text-right tabular-nums font-semibold text-ink">
                            {formatINR(al.after_balance_paise)}
                            {activeStrategy.after_utilization.individual_percent[al.account_key] != null && (
                              <p className="text-xs font-normal text-ink-muted">
                                {formatPercent(activeStrategy.before_utilization.individual_percent[al.account_key])} → {formatPercent(activeStrategy.after_utilization.individual_percent[al.account_key])}
                              </p>
                            )}
                          </td>
                          <td className="py-3 text-right tabular-nums text-ink">
                            {al.monthly_interest_reduction_paise !== null
                              ? formatINR(al.monthly_interest_reduction_paise, true)
                              : 'N/A'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <Disclosure label="View comparison assumptions & calculation basis">
                <ul className="rounded-xl bg-surface border border-border p-4 list-disc pl-8 space-y-1 text-xs text-ink-muted">
                  {comparison.assumptions.map((a, idx) => (
                    <li key={idx}>{a}</li>
                  ))}
                </ul>
              </Disclosure>
            </section>
          )}
        </>
      )}

      <section id="custom" className="border-t border-border pt-6 space-y-4">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-baseline sm:justify-between">
          <div>
            <h2 className="font-display text-lg font-bold text-ink flex items-center gap-2">
              <FlaskConical className="h-5 w-5 text-pine" aria-hidden="true" />
              Test Your Own Extra Payments
            </h2>
            <p className="text-xs text-ink-muted">
              Only extra payments reduce the preview balances. Required amounts stay in reserve.
            </p>
          </div>
          {liveRemainingDiscretionaryPaise !== null && (
            <span
              className={`text-xs font-medium tabular-nums ${
                liveRemainingDiscretionaryPaise < 0 ? 'text-critical' : 'text-pine'
              }`}
            >
              Remaining for extras: {formatINR(liveRemainingDiscretionaryPaise)}
            </span>
          )}
        </div>

        {openRevolvingAccounts.length === 0 ? (
          <p className="text-sm text-ink-muted">
            This credit record has no open revolving accounts eligible for custom extra payments.
          </p>
        ) : (
          <form
            onSubmit={handleCustomSimulate}
            className="rounded-lg bg-surface p-4 sm:p-5 space-y-4"
          >
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              {openRevolvingAccounts.map((acc) => (
                <RupeeInput
                  key={acc.account_key}
                  id={`custom-${acc.account_key}`}
                  label={`${acc.lender_alias} (${acc.account_key})`}
                  value={customInputs[acc.account_key] ?? ''}
                  onChange={(val) => {
                    clearPreview();
                    setCustomInputs((prev) => ({ ...prev, [acc.account_key]: val }));
                  }}
                  helperText={`Balance: ${formatINR(acc.outstanding_balance_paise)}`}
                />
              ))}
            </div>

            {simError && (
              <ErrorBanner
                message={simError}
                isNetworkError={simNetworkError}
                fields={simFields}
              />
            )}

            {comparison?.budget_shortfall_paise ? (
              <p className="text-sm font-semibold text-critical">Cover the {formatINR(comparison.budget_shortfall_paise)} gap before adding extra payments.</p>
            ) : null}
            <div className="flex justify-end">
              <Button
                type="submit"
                variant="accent"
                disabled={loadingCompare || needsComparison || Boolean(comparison?.budget_shortfall_paise)}
                loading={loadingSim}
                loadingLabel="Simulating..."
              >
                Run Custom Simulation
              </Button>
            </div>
          </form>
        )}

        {simulation && (
          <div aria-live="polite" className="space-y-4 border-t border-border pt-4">
            <h3 className="font-bold text-pine">Custom preview · {horizonDays} days</h3>
            <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4 text-xs">
              <div>
                <dt className="text-ink-subtle">Contractual Reserve</dt>
                <dd className="font-semibold text-ink tabular-nums mt-0.5">
                  {formatINR(simulation.known_contractual_reserve_paise)}
                </dd>
              </div>
              <div>
                <dt className="text-ink-subtle">Custom Extra Total</dt>
                <dd className="font-semibold text-pine tabular-nums mt-0.5">
                  {formatINR(simulation.total_custom_repayment_paise)}
                </dd>
              </div>
              <div>
                <dt className="text-ink-subtle">Aggregate Utilization</dt>
                <dd className="font-semibold text-ink tabular-nums mt-0.5">
                  {formatPercent(simulation.before_utilization.aggregate_percent)} →{' '}
                  {formatPercent(simulation.after_utilization.aggregate_percent)}
                </dd>
              </div>
              <div>
                <dt className="text-ink-subtle">Est. saved/mo</dt>
                <dd className="font-semibold text-pine tabular-nums mt-0.5">
                  {simulation.monthly_interest_reduction_paise !== null
                    ? formatINR(simulation.monthly_interest_reduction_paise, true)
                    : 'N/A'}
                </dd>
              </div>
            </dl>

            <div className="overflow-x-auto border-y border-border">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-border text-ink-subtle">
                    <th className="py-2 pr-4 font-medium">Account</th>
                    <th className="py-2 pr-4 font-medium text-right">Before</th>
                    <th className="py-2 pr-4 font-medium text-right">Extra Payment</th>
                    <th className="py-2 pr-4 font-medium text-right">After</th>
                    <th className="py-2 font-medium text-right">Est. saved/mo</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {simulation.balances.map((b) => (
                    <tr key={b.account_key}>
                      <td className="py-2 pr-4 font-medium text-ink">
                        {accountLookup.get(b.account_key) ?? b.account_key}
                      </td>
                      <td className="py-2 pr-4 text-right tabular-nums">
                        {formatINR(b.before_balance_paise)}
                      </td>
                      <td className="py-2 pr-4 text-right tabular-nums text-pine font-semibold">
                        {formatINR(b.repayment_paise)}
                      </td>
                      <td className="py-2 pr-4 text-right tabular-nums font-semibold">
                        {formatINR(b.after_balance_paise)}
                      </td>
                      <td className="py-2 text-right tabular-nums">
                        {b.monthly_interest_reduction_paise !== null
                          ? formatINR(b.monthly_interest_reduction_paise, true)
                          : 'N/A'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <p className="text-[11px] text-ink-subtle flex items-start gap-1.5">
              <Info className="h-3.5 w-3.5 mt-0.5 shrink-0" aria-hidden="true" />
              <span>{simulation.limitations.join(' ')}</span>
            </p>
          </div>
        )}
      </section>
    </div>
  );
}
