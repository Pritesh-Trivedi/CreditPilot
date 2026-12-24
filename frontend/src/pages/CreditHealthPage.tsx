import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, CheckCircle2, FileWarning, Info } from 'lucide-react';
import { api, ApiError } from '../api/client';
import { useWorkspace } from '../context/WorkspaceContext';
import { Badge, toneForFactorStatus } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Disclosure } from '../components/ui/Disclosure';
import { ProvenanceBanner } from '../components/ui/ProvenanceBanner';
import { EmptyState, ErrorBanner, LoadingSkeleton } from '../components/ui/StateViews';
import {
  accountTypeLabel,
  formatDate,
  formatINR,
  formatPercent,
  humanizeKey,
} from '../lib/format';
import type { Analysis, Factor } from '../types/api';

const FACTOR_ORDER = [
  { key: 'payment_history', title: 'Payment History' },
  { key: 'credit_utilization', title: 'Credit Utilization' },
  { key: 'credit_age', title: 'Credit Age' },
  { key: 'credit_enquiries', title: 'Credit Enquiries' },
  { key: 'credit_mix', title: 'Credit Mix' },
  { key: 'data_completeness', title: 'Data Completeness' },
] as const;

function keyEvidenceSummary(factor: Factor): string {
  const m = factor.metrics as Record<string, unknown>;
  switch (factor.factor_id) {
    case 'payment_history': {
      const summary = m.summary as { payments_on_time?: number; payments_due?: number } | null;
      const overdue = (m.overdue_keys as string[]) ?? [];
      const upcoming = (m.upcoming_keys as string[]) ?? [];
      const onTimeText = summary
        ? `${summary.payments_on_time ?? 0}/${summary.payments_due ?? 0} on-time (12m)`
        : '12m summary unknown';
      return `${onTimeText} · ${overdue.length} overdue · ${upcoming.length} due in ${String(m.window_days ?? 30)}d`;
    }
    case 'credit_utilization':
      return `${formatPercent((m.covered_percent as number | null) ?? null)} covered · ${m.covered_count ?? 0}/${m.eligible_count ?? 0} accounts with limits`;
    case 'credit_age':
      return m.oldest_months !== null && m.oldest_months !== undefined
        ? `Oldest: ${m.oldest_months} mo · Average: ${Number(m.average_months ?? 0).toFixed(1)} mo`
        : 'Account age unknown';
    case 'credit_enquiries':
      return m.count !== null && m.count !== undefined
        ? `${String(m.count)} enquiries in ${String(m.window_months ?? 6)} months`
        : 'Enquiry count unknown';
    case 'credit_mix': {
      const grp = (m.balance_paise_by_group as Record<string, number>) ?? {};
      return `Revolving ${formatINR(grp.revolving ?? 0)} · Installment ${formatINR(grp.installment ?? 0)}`;
    }
    default: {
      const issues = (m.issues as string[]) ?? [];
      return `${issues.length} item${issues.length === 1 ? '' : 's'} to verify`;
    }
  }
}

