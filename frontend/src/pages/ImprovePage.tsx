import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  CalendarClock,
  CheckCircle2,
  Circle,
  ExternalLink,
  ShieldAlert,
  SlidersHorizontal,
} from 'lucide-react';
import { api, ApiError } from '../api/client';
import { useWorkspace } from '../context/WorkspaceContext';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Disclosure } from '../components/ui/Disclosure';
import { ProvenanceBanner } from '../components/ui/ProvenanceBanner';
import { ReportDownloadButton } from '../components/ui/ReportDownloadButton';
import { EmptyState, ErrorBanner, LoadingSkeleton } from '../components/ui/StateViews';
import { formatDate, formatDateTime, formatINR, strategyLabel } from '../lib/format';
import type { ActionItem, ActionPlan, Roadmap, StrategyName } from '../types/api';

const STRATEGIES: { value: StrategyName | ''; label: string }[] = [
  { value: '', label: 'Baseline (no extra repayment strategy)' },
  { value: 'utilization_optimizer', label: 'Utilization Optimizer' },
  { value: 'debt_avalanche', label: 'Debt Avalanche' },
  { value: 'debt_snowball', label: 'Debt Snowball' },
  { value: 'obligations_first', label: 'Obligations First' },
];

function urgencyMeta(priority: number): { label: string; tone: 'critical' | 'warning' | 'neutral'; group: string } {
  if (priority <= 2) {
    return { label: 'Urgent', tone: 'critical', group: 'Immediate attention' };
  }
  if (priority <= 5) {
    return { label: 'Important', tone: 'warning', group: 'Balances & applications' };
  }
  return { label: 'Ongoing', tone: 'neutral', group: 'Records & habits' };
}

