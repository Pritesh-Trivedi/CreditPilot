import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  Circle,
  CreditCard,
  Info,
  ShieldCheck,
  SlidersHorizontal,
} from 'lucide-react';
import { api, ApiError } from '../api/client';
import { useWorkspace } from '../context/WorkspaceContext';
import { Badge, toneForFactorStatus } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { ProvenanceBanner } from '../components/ui/ProvenanceBanner';
import { EmptyState, ErrorBanner, LoadingSkeleton } from '../components/ui/StateViews';
import { formatDate, formatINR, formatPercent, humanizeKey } from '../lib/format';
import type { ActionPlan, Analysis, Roadmap } from '../types/api';

const FACTOR_LABELS: { key: string; label: string }[] = [
  { key: 'payment_history', label: 'Payment History' },
  { key: 'credit_utilization', label: 'Credit Utilization' },
  { key: 'credit_age', label: 'Credit Age' },
  { key: 'credit_enquiries', label: 'Credit Enquiries' },
  { key: 'credit_mix', label: 'Credit Mix' },
  { key: 'data_completeness', label: 'Data Completeness' },
];

function BureauScoreGauge({
  score,
  bureauName,
  scoreDate,
}: {
  score: number | null | undefined;
  bureauName?: string | null;
  scoreDate?: string | null;
}) {
  const min = 300;
  const max = 900;
  const hasScore = score !== null && score !== undefined;
  const clamped = hasScore ? Math.min(max, Math.max(min, score)) : min;
  const ratio = hasScore ? (clamped - min) / (max - min) : 0;

  // Semi-circle arc (radius 76, center 96, 92)
  const radius = 76;
  const circumference = Math.PI * radius;
  const dashOffset = circumference * (1 - ratio);

  return (
    <div className="flex flex-col items-center sm:items-start">
      <div className="flex items-center gap-2">
        <span className="text-xs font-semibold uppercase tracking-wider text-ink-subtle">
          Reported Bureau Score
        </span>
        {bureauName && <Badge tone="neutral">{bureauName}</Badge>}
      </div>

      <div className="relative mt-3 w-48 h-28 flex items-end justify-center">
        <svg viewBox="0 0 192 108" className="w-full h-full overflow-visible" aria-hidden="true">
          <path
            d="M 20 92 A 76 76 0 0 1 172 92"
            fill="none"
            stroke="#E2E6DC"
            strokeWidth="12"
            strokeLinecap="round"
          />
          {hasScore && (
            <path
              d="M 20 92 A 76 76 0 0 1 172 92"
              fill="none"
              stroke="#123D32"
              strokeWidth="12"
              strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={dashOffset}
              style={{ transition: 'stroke-dashoffset 320ms cubic-bezier(0.32, 0.72, 0, 1)' }}
            />
          )}
        </svg>
        <div className="absolute bottom-1 text-center">
          <p className="font-display text-3xl font-bold text-pine tabular-nums leading-none">
            {hasScore ? score : 'Unreported'}
          </p>
          <p className="mt-1 text-[11px] text-ink-subtle tabular-nums">
            Range {min}–{max}
          </p>
        </div>
      </div>

      <p className="mt-2 text-xs text-ink-muted leading-relaxed max-w-xs text-center sm:text-left">
        {hasScore && scoreDate
          ? `Observed ${formatDate(scoreDate)}. Reported score only — future changes are never predicted.`
          : 'No bureau score was supplied in this record. Factor analysis uses your account details.'}
      </p>
    </div>
  );
}

