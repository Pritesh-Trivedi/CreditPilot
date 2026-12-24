import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, Info, Plus } from 'lucide-react';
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
import { RupeeInput } from '../components/ui/RupeeInput';
import { EmptyState, ErrorBanner, LoadingSkeleton } from '../components/ui/StateViews';
import {
  formatCompactINR,
  formatDate,
  formatINR,
  formatPercent,
  paiseToRupeesInput,
  parseRupeesToPaise,
} from '../lib/format';
import type { AccountInput, FieldError } from '../types/api';

function todayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function CreditJourneyPage() {
  const {
    activeProfile,
    snapshots,
    activeSnapshot,
    selectedSnapshotId,
    selectSnapshot,
    loadingSnapshots,
    refreshSnapshots,
    bumpDataVersion,
  } = useWorkspace();

  const [showForm, setShowForm] = useState(false);
  const [observationDate, setObservationDate] = useState(todayIso());
  const [budgetRupees, setBudgetRupees] = useState('');
  const [enquiries6m, setEnquiries6m] = useState('0');
  const [paymentsOnTime, setPaymentsOnTime] = useState('');
  const [paymentsDue, setPaymentsDue] = useState('');
  const [bureauName, setBureauName] = useState('');
  const [bureauScore, setBureauScore] = useState('');
  const [scoreDate, setScoreDate] = useState('');
  const [accountBalances, setAccountBalances] = useState<Record<string, string>>({});
  const [accountOverdue, setAccountOverdue] = useState<Record<string, string>>({});

  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [isNetworkError, setIsNetworkError] = useState(false);
  const [formFields, setFormFields] = useState<FieldError[]>([]);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    const latest = snapshots[0];
    if (!latest) return;
    setBudgetRupees(
      latest.monthly_repayment_budget_paise !== null &&
        latest.monthly_repayment_budget_paise !== undefined
        ? paiseToRupeesInput(latest.monthly_repayment_budget_paise)
        : ''
    );
    setEnquiries6m(
      latest.enquiries_last_6_months !== null && latest.enquiries_last_6_months !== undefined
        ? String(latest.enquiries_last_6_months)
        : ''
    );
    setPaymentsOnTime(
      latest.payment_history ? String(latest.payment_history.payments_on_time) : ''
    );
    setPaymentsDue(latest.payment_history ? String(latest.payment_history.payments_due) : '');
    setBureauName(latest.bureau_name ?? '');
    setBureauScore('');
    setScoreDate('');

    const balMap: Record<string, string> = {};
    const ovMap: Record<string, string> = {};
    for (const acc of latest.accounts) {
      balMap[acc.account_key] = paiseToRupeesInput(acc.outstanding_balance_paise);
      ovMap[acc.account_key] = paiseToRupeesInput(acc.overdue_amount_paise);
    }
    setAccountBalances(balMap);
    setAccountOverdue(ovMap);
  }, [snapshots]);

  useEffect(() => {
    setShowForm(false);
    setSuccessMsg(null);
    setFormError(null);
  }, [activeProfile?.id]);

  const trendData = useMemo(() => {
    const chronological = [...snapshots].reverse();
    return chronological.map((snap) => {
      const totalBal = snap.accounts.reduce((s, a) => s + a.outstanding_balance_paise, 0);
      const revAccounts = snap.accounts.filter(
        (a) =>
          (a.account_type === 'credit_card' || a.account_type === 'credit_line') &&
          a.account_status === 'open' &&
          a.credit_limit_paise &&
          a.credit_limit_paise > 0
      );
      const revBal = revAccounts.reduce((s, a) => s + a.outstanding_balance_paise, 0);
      const revLim = revAccounts.reduce((s, a) => s + (a.credit_limit_paise ?? 0), 0);
      const util = revLim > 0 ? Number(((revBal / revLim) * 100).toFixed(1)) : null;

      return {
        date: formatDate(snap.observation_date),
        'Balance': snap.accounts.length ? totalBal : null,
        covered: revAccounts.length,
        'Usage': util,
        'Bureau Score': snap.bureau_score ?? undefined,
      };
    });
  }, [snapshots]);

  const hasScoreHistory = useMemo(
    () => snapshots.filter((s) => s.bureau_score !== null && s.bureau_score !== undefined).length >= 2,
    [snapshots]
  );

  async function handleAppendSnapshot(e: React.FormEvent) {
    e.preventDefault();
    if (!activeProfile || !snapshots[0]) return;
    setFormError(null);
    setIsNetworkError(false);
    setFormFields([]);
    setSuccessMsg(null);

    const templateAccounts = snapshots[0].accounts;
    const budgetPaise = budgetRupees.trim() ? parseRupeesToPaise(budgetRupees) : null;
    if (budgetRupees.trim() && budgetPaise === null) {
      setFormError('Enter a valid monthly repayment budget in rupees.');
      return;
    }

    const updatedAccounts: AccountInput[] = [];
    for (const acc of templateAccounts) {
      const balPaise = parseRupeesToPaise(accountBalances[acc.account_key] ?? '');
      if (balPaise === null) {
        setFormError(`Enter a valid balance for ${acc.lender_alias}.`);
        return;
      }
      const ovRaw = accountOverdue[acc.account_key] ?? '';
      const ovPaise = ovRaw.trim() ? parseRupeesToPaise(ovRaw) : null;
      if (ovRaw.trim() && ovPaise === null) {
        setFormError(`Enter a valid overdue amount for ${acc.lender_alias}.`);
        return;
      }
      updatedAccounts.push({
        account_key: acc.account_key,
        lender_alias: acc.lender_alias,
        account_type: acc.account_type,
        account_status: acc.account_status,
        opening_date: acc.opening_date,
        outstanding_balance_paise: balPaise,
        credit_limit_paise: acc.credit_limit_paise ?? null,
        annual_interest_rate_pct: acc.annual_interest_rate_pct ?? null,
        overdue_amount_paise: ovPaise,
        minimum_payment_paise: acc.minimum_payment_paise ?? null,
        emi_paise: acc.emi_paise ?? null,
        next_payment_due_date: acc.next_payment_due_date ?? null,
        days_past_due: ovPaise === 0 ? 0 : acc.days_past_due ?? null,
        date_reported: observationDate,
      });
    }

    if (Boolean(paymentsDue.trim()) !== Boolean(paymentsOnTime.trim())) {
      setFormError('Enter both payment counts or leave both blank.');
      return;
    }
    const hasHistory = paymentsDue.trim() !== '' && paymentsOnTime.trim() !== '';

    setSubmitting(true);
    try {
      const saved = await api.appendSnapshot(activeProfile.id, {
        observation_date: observationDate,
        bureau_name: bureauName.trim() || null,
        bureau_score: bureauScore.trim() ? Number(bureauScore) : null,
        score_observation_date: scoreDate.trim() || null,
        monthly_repayment_budget_paise: budgetPaise,
        enquiries_last_6_months: enquiries6m.trim() ? Number(enquiries6m) : null,
        payment_history: hasHistory
          ? {
              payments_due: Number(paymentsDue),
              payments_on_time: Number(paymentsOnTime),
            }
          : null,
        accounts: updatedAccounts,
      });
      await refreshSnapshots();
      selectSnapshot(saved.id);
      bumpDataVersion();
      setShowForm(false);
      setSuccessMsg(`Recorded credit update for ${formatDate(saved.observation_date)}.`);
    } catch (err) {
      if (err instanceof ApiError) {
        setFormError(err.message);
        setIsNetworkError(err.code === 'network_error');
        setFormFields(err.fields);
      } else {
        setFormError('Unable to save new credit record.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  if (!activeProfile) {
    return (
      <EmptyState
        title="No active profile selected"
        description="Choose a profile to view recorded history and log new credit updates."
        action={
          <Link to="/onboarding">
            <Button variant="accent">Go to Onboarding</Button>
          </Link>
        }
      />
    );
  }

  if (loadingSnapshots) {
    return <LoadingSkeleton rows={3} />;
  }

  return (
    <div className="space-y-8">
      <div className="page-heading flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-ink flex items-center gap-2.5">

            Credit Journey
          </h1>
          <p className="mt-1 text-sm text-ink-muted">
            Track recorded balances, utilization, and bureau scores over time for{' '}
            {activeProfile.display_name}.
          </p>
        </div>

        {snapshots.length > 0 && (
          <Button
            variant={showForm ? 'secondary' : 'accent'}
            size="md"
            onClick={() => setShowForm((v) => !v)}
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            {showForm ? 'Cancel Update' : 'Record New Update'}
          </Button>
        )}
      </div>

      {successMsg && (
        <div className="rounded-xl border border-pine/20 bg-leaf-soft px-4 py-3 text-sm text-pine font-medium flex items-center gap-2">
          <Check className="h-4 w-4" aria-hidden="true" />
          {successMsg}
        </div>
      )}

      {/* New Observation Form */}
      {showForm && snapshots[0] && (
        <form
          onSubmit={handleAppendSnapshot}
          className="rounded-2xl bg-surface border border-border p-6 space-y-5"
        >
          <div>
            <h2 className="font-display text-lg font-bold text-ink">Record New Credit Update</h2>
            <p className="text-xs text-ink-muted">
              Check the copied balances and terms against your statement. Enter a score only if reported for this update.
            </p>
          </div>

          {formError && (
            <ErrorBanner
              message={formError}
              isNetworkError={isNetworkError}
              fields={formFields}
            />
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label htmlFor="new-obs-date" className="block text-xs font-medium text-ink mb-1">
                Record Date *
              </label>
              <input
                id="new-obs-date"
                type="date"
                required
                max={todayIso()}
                value={observationDate}
                onChange={(e) => setObservationDate(e.target.value)}
                className="w-full rounded-xl border border-border-strong bg-surface px-3 py-2 text-sm text-ink focus:border-pine focus:outline-none"
              />
            </div>
            <RupeeInput
              id="new-obs-budget"
              label="Monthly Repayment Budget (₹)"
              value={budgetRupees}
              onChange={setBudgetRupees}
            />
            <div>
              <label htmlFor="new-obs-enq" className="block text-xs font-medium text-ink mb-1">
                Enquiries (Last 6m)
              </label>
              <input
                id="new-obs-enq"
                type="number"
                min={0}
                value={enquiries6m}
                onChange={(e) => setEnquiries6m(e.target.value)}
                className="w-full rounded-xl border border-border-strong bg-surface px-3 py-2 text-sm text-ink tabular-nums focus:border-pine focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-5">
            <div>
              <label htmlFor="update-paymentsOnTime" className="block text-xs font-medium text-ink mb-1">Payments On Time (12m)</label>
              <input id="update-paymentsOnTime" type="number"
                min={0}
                value={paymentsOnTime}
                onChange={(e) => setPaymentsOnTime(e.target.value)}
                className="w-full rounded-xl border border-border-strong px-3 py-2 text-sm tabular-nums focus:border-pine focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="update-paymentsDue" className="block text-xs font-medium text-ink mb-1">Payments Due (12m)</label>
              <input id="update-paymentsDue" type="number"
                min={0}
                value={paymentsDue}
                onChange={(e) => setPaymentsDue(e.target.value)}
                className="w-full rounded-xl border border-border-strong px-3 py-2 text-sm tabular-nums focus:border-pine focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="update-bureauName" className="block text-xs font-medium text-ink mb-1">Bureau Name</label>
              <input id="update-bureauName" type="text"
                value={bureauName}
                onChange={(e) => setBureauName(e.target.value)}
                placeholder="e.g. CIBIL"
                className="w-full rounded-xl border border-border-strong px-3 py-2 text-sm focus:border-pine focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="update-bureauScore" className="block text-xs font-medium text-ink mb-1">Bureau Score</label>
              <input id="update-bureauScore" type="number"
                min={300}
                max={900}
                value={bureauScore}
                onChange={(e) => setBureauScore(e.target.value)}
                className="w-full rounded-xl border border-border-strong px-3 py-2 text-sm tabular-nums focus:border-pine focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="update-scoreDate" className="block text-xs font-medium text-ink mb-1">Score Date</label>
              <input id="update-scoreDate" type="date"
                value={scoreDate}
                onChange={(e) => setScoreDate(e.target.value)}
                className="w-full rounded-xl border border-border-strong px-3 py-2 text-sm focus:border-pine focus:outline-none"
              />
            </div>
          </div>

          <div className="space-y-3">
            <h3 className="text-sm font-semibold text-ink">Updated Account Balances</h3>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {snapshots[0].accounts.map((acc) => (
                <div
                  key={acc.account_key}
                  className="rounded-xl border border-border bg-canvas p-3.5 space-y-2"
                >
                  <p className="text-xs font-semibold text-ink">
                    {acc.lender_alias} (<code>{acc.account_key}</code>)
                  </p>
                  <div className="grid grid-cols-2 gap-3">
                    <RupeeInput
                      id={`obs-bal-${acc.account_key}`}
                      label="Balance (₹)"
                      required
                      value={accountBalances[acc.account_key] ?? ''}
                      onChange={(v) =>
                        setAccountBalances((prev) => ({ ...prev, [acc.account_key]: v }))
                      }
                    />
                    <RupeeInput
                      id={`obs-ov-${acc.account_key}`}
                      label="Overdue (₹)"
                      value={accountOverdue[acc.account_key] ?? '0'}
                      onChange={(v) =>
                        setAccountOverdue((prev) => ({ ...prev, [acc.account_key]: v }))
                      }
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="flex justify-end">
            <Button type="submit" loading={submitting} loadingLabel="Saving...">
              Save Credit Update
            </Button>
          </div>
        </form>
      )}

      {snapshots.length === 0 ? (
        <EmptyState
          title="No credit records saved yet"
          description="This profile was created without an initial credit record. Add a profile with credit details from Onboarding."
          action={
            <Link to="/onboarding">
              <Button variant="accent">Go to Onboarding</Button>
            </Link>
          }
        />
      ) : (
        <>
          {/* Baseline vs Multi-Point Trend Section */}
          {snapshots.length === 1 ? (
            <section className="border-y border-border py-6 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-display text-lg font-bold text-ink">Baseline Recorded</h2>
                <Badge tone="neutral">1 recorded observation</Badge>
              </div>
              <p className="text-sm text-ink-muted max-w-2xl">
                Record another date to compare balances and usage. Scores appear only when reported.
              </p>
              <dl className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-2 text-xs">
                <div>
                  <dt className="text-ink-subtle">Baseline Date</dt>
                  <dd className="mt-0.5 font-semibold text-ink">
                    {formatDate(snapshots[0].observation_date)}
                  </dd>
                </div>
                <div>
                  <dt className="text-ink-subtle">Total Balance</dt>
                  <dd className="mt-0.5 font-semibold text-ink tabular-nums">
                    {formatINR(
                      trendData[0].Balance
                    )}
                  </dd>
                </div>
                <div>
                  <dt className="text-ink-subtle">Reported Score</dt>
                  <dd className="mt-0.5 font-semibold text-ink tabular-nums">
                    {snapshots[0].bureau_score ?? 'Unreported'}
                  </dd>
                </div>
                <div>
                  <dt className="text-ink-subtle">Monthly Budget</dt>
                  <dd className="mt-0.5 font-semibold text-ink tabular-nums">
                    {formatINR(snapshots[0].monthly_repayment_budget_paise)}
                  </dd>
                </div>
              </dl>
            </section>
          ) : (
            <section className="border-y border-border py-6 space-y-6">
              <div>
                <h2 className="font-display text-base font-bold text-ink">
                  Balances and revolving usage
                </h2>
                <p className="text-xs text-ink-subtle">
                  Each point is a saved observation. Usage includes only open revolving accounts with known limits.
                </p>
              </div>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={trendData} margin={{ top: 8, right: 16, left: 4, bottom: 8 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E6DC" />
                    <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#52605B' }} />
                    <YAxis width={64} tickFormatter={formatCompactINR} yAxisId="left" tick={{ fontSize: 11, fill: '#52605B' }} />
                    <YAxis
                      yAxisId="right"
                      width={48}
                      domain={[0, (max: number) => Math.max(100, max)]}
                      orientation="right"
                      unit="%"
                      tick={{ fontSize: 11, fill: '#52605B' }}
                    />
                    <Tooltip formatter={(value, name) => name === 'Balance' ? formatINR(Number(value)) : formatPercent(Number(value))} />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Line
                      yAxisId="left"
                      isAnimationActive={false} type="linear"
                      dataKey="Balance"
                      stroke="#123D32"
                      strokeWidth={2}
                    />
                    <Line
                      yAxisId="right"
                      isAnimationActive={false} type="linear"
                      dataKey="Usage"
                      stroke="#914D16" strokeDasharray="5 3"
                      strokeWidth={2}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>

              {hasScoreHistory && (
                <div className="pt-4 border-t border-border space-y-2">
                  <h3 className="font-display text-sm font-bold text-ink">
                    Recorded Bureau Score History
                  </h3>
                  <div className="h-48 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart
                        data={trendData}
                        margin={{ top: 8, right: 16, left: 4, bottom: 8 }}
                      >
                        <CartesianGrid strokeDasharray="3 3" stroke="#E2E6DC" />
                        <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#52605B' }} />
                        <YAxis domain={[(min: number) => Math.min(300, min), (max: number) => Math.max(900, max)]} tick={{ fontSize: 11, fill: '#52605B' }} />
                        <Tooltip />
                        <Line
                          isAnimationActive={false} type="linear"
                          dataKey="Bureau Score"
                          dot={{ r: 5, fill: '#123D32' }}
                          stroke="none"
                          strokeWidth={2}
                        />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              )}
            </section>
          )}

          {/* Recorded History List */}
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-bold text-ink">
                Recorded History ({snapshots.length})
              </h2>
              <span className="text-xs text-ink-subtle inline-flex items-center gap-1">
                <Info className="h-3.5 w-3.5" aria-hidden="true" />
                Select any date to inspect its analysis across the app
              </span>
            </div>

            <div className="divide-y divide-border border-y border-border">
              {snapshots.map((snap, idx) => {
                const isSelected = (selectedSnapshotId ?? activeSnapshot?.id) === snap.id;
                const point = trendData[trendData.length - idx - 1];

                return (
                  <article
                    key={snap.id}
                    className="py-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-display text-base font-bold text-ink">
                          {formatDate(snap.observation_date)}
                        </span>
                        {idx === 0 && <Badge tone="pine">Latest</Badge>}
                        <Badge tone={snap.source === 'synthetic' ? 'synthetic' : 'manual'}>
                          {snap.source === 'synthetic' ? 'Demo profile' : 'Personal record'}
                        </Badge>
                        {snap.bureau_score == null && <span className="text-xs text-ink-muted">Score unreported</span>}
                        {snap.bureau_score !== null && snap.bureau_score !== undefined && (
                          <Badge tone="neutral">
                            {snap.bureau_name ?? 'Bureau'}: {snap.bureau_score} · {formatDate(snap.score_observation_date)}
                          </Badge>
                        )}
                      </div>
                      <p className="text-xs text-ink-muted tabular-nums">
                        {snap.accounts.length} accounts · Balance {formatINR(point.Balance)} ·
                        Usage {formatPercent(point.Usage)} ({point.covered} with limits) · Budget{' '}
                        {formatINR(snap.monthly_repayment_budget_paise)}
                      </p>
                    </div>

                    <Button
                      variant={isSelected ? 'primary' : 'secondary'}
                      size="sm"
                      onClick={() => selectSnapshot(snap.id)}
                    >
                      {isSelected ? 'Inspecting This Date' : 'Inspect This Date'}
                    </Button>
                  </article>
                );
              })}
            </div>
          </section>
        </>
      )}
    </div>
  );
}