export function ImprovePage() {
  const { activeProfile, activeSnapshot, loadingSnapshots, dataVersion, bumpDataVersion, setCopilotContext } =
    useWorkspace();

  const [actionPlan, setActionPlan] = useState<ActionPlan | null>(null);
  const [roadmap, setRoadmap] = useState<Roadmap | null>(null);
  const [selectedStrategy, setSelectedStrategy] = useState<StrategyName | ''>(
    'utilization_optimizer'
  );
  useEffect(() => {
    setCopilotContext({ selectedStrategy: roadmap?.selected_strategy ?? null });
    return () => setCopilotContext({ selectedStrategy: null });
  }, [roadmap, setCopilotContext]);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isNetworkError, setIsNetworkError] = useState(false);
  const [togglingKey, setTogglingKey] = useState<string | null>(null);

  useEffect(() => {
    if (!activeProfile || !activeSnapshot) {
      setActionPlan(null);
      setRoadmap(null);
      return;
    }

    const controller = new AbortController();
    setLoading(true);
    setError(null);
    setIsNetworkError(false);

    const hasBudget =
      activeSnapshot.monthly_repayment_budget_paise !== null &&
      activeSnapshot.monthly_repayment_budget_paise !== undefined;
    const strategyParam = hasBudget && selectedStrategy !== '' ? selectedStrategy : undefined;

    Promise.all([
      api.getActions(activeProfile.id, activeSnapshot.id, controller.signal),
      api.getRoadmap(
        activeProfile.id,
        { snapshot_id: activeSnapshot.id, strategy: strategyParam },
        controller.signal
      ),
    ])
      .then(([plan, rm]) => {
        setActionPlan(plan);
        setRoadmap(rm);
      })
      .catch((err) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        if (err instanceof ApiError) {
          setError(err.message);
          setIsNetworkError(err.code === 'network_error');
        } else {
          setError('Unable to load your improvement plan.');
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [activeProfile, activeSnapshot, selectedStrategy, dataVersion]);

  async function handleToggle(actionKey: string, currentStatus: 'pending' | 'user_completed') {
    if (!activeProfile || !activeSnapshot) return;
    setTogglingKey(actionKey);
    setError(null);
    try {
      await api.updateActionStatus(
        activeProfile.id,
        actionKey,
        currentStatus === 'pending' ? 'user_completed' : 'pending',
        activeSnapshot.id
      );
      bumpDataVersion();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to update action status.');
    } finally {
      setTogglingKey(null);
    }
  }

  const groupedActions = useMemo(() => {
    const groups: { title: string; items: ActionItem[] }[] = [];
    const seen = new Map<string, ActionItem[]>();
    for (const action of actionPlan?.actions ?? []) {
      const { group } = urgencyMeta(action.priority);
      let arr = seen.get(group);
      if (!arr) {
        arr = [];
        seen.set(group, arr);
        groups.push({ title: group, items: arr });
      }
      arr.push(action);
    }
    return groups;
  }, [actionPlan]);

  if (!activeProfile) {
    return (
      <EmptyState
        title="No active profile selected"
        description="Select a profile or load a demo persona to view your action plan and 90-day roadmap."
        action={
          <Link to="/onboarding">
            <Button variant="accent">Go to Onboarding</Button>
          </Link>
        }
      />
    );
  }

  if (loadingSnapshots || loading) {
    return <LoadingSkeleton rows={3} />;
  }

  if (error) {
    return <ErrorBanner message={error} isNetworkError={isNetworkError} onRetry={bumpDataVersion} />;
  }

  if (!activeSnapshot || !actionPlan) {
    return (
      <EmptyState
        title="No credit record available"
        description="Add a credit record to generate your personalized plan."
        action={
          <Link to="/journey">
            <Button variant="accent">Add Credit Record</Button>
          </Link>
        }
      />
    );
  }

  const totalActions = actionPlan.actions.length;
  const completedCount = actionPlan.actions.filter((a) => a.status === 'user_completed').length;
  const progressPct = totalActions > 0 ? Math.round((completedCount / totalActions) * 100) : 0;

  return (
    <div className="space-y-8">
      {/* Header + Primary Action */}
      <div className="page-heading flex flex-col gap-3 xl:flex-row xl:items-end xl:justify-between">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-ink">My Plan</h1>
          <p className="mt-1 text-sm text-ink-muted">
            Prioritized steps ordered by urgency, paired with a 90-day review timeline.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <ReportDownloadButton
            profileId={activeProfile.id}
            snapshotId={activeSnapshot.id}
            strategy={selectedStrategy === '' ? null : selectedStrategy}
          />
          <Link to="/repayment-lab">
            <Button variant="primary" size="md">
              <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
              Simulate in Repayment Lab
            </Button>
          </Link>
        </div>
      </div>

      <ProvenanceBanner
        source={activeSnapshot.source}
        observationDate={activeSnapshot.observation_date}
        bureauName={activeSnapshot.bureau_name}
        bureauScore={activeSnapshot.bureau_score}
        scoreObservationDate={activeSnapshot.score_observation_date}
      />

      {/* Completion Progress + Shared Capacity Strip */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-12 border-b border-border pb-6">
        <div className="lg:col-span-5 space-y-2">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-ink-subtle">
              Self-reported
            </span>
            <span className="text-xs font-semibold text-pine tabular-nums">
              {completedCount} of {totalActions} complete ({progressPct}%)
            </span>
          </div>
          <div className="h-2.5 w-full rounded-full bg-border overflow-hidden">
            <div
              className="h-full rounded-full bg-pine transition-all duration-300"
              style={{ width: `${progressPct}%` }}
            />
          </div>
          <p className="text-[11px] text-ink-subtle">
            Completion is self-reported and remains separate from verified lender statements.
          </p>
        </div>

        <div className="lg:col-span-7 lg:border-l lg:border-border lg:pl-6 space-y-2">
          <dl className="metrics grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs">
            <div>
              <dt className="text-ink-subtle">Monthly Budget</dt>
              <dd className="mt-0.5 font-display text-base font-bold text-ink tabular-nums">
                {formatINR(actionPlan.capacity.monthly_budget_paise)}
              </dd>
            </div>
            <div>
              <dt className="text-ink-subtle">Contractual Min</dt>
              <dd className="mt-0.5 font-display text-base font-bold text-ink tabular-nums">
                {formatINR(actionPlan.capacity.contractual_lower_bound_paise ?? 0)}
              </dd>
            </div>
            <div>
              <dt className="text-ink-subtle">With usage targets</dt>
              <dd className="mt-0.5 font-display text-base font-bold text-ink tabular-nums">
                {formatINR(actionPlan.capacity.with_targets_lower_bound_paise ?? 0)}
              </dd>
            </div>
            <div>
              <dt className="text-ink-subtle">Shortfall</dt>
              <dd
                className={`mt-0.5 font-display text-base font-bold tabular-nums ${
                  (actionPlan.capacity.contractual_shortfall_at_least_paise ?? 0) > 0
                    ? 'text-critical'
                    : 'text-pine'
                }`}
              >
                {actionPlan.capacity.contractual_shortfall_at_least_paise !== null &&
                actionPlan.capacity.contractual_shortfall_at_least_paise !== undefined
                  ? formatINR(actionPlan.capacity.contractual_shortfall_at_least_paise)
                  : 'No budget'}
              </dd>
            </div>
          </dl>
          {actionPlan.capacity.basis && (
            <p className="text-[11px] text-ink-muted flex items-start gap-1.5">
              <ShieldAlert className="h-3.5 w-3.5 mt-0.5 shrink-0 text-warning" aria-hidden="true" />
              <span>{actionPlan.capacity.basis}</span>
            </p>
          )}
        </div>
      </section>

      {/* Grouped Actions */}
      <section aria-labelledby="actions-heading" className="space-y-6">
        <h2 id="actions-heading" className="font-display text-lg font-bold text-ink">
          Payment priorities and follow-up
        </h2>

        {groupedActions.map((group) => (
          <div key={group.title} className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-ink-subtle">
              {group.title}
            </h3>
            <div className="divide-y divide-border border-y border-border">
              {group.items.map((action) => {
                const isDone = action.status === 'user_completed';
                const urgency = urgencyMeta(action.priority);
                return (
                  <article key={action.action_key} className="py-4">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div className="space-y-1.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge tone={isDone ? 'leaf' : urgency.tone}>
                            {isDone ? 'Self-reported complete' : urgency.label}
                          </Badge>
                          <span className="text-xs text-ink-subtle">{action.timeframe}</span>
                          {action.target_amount_paise !== null && (
                            <span className="text-xs font-semibold text-pine tabular-nums">
                              · Target {formatINR(action.target_amount_paise)}
                            </span>
                          )}
                        </div>

                        <h4
                          className={`font-display text-base font-bold ${
                            isDone ? 'text-ink-muted line-through' : 'text-ink'
                          }`}
                        >
                          {action.title}
                        </h4>
                        {action.category === 'upcoming' && (
                          <ul className="flex flex-wrap gap-x-4 text-sm font-medium text-pine">
                            {activeSnapshot.accounts.filter((a) => action.affected_account_keys.includes(a.account_key))
                              .map((a) => <li key={a.account_key}>{a.lender_alias} · {formatDate(a.next_payment_due_date)}</li>)}
                          </ul>
                        )}
                        <p className="text-sm text-ink-muted">{action.suggested_action}</p>

                        <Disclosure label="Why this matters & evidence" className="pt-1">
                          <div className="rounded-xl bg-surface border border-border p-3.5 text-xs text-ink-muted space-y-1.5">
                            <p className="text-ink">{action.explanation}</p>
                            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-ink-subtle">
                              <span>Financially verified: No (self-reported only)</span>
                              {action.completed_at && (
                                <span>Marked complete: {formatDateTime(action.completed_at)}</span>
                              )}
                              {action.affected_account_keys.length > 0 && (
                                <span>Accounts: {action.affected_account_keys.join(', ')}</span>
                              )}
                              <a
                                href={action.research_reference}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 text-pine hover:underline"
                              >
                                Source guidance
                                <ExternalLink className="h-3 w-3" aria-hidden="true" />
                              </a>
                            </div>
                          </div>
                        </Disclosure>
                      </div>

                      <div className="shrink-0 pt-1">
                        <Button
                          variant={isDone ? 'secondary' : 'accent'}
                          size="sm"
                          loading={togglingKey === action.action_key}
                          onClick={() => handleToggle(action.action_key, action.status)}
                        >
                          {isDone ? (
                            <>
                              <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                              Completed
                            </>
                          ) : (
                            <>
                              <Circle className="h-4 w-4" aria-hidden="true" />
                              Mark Completed
                            </>
                          )}
                        </Button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
        ))}
      </section>

      {/* 90-Day Roadmap Timeline */}
      <section aria-labelledby="roadmap-heading" className="border-t border-border pt-8 space-y-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 id="roadmap-heading" className="font-display text-lg font-bold text-ink flex items-center gap-2">
              <CalendarClock className="h-5 w-5 text-pine" aria-hidden="true" />
              90-day roadmap
            </h2>
            <p className="text-xs text-ink-muted">
              Use statements to verify payments at each review.
            </p>
          </div>

          <label className="text-xs text-ink-muted flex items-center gap-2">
            <span>Compare with</span>
            <select
              value={
                activeSnapshot.monthly_repayment_budget_paise !== null &&
                activeSnapshot.monthly_repayment_budget_paise !== undefined
                  ? selectedStrategy
                  : ''
              }
              disabled={
                activeSnapshot.monthly_repayment_budget_paise === null ||
                activeSnapshot.monthly_repayment_budget_paise === undefined
              }
              onChange={(e) => setSelectedStrategy(e.target.value as StrategyName | '')}
              className="rounded-xl border border-border-strong bg-surface px-3 py-1.5 text-xs font-medium text-ink focus:border-pine focus:outline-none disabled:opacity-50"
            >
              {STRATEGIES.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </select>
          </label>
        </div>

        {roadmap?.selected_strategy && (
          <p className="text-xs text-pine font-medium">
            Comparing against hypothetical strategy:{' '}
            <strong>{strategyLabel(roadmap.selected_strategy)}</strong>
          </p>
        )}

        <ol className="relative border-l-2 border-pine/25 ml-3 space-y-8">
          {roadmap?.milestones.map((m) => (
            <li key={m.day} className="pl-6 relative">
              <span
                className="absolute -left-[9px] top-1 h-4 w-4 rounded-full border-2 border-pine bg-leaf"
                aria-hidden="true"
              />
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="font-display text-sm font-bold text-pine uppercase tracking-wider tabular-nums">
                  Day {m.day} Milestone
                </span>
                <span className="text-xs text-ink-subtle">Review by {formatDate(m.review_date)}</span>
              </div>

              <h3 className="mt-1 font-display text-base font-bold text-ink">{m.target}</h3>

              <ul className="mt-2 list-disc pl-4 space-y-1 text-sm text-ink-muted">
                {m.suggested_actions.map((item, idx) => (
                  <li key={idx}>{item}</li>
                ))}
              </ul>

              <div className="mt-2.5 text-xs text-ink-subtle space-y-0.5">
                <p>
                  <strong className="text-ink font-medium">Checkpoint:</strong> {m.review_checkpoint}
                </p>
                <p>
                  <strong className="text-ink font-medium">Depends on:</strong> {m.depends_on.join(' · ')}
                </p>
              </div>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