export function OverviewPage() {
  const { activeProfile, activeSnapshot, loadingSnapshots, dataVersion, bumpDataVersion } =
    useWorkspace();

  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [actionPlan, setActionPlan] = useState<ActionPlan | null>(null);
  const [roadmap, setRoadmap] = useState<Roadmap | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isNetworkError, setIsNetworkError] = useState(false);
  const [togglingKey, setTogglingKey] = useState<string | null>(null);

  useEffect(() => {
    if (!activeProfile || !activeSnapshot) {
      setAnalysis(null);
      setActionPlan(null);
      setRoadmap(null);
      return;
    }

    const controller = new AbortController();
    setLoading(true);
    setError(null);
    setIsNetworkError(false);

    Promise.all([
      api.getAnalysis(activeProfile.id, activeSnapshot.id, controller.signal),
      api.getActions(activeProfile.id, activeSnapshot.id, controller.signal),
      api.getRoadmap(activeProfile.id, { snapshot_id: activeSnapshot.id }, controller.signal),
    ])
      .then(([a, p, r]) => {
        setAnalysis(a);
        setActionPlan(p);
        setRoadmap(r);
      })
      .catch((err) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        if (err instanceof ApiError) {
          setError(err.message);
          setIsNetworkError(err.code === 'network_error');
        } else {
          setError('Unable to load overview data.');
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [activeProfile, activeSnapshot, dataVersion]);

  async function handleToggleNextAction(actionKey: string, currentStatus: 'pending' | 'user_completed') {
    if (!activeProfile || !activeSnapshot) return;
    setTogglingKey(actionKey);
    try {
      await api.updateActionStatus(
        activeProfile.id,
        actionKey,
        currentStatus === 'pending' ? 'user_completed' : 'pending',
        activeSnapshot.id
      );
      bumpDataVersion();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to update action status.');
    } finally {
      setTogglingKey(null);
    }
  }

  if (!activeProfile) {
    return (
      <EmptyState
        title="No active profile selected"
        description="Start with one of the four demo personas or enter your own credit details."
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

  if (!activeSnapshot) {
    return (
      <EmptyState
        title={`No credit record saved for ${activeProfile.display_name}`}
        description="Add your first dated credit record to see your credit health, personalized plan, and repayment options."
        icon={<CreditCard className="h-5 w-5" />}
        action={
          <Link to="/journey">
            <Button variant="accent">Add Credit Record</Button>
          </Link>
        }
      />
    );
  }

  const utilMetrics = analysis?.factors.credit_utilization.metrics as
    | {
        covered_percent?: number | null;
        covered_count?: number;
        eligible_count?: number;
      }
    | undefined;

  const paymentMetrics = analysis?.factors.payment_history.metrics as
    | {
        overdue_keys?: string[];
        upcoming_keys?: string[];
      }
    | undefined;

  const totalBalancePaise = activeSnapshot.accounts.reduce(
    (sum, a) => sum + a.outstanding_balance_paise,
    0
  );

  const budgetPaise = actionPlan?.capacity.monthly_budget_paise ?? null;
  const obligationsPaise = actionPlan?.capacity.contractual_lower_bound_paise ?? 0;
  const shortfallPaise = actionPlan?.capacity.contractual_shortfall_at_least_paise ?? 0;
  const discretionaryPaise =
    budgetPaise !== null ? Math.max(0, budgetPaise - obligationsPaise) : null;

  const utilPct = utilMetrics?.covered_percent ?? null;
  const utilBarWidth = utilPct !== null ? Math.min(100, Math.max(0, utilPct)) : 0;

  const obligationShare =
    budgetPaise && budgetPaise > 0 ? Math.min(100, (obligationsPaise / budgetPaise) * 100) : 0;

  // Highest-priority pending action (backend returns actions in priority order)
  const pendingActions = actionPlan?.actions.filter((a) => a.status === 'pending') ?? [];
  const nextAction = pendingActions[0] ?? null;
  const allCompleted = (actionPlan?.actions.length ?? 0) > 0 && pendingActions.length === 0;

  return (
    <div className="space-y-8">
      {/* Header + Primary Action */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-ink">
            {activeProfile.display_name}&rsquo;s Overview
          </h1>
          <p className="mt-1 text-sm text-ink-muted">{activeProfile.financial_goal}</p>
        </div>
        <Link to="/repayment-lab">
          <Button variant="primary" size="md">
            <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
            Explore Repayment Lab
          </Button>
        </Link>
      </div>

      <ProvenanceBanner
        source={activeSnapshot.source}
        observationDate={activeSnapshot.observation_date}
        bureauName={activeSnapshot.bureau_name}
        bureauScore={activeSnapshot.bureau_score}
        scoreObservationDate={activeSnapshot.score_observation_date}
      />

      {/* 1. Understand the Situation: Asymmetric Hero */}
      <section
        aria-label="Credit position summary"
        className="grid grid-cols-1 gap-8 lg:grid-cols-12 lg:items-center border-b border-border pb-8"
      >
        <div className="lg:col-span-5 lg:border-r lg:border-border lg:pr-8">
          <BureauScoreGauge
            score={activeSnapshot.bureau_score}
            bureauName={activeSnapshot.bureau_name}
            scoreDate={activeSnapshot.score_observation_date}
          />
        </div>

        <div className="lg:col-span-7 space-y-6">
          {/* Utilization indicator */}
          <div>
            <div className="flex items-baseline justify-between gap-2">
              <div>
                <span className="text-xs font-semibold uppercase tracking-wider text-ink-subtle">
                  Revolving Utilization
                </span>
                <div className="mt-1 flex items-center gap-2.5">
                  <span className="font-display text-2xl font-bold text-ink tabular-nums">
                    {formatPercent(utilPct)}
                  </span>
                  {analysis && (
                    <Badge tone={toneForFactorStatus(analysis.factors.credit_utilization.status)}>
                      {humanizeKey(analysis.factors.credit_utilization.status)}
                    </Badge>
                  )}
                </div>
              </div>
              <span className="text-xs text-ink-subtle">
                {utilMetrics?.covered_count ?? 0} of {utilMetrics?.eligible_count ?? 0} revolving
                accounts covered
              </span>
            </div>

            <div className="relative mt-2.5 h-2.5 w-full rounded-full bg-border overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-300 ${
                  (utilPct ?? 0) > 75
                    ? 'bg-critical'
                    : (utilPct ?? 0) > 50
                      ? 'bg-warning'
                      : 'bg-pine'
                }`}
                style={{ width: `${utilBarWidth}%` }}
              />
              {/* 30% target marker */}
              <div
                className="absolute inset-y-0 w-0.5 bg-ink/40"
                style={{ left: '30%' }}
                title="30% application target"
              />
            </div>
            <div className="mt-1 flex justify-between text-[11px] text-ink-subtle tabular-nums">
              <span>0%</span>
              <span>30% target</span>
              <span>50%</span>
              <span>75%</span>
              <span>100%</span>
            </div>
          </div>

          {/* Repayment Budget Breakdown */}
          <div className="border-t border-border pt-5">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-ink-subtle">
                Monthly Repayment Capacity
              </span>
              <span className="font-display text-lg font-bold text-ink tabular-nums">
                {budgetPaise !== null ? formatINR(budgetPaise) : 'Budget not set'}
              </span>
            </div>

            {budgetPaise !== null && (
              <div className="mt-2.5 h-2.5 w-full rounded-full bg-leaf-soft overflow-hidden flex">
                <div
                  className={shortfallPaise > 0 ? 'bg-critical' : 'bg-pine'}
                  style={{ width: `${obligationShare}%` }}
                />
              </div>
            )}

            <dl className="mt-2.5 grid grid-cols-3 gap-4 text-xs">
              <div>
                <dt className="text-ink-subtle">Known obligations</dt>
                <dd className="mt-0.5 font-semibold text-ink tabular-nums">
                  {formatINR(obligationsPaise)}
                </dd>
              </div>
              <div>
                <dt className="text-ink-subtle">Discretionary room</dt>
                <dd className="mt-0.5 font-semibold text-pine tabular-nums">
                  {discretionaryPaise !== null ? formatINR(discretionaryPaise) : 'N/A'}
                </dd>
              </div>
              <div>
                <dt className="text-ink-subtle">Funding gap</dt>
                <dd
                  className={`mt-0.5 font-semibold tabular-nums ${
                    shortfallPaise > 0 ? 'text-critical' : 'text-ink'
                  }`}
                >
                  {budgetPaise !== null ? formatINR(shortfallPaise) : 'N/A'}
                </dd>
              </div>
            </dl>
          </div>

          {/* Total Balance & Obligations Line */}
          <div className="border-t border-border pt-4 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div>
              <span className="text-ink-subtle">Total observed balance: </span>
              <strong className="font-semibold text-ink tabular-nums">
                {formatINR(totalBalancePaise)}
              </strong>
            </div>
            <div className="flex flex-wrap gap-2">
              {(paymentMetrics?.overdue_keys?.length ?? 0) > 0 ? (
                <Badge tone="critical">
                  <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                  {paymentMetrics?.overdue_keys?.length} overdue
                </Badge>
              ) : (
                <Badge tone="leaf">
                  <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                  No overdue accounts
                </Badge>
              )}
              <Badge tone="neutral">{paymentMetrics?.upcoming_keys?.length ?? 0} due in 30d</Badge>
            </div>
          </div>
        </div>
      </section>

      {/* 2. Identify & Act: Next Best Action + Compact Factor Strip */}
      <section className="grid grid-cols-1 gap-8 lg:grid-cols-12 border-b border-border pb-8">
        <div className="lg:col-span-7 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-bold text-ink">Next Priority Action</h2>
            <Link
              to="/improve"
              className="text-xs font-medium text-pine hover:underline inline-flex items-center gap-1"
            >
              Open My Plan ({actionPlan?.actions.length ?? 0})
              <ArrowRight className="h-3 w-3" aria-hidden="true" />
            </Link>
          </div>

          {nextAction ? (
            <div className="rounded-2xl bg-surface border border-border p-5 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <Badge tone="warning">
                    {nextAction.priority <= 2 ? 'Urgent' : 'Recommended'} · {nextAction.timeframe}
                  </Badge>
                  <h3 className="mt-2 font-display text-base font-bold text-ink">
                    {nextAction.title}
                  </h3>
                </div>
                {nextAction.target_amount_paise !== null && (
                  <span className="font-display text-base font-bold text-pine tabular-nums shrink-0">
                    {formatINR(nextAction.target_amount_paise)}
                  </span>
                )}
              </div>

              <p className="text-sm text-ink-muted">{nextAction.explanation}</p>
              <p className="text-xs font-medium text-ink">{nextAction.suggested_action}</p>

              <div className="pt-3 border-t border-border flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] text-ink-subtle inline-flex items-center gap-1">
                  <Info className="h-3 w-3" aria-hidden="true" />
                  Self-reported · Not financially verified
                </span>
                <Button
                  variant="accent"
                  size="sm"
                  loading={togglingKey === nextAction.action_key}
                  onClick={() => handleToggleNextAction(nextAction.action_key, nextAction.status)}
                >
                  <Circle className="h-3.5 w-3.5" aria-hidden="true" />
                  Mark Completed
                </Button>
              </div>
            </div>
          ) : allCompleted ? (
            <div className="rounded-2xl bg-leaf-soft/60 border border-pine/15 p-5 flex items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <CheckCircle2 className="h-5 w-5 text-pine shrink-0" aria-hidden="true" />
                <div>
                  <p className="text-sm font-semibold text-ink">
                    All {actionPlan?.actions.length} planned actions marked complete
                  </p>
                  <p className="text-xs text-ink-muted">
                    Verify against your next lender statements or record a new observation.
                  </p>
                </div>
              </div>
              <Link to="/journey">
                <Button variant="secondary" size="sm">
                  Record Update
                </Button>
              </Link>
            </div>
          ) : (
            <p className="text-sm text-ink-muted">No actions generated for this record.</p>
          )}
        </div>

        {/* Compact 6-factor overview */}
        <div className="lg:col-span-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-bold text-ink">Credit Factors</h2>
            <Link
              to="/health"
              className="text-xs font-medium text-pine hover:underline inline-flex items-center gap-1"
            >
              Inspect all 6
              <ArrowRight className="h-3 w-3" aria-hidden="true" />
            </Link>
          </div>

          <ul className="divide-y divide-border border-y border-border">
            {FACTOR_LABELS.map(({ key, label }) => {
              const factor = analysis?.factors[key];
              if (!factor) return null;
              const isUnknown = factor.data_completeness === 'missing';
              return (
                <li key={key} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                  <span className="font-medium text-ink">{label}</span>
                  <Badge tone={isUnknown ? 'neutral' : toneForFactorStatus(factor.status)}>
                    {isUnknown ? 'Unknown data' : humanizeKey(factor.status)}
                  </Badge>
                </li>
              );
            })}
          </ul>
        </div>
      </section>

      {/* 3. Track Progress: Visual 90-Day Roadmap Preview */}
      <section aria-label="90-day roadmap preview" className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-lg font-bold text-ink flex items-center gap-2">
            <CalendarClock className="h-5 w-5 text-pine" aria-hidden="true" />
            90-Day Review Timeline
          </h2>
          <Link
            to="/improve"
            className="text-xs font-medium text-pine hover:underline inline-flex items-center gap-1"
          >
            Full roadmap
            <ArrowRight className="h-3 w-3" aria-hidden="true" />
          </Link>
        </div>

        <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
          {roadmap?.milestones.map((m) => (
            <div key={m.day} className="relative pl-4 border-l-2 border-pine/30 space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-pine tabular-nums">
                  Day {m.day}
                </span>
                <span className="text-[11px] text-ink-subtle">{formatDate(m.review_date)}</span>
              </div>
              <p className="text-sm font-medium text-ink leading-snug">{m.target}</p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