export function CreditHealthPage() {
  const { activeProfile, activeSnapshot, loadingSnapshots, dataVersion, bumpDataVersion } =
    useWorkspace();

  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isNetworkError, setIsNetworkError] = useState(false);

  useEffect(() => {
    if (!activeProfile || !activeSnapshot) {
      setAnalysis(null);
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    setIsNetworkError(false);
    api
      .getAnalysis(activeProfile.id, activeSnapshot.id, controller.signal)
      .then((res) => setAnalysis(res))
      .catch((err) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        if (err instanceof ApiError) {
          setError(err.message);
          setIsNetworkError(err.code === 'network_error');
        } else {
          setError('Unable to load credit health analysis.');
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [activeProfile, activeSnapshot, dataVersion]);

  if (!activeProfile) {
    return (
      <EmptyState
        title="No active profile selected"
        description="Choose a profile or load a demo persona to inspect credit health factors."
        action={
          <Link to="/onboarding">
            <Button variant="accent">Go to Onboarding</Button>
          </Link>
        }
      />
    );
  }

  if (loadingSnapshots || loading) {
    return <LoadingSkeleton rows={4} />;
  }

  if (error) {
    return <ErrorBanner message={error} isNetworkError={isNetworkError} onRetry={bumpDataVersion} />;
  }

  if (!activeSnapshot || !analysis) {
    return (
      <EmptyState
        title="No credit record available"
        description="Add a credit record to see the six credit health factors."
        action={
          <Link to="/journey">
            <Button variant="accent">Add Credit Record</Button>
          </Link>
        }
      />
    );
  }

  const completenessIssues =
    (analysis.factors.data_completeness.metrics.issues as string[] | undefined) ?? [];

  return (
    <div className="space-y-8">
      <div className="page-heading flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-ink">Credit Health</h1>
          <p className="mt-1 text-sm text-ink-muted">
            See what shapes your credit profile and where information is missing.
          </p>
        </div>
        <Link to="/improve">
          <Button variant="primary" size="md">
            Review My Plan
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

      {/* Missing data callout when applicable */}
      {completenessIssues.length > 0 && (
        <div
          role="region"
          aria-label="Missing or incomplete information"
          className="rounded-xl border border-warning-border bg-warning-soft px-4 py-3 text-xs text-warning space-y-1.5"
        >
          <p className="font-semibold flex items-center gap-1.5 text-ink">
            <FileWarning className="h-4 w-4 text-warning shrink-0" aria-hidden="true" />
            Some information is missing or needs verification
          </p>
          <ul className="list-disc pl-5 space-y-0.5">
            {completenessIssues.map((issue, idx) => (
              <li key={idx}>{issue}</li>
            ))}
          </ul>
        </div>
      )}

      <section aria-labelledby="factors-heading" className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="factors-heading" className="font-display text-lg font-bold text-ink">
            Six Credit Factors
          </h2>
          <span className="text-xs text-ink-subtle">
            CreditPilot assessment · Separate from your bureau score
          </span>
        </div>

        <div className="factor-list grid gap-x-8 border-b border-border">
          {FACTOR_ORDER.map(({ key, title }) => {
            const factor = analysis.factors[key];
            if (!factor) return null;
            const isMissing = factor.data_completeness === 'missing';
            const isPartial = factor.data_completeness === 'partial';
            return (
              <article key={key} className="border-t border-border py-4">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <div className="w-full space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-display text-base mr-auto font-bold text-ink">{title}</h3>
                      <Badge tone={isMissing ? 'neutral' : toneForFactorStatus(factor.status)}>
                        {isMissing ? 'Unknown' : humanizeKey(factor.status)}
                      </Badge>
                      {isPartial && factor.status !== 'partial' && <Badge tone="warning">Partial data</Badge>}
                    </div>
                    <p className="text-sm text-ink-muted tabular-nums">
                      {keyEvidenceSummary(factor)}
                    </p>
                  </div>
                </div>

                <Disclosure label="Explanation, affected accounts & coverage" className="mt-2.5">
                  <div className="rounded-xl bg-surface border border-border p-4 text-xs space-y-2 text-ink-muted">
                    <p className="text-ink leading-relaxed">{factor.explanation}</p>
                    <div className="flex flex-wrap gap-x-6 gap-y-1 text-ink-subtle">
                      <span>
                        Coverage: <strong className="text-ink">{humanizeKey(factor.data_completeness)}</strong>
                      </span>
                      {factor.affected_account_keys.length > 0 && (
                        <span>
                          Accounts: <strong className="text-ink">{factor.affected_account_keys.join(', ')}</strong>
                        </span>
                      )}
                    </div>
                  </div>
                </Disclosure>
              </article>
            );
          })}
        </div>

        <Disclosure label="View application thresholds & score disclosure">
          <div className="rounded-xl bg-surface border border-border p-4 text-xs text-ink-muted space-y-2">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 tabular-nums">
              <span>Healthy utilization: ≤ {analysis.thresholds.healthy_pct}%</span>
              <span>Moderate utilization: ≤ {analysis.thresholds.moderate_pct}%</span>
              <span>High utilization: ≤ {analysis.thresholds.high_pct}%</span>
              <span>Upcoming window: {analysis.thresholds.due_days} days</span>
              <span>Enquiry review: ≥ {analysis.thresholds.frequent_enquiries}</span>
              <span>Short history: &lt; {analysis.thresholds.thin_months} months</span>
            </div>
            <p className="flex items-start gap-1.5 text-ink-subtle pt-1 border-t border-border">
              <Info className="h-3.5 w-3.5 mt-0.5 shrink-0" aria-hidden="true" />
              These thresholds are CreditPilot application rules and do not represent proprietary
              bureau weights. Absent bureau scores carry no penalty.
            </p>
          </div>
        </Disclosure>
      </section>

      <section aria-labelledby="accounts-heading" className="space-y-4">
        <div className="flex items-baseline justify-between">
          <h2 id="accounts-heading" className="font-display text-lg font-bold text-ink">
            Accounts ({activeSnapshot.accounts.length})
          </h2>
          {completenessIssues.length === 0 && (
            <span className="inline-flex items-center gap-1 text-xs text-pine font-medium">
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              All required fields present
            </span>
          )}
        </div>

        <div className="divide-y divide-border border-y border-border">
          {activeSnapshot.accounts.map((acc) => {
            const isRevolving =
              acc.account_type === 'credit_card' || acc.account_type === 'credit_line';
            const utilPct =
              acc.credit_limit_paise && acc.credit_limit_paise > 0
                ? (acc.outstanding_balance_paise / acc.credit_limit_paise) * 100
                : null;
            const barWidth = utilPct !== null ? Math.min(100, Math.max(0, utilPct)) : 0;
            const hasOverdue = (acc.overdue_amount_paise ?? 0) > 0 || (acc.days_past_due ?? 0) > 0;

            return (
              <div key={acc.id} className="py-4 space-y-2.5">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-display text-base font-bold text-ink">
                        {acc.lender_alias}
                      </span>
                      <span className="text-xs text-ink-subtle">
                        {accountTypeLabel(acc.account_type)}
                      </span>
                      <Badge tone={acc.account_status === 'open' ? 'leaf' : 'neutral'}>
                        {humanizeKey(acc.account_status)}
                      </Badge>
                      {hasOverdue && (
                        <Badge tone="critical">
                          <AlertCircle className="h-3 w-3" aria-hidden="true" />
                          Overdue {formatINR(acc.overdue_amount_paise ?? 0)} ({acc.days_past_due ?? 0}d DPD)
                        </Badge>
                      )}
                    </div>
                    <p className="text-xs text-ink-subtle mt-0.5">
                      Key: <code>{acc.account_key}</code> · Opened {formatDate(acc.opening_date)}
                      {acc.annual_interest_rate_pct !== null &&
                        acc.annual_interest_rate_pct !== undefined &&
                        ` · APR ${acc.annual_interest_rate_pct}%`}
                      {acc.next_payment_due_date &&
                        ` · Next due ${formatDate(acc.next_payment_due_date)}`}
                    </p>
                  </div>

                  <div className="text-left sm:text-right tabular-nums">
                    <p className="font-display text-lg font-bold text-ink">
                      {formatINR(acc.outstanding_balance_paise)}
                    </p>
                    <p className="text-xs text-ink-subtle">
                      {isRevolving
                        ? acc.credit_limit_paise
                          ? `Limit ${formatINR(acc.credit_limit_paise)} (${formatPercent(utilPct)})`
                          : 'Credit limit unknown'
                        : acc.emi_paise != null
                          ? `EMI ${formatINR(acc.emi_paise)}`
                          : 'EMI not reported'}
                    </p>
                  </div>
                </div>

                {isRevolving && acc.account_status === 'open' && utilPct !== null && (
                  <div className="relative h-2 w-full rounded-full bg-border overflow-hidden">
                    <div
                      className={`h-full rounded-full ${
                        utilPct > analysis.thresholds.high_pct
                          ? 'bg-critical'
                          : utilPct > analysis.thresholds.moderate_pct
                            ? 'bg-warning'
                            : 'bg-pine'
                      }`}
                      style={{ width: `${barWidth}%` }}
                    />
                    <div
                      className="absolute inset-y-0 w-0.5 bg-ink/40"
                      style={{ left: `${analysis.thresholds.healthy_pct}%` }}
                      title={`${analysis.thresholds.healthy_pct}% target`}
                    />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
