import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, Compass, Plus, Sparkles, Trash2, UserPlus } from 'lucide-react';
import { api, ApiError } from '../api/client';
import { useWorkspace } from '../context/WorkspaceContext';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { RupeeInput } from '../components/ui/RupeeInput';
import { ErrorBanner, LoadingSkeleton } from '../components/ui/StateViews';
import { formatDate, formatINR, parseRupeesToPaise } from '../lib/format';
import type {
  AccountInput,
  AccountStatus,
  AccountType,
  DemoTemplate,
  FieldError,
} from '../types/api';

interface AccountDraft {
  account_key: string;
  lender_alias: string;
  account_type: AccountType;
  account_status: AccountStatus;
  opening_date: string;
  balanceRupees: string;
  limitRupees: string;
  aprPct: string;
  overdueRupees: string;
  minimumRupees: string;
  emiRupees: string;
  next_payment_due_date: string;
  days_past_due: string;
}

const PERSONA_CHALLENGES: Record<string, string> = {
  'three-cards': 'High card utilization across three credit cards',
  overdue: 'Overdue balances and a tight monthly budget',
  'thin-file': 'First credit card with no bureau score reported yet',
  'home-buyer': 'Healthy credit preparing for an upcoming home loan',
};

const DEFAULT_ACCOUNT: AccountDraft = {
  account_key: 'everyday-card',
  lender_alias: 'Everyday Card',
  account_type: 'credit_card',
  account_status: 'open',
  opening_date: '2024-01-15',
  balanceRupees: '25000',
  limitRupees: '50000',
  aprPct: '36',
  overdueRupees: '0',
  minimumRupees: '1250',
  emiRupees: '',
  next_payment_due_date: '',
  days_past_due: '0',
};

function todayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function OnboardingPage() {
  const navigate = useNavigate();
  const { profiles, refreshProfiles, selectProfile } = useWorkspace();

  const [templates, setTemplates] = useState<DemoTemplate[]>([]);
  const [publicDemoMode, setPublicDemoMode] = useState(false);
  const [loadingTemplates, setLoadingTemplates] = useState(true);
  const [templateError, setTemplateError] = useState<string | null>(null);
  const [templateNetworkError, setTemplateNetworkError] = useState(false);
  const [freshDemo, setFreshDemo] = useState(true);
  const [creatingTemplateId, setCreatingTemplateId] = useState<string | null>(null);

  // Manual profile state
  const [displayName, setDisplayName] = useState('');
  const [financialGoal, setFinancialGoal] = useState('');
  const [includeSnapshot, setIncludeSnapshot] = useState(true);
  const [observationDate, setObservationDate] = useState(todayIso());
  const [budgetRupees, setBudgetRupees] = useState('15000');
  const [enquiries6m, setEnquiries6m] = useState('1');
  const [paymentsDue, setPaymentsDue] = useState('12');
  const [paymentsOnTime, setPaymentsOnTime] = useState('12');
  const [bureauName, setBureauName] = useState('');
  const [bureauScore, setBureauScore] = useState('');
  const [scoreDate, setScoreDate] = useState('');
  const [accounts, setAccounts] = useState<AccountDraft[]>([{ ...DEFAULT_ACCOUNT }]);

  const [submittingManual, setSubmittingManual] = useState(false);
  const [manualError, setManualError] = useState<string | null>(null);
  const [manualNetworkError, setManualNetworkError] = useState(false);
  const [manualFields, setManualFields] = useState<FieldError[]>([]);

  useEffect(() => {
    const controller = new AbortController();
    setLoadingTemplates(true);
    setTemplateError(null);
    setTemplateNetworkError(false);
    api
      .getDemoTemplates(controller.signal)
      .then((data) => setTemplates(data))
      .catch((err) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        if (err instanceof ApiError) {
          setTemplateError(err.message);
          setTemplateNetworkError(err.code === 'network_error');
        } else {
          setTemplateError('Unable to load demo personas.');
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadingTemplates(false);
      });
    api
      .getAssistantStatus(controller.signal)
      .then((s) => setPublicDemoMode(Boolean(s.public_demo_mode)))
      .catch(() => {});
    return () => controller.abort();
  }, []);

  async function handleStartDemo(templateId: string) {
    setCreatingTemplateId(templateId);
    setTemplateError(null);
    setTemplateNetworkError(false);
    try {
      const created = await api.createDemoProfile(templateId, freshDemo);
      await refreshProfiles(created.id);
      selectProfile(created.id);
      navigate('/overview');
    } catch (err) {
      if (err instanceof ApiError) {
        setTemplateError(err.message);
        setTemplateNetworkError(err.code === 'network_error');
      } else {
        setTemplateError('Failed to create demo profile.');
      }
    } finally {
      setCreatingTemplateId(null);
    }
  }

  function updateAccount(index: number, patch: Partial<AccountDraft>) {
    setAccounts((prev) => prev.map((acc, i) => (i === index ? { ...acc, ...patch } : acc)));
  }

  function addAccount() {
    setAccounts((prev) => [
      ...prev,
      {
        ...DEFAULT_ACCOUNT,
        account_key: `account-${prev.length + 1}`,
        lender_alias: `Account ${prev.length + 1}`,
      },
    ]);
  }

  function removeAccount(index: number) {
    setAccounts((prev) => prev.filter((_, i) => i !== index));
  }

  async function handleManualSubmit(e: React.FormEvent) {
    e.preventDefault();
    setManualError(null);
    setManualNetworkError(false);
    setManualFields([]);

    if (!displayName.trim() || !financialGoal.trim()) {
      setManualError('Please enter both a display name and a financial goal.');
      return;
    }

    let initialSnapshot = null;
    if (includeSnapshot) {
      const budgetPaise = budgetRupees.trim() ? parseRupeesToPaise(budgetRupees) : null;
      if (budgetRupees.trim() && budgetPaise === null) {
        setManualError('Monthly repayment budget must be a valid rupee amount.');
        return;
      }

      const parsedAccounts: AccountInput[] = [];
      for (let i = 0; i < accounts.length; i++) {
        const a = accounts[i];
        const balance = parseRupeesToPaise(a.balanceRupees);
        if (balance === null) {
          setManualError(`Account #${i + 1}: Enter a valid outstanding balance.`);
          return;
        }
        const isRevolving = a.account_type === 'credit_card' || a.account_type === 'credit_line';
        const limit = isRevolving && a.limitRupees.trim() ? parseRupeesToPaise(a.limitRupees) : null;
        if (isRevolving && a.limitRupees.trim() && limit === null) {
          setManualError(`Account #${i + 1}: Enter a valid credit limit.`);
          return;
        }
        const overdue = a.overdueRupees.trim() ? parseRupeesToPaise(a.overdueRupees) : null;
        const minPay = isRevolving && a.minimumRupees.trim() ? parseRupeesToPaise(a.minimumRupees) : null;
        const emi = !isRevolving && a.emiRupees.trim() ? parseRupeesToPaise(a.emiRupees) : null;

        parsedAccounts.push({
          account_key: a.account_key.trim().toLowerCase(),
          lender_alias: a.lender_alias.trim(),
          account_type: a.account_type,
          account_status: a.account_status,
          opening_date: a.opening_date,
          outstanding_balance_paise: balance,
          credit_limit_paise: limit,
          annual_interest_rate_pct: a.aprPct.trim() ? Number(a.aprPct) : null,
          overdue_amount_paise: overdue,
          minimum_payment_paise: minPay,
          emi_paise: emi,
          next_payment_due_date: a.next_payment_due_date.trim() || null,
          days_past_due: a.days_past_due.trim() ? Number(a.days_past_due) : null,
        });
      }

      const hasPaymentHistory = paymentsDue.trim() !== '' && paymentsOnTime.trim() !== '';

      initialSnapshot = {
        observation_date: observationDate,
        bureau_name: bureauName.trim() || null,
        bureau_score: bureauScore.trim() ? Number(bureauScore) : null,
        score_observation_date: scoreDate.trim() || null,
        monthly_repayment_budget_paise: budgetPaise,
        enquiries_last_6_months: enquiries6m.trim() ? Number(enquiries6m) : null,
        payment_history: hasPaymentHistory
          ? {
              payments_due: Number(paymentsDue),
              payments_on_time: Number(paymentsOnTime),
            }
          : null,
        accounts: parsedAccounts,
      };
    }

    setSubmittingManual(true);
    try {
      const created = await api.createProfile({
        display_name: displayName.trim(),
        financial_goal: financialGoal.trim(),
        initial_snapshot: initialSnapshot,
      });
      await refreshProfiles(created.id);
      selectProfile(created.id);
      navigate('/overview');
    } catch (err) {
      if (err instanceof ApiError) {
        setManualError(err.message);
        setManualNetworkError(err.code === 'network_error');
        setManualFields(err.fields);
      } else {
        setManualError('Unable to create profile.');
      }
    } finally {
      setSubmittingManual(false);
    }
  }

  return (
    <div className="min-h-screen bg-canvas text-ink">
      <header className="border-b border-border bg-surface">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-4 sm:px-8">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-pine text-leaf">
              <Compass className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h1 className="font-display text-lg font-bold text-pine leading-none">CreditPilot</h1>
              <p className="text-xs text-ink-muted">Better credit starts with a plan.</p>
            </div>
          </div>

          {profiles.length > 0 && (
            <Button variant="secondary" size="sm" onClick={() => navigate('/overview')}>
              Return to Workspace
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Button>
          )}
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-8 space-y-12">
        {/* Editorial Hero */}
        <section className="rounded-3xl bg-pine p-6 sm:p-10 text-white">
          <div className="max-w-2xl space-y-3">
            <Badge tone="leaf">Consumer Credit Planner</Badge>
            <h2 className="font-display text-2xl sm:text-4xl font-bold tracking-tight">
              Understand your credit. Compare repayment plans. Track real progress.
            </h2>
            <p className="text-sm sm:text-base text-white/80 leading-relaxed">
              Start with a fictional demo profile to explore every tool, or enter your own credit
              details using local account nicknames. CreditPilot never predicts bureau scores.
            </p>
          </div>
        </section>

        {/* Demo Personas */}
        <section aria-labelledby="personas-heading" className="space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h2
                id="personas-heading"
                className="font-display text-xl font-bold text-ink flex items-center gap-2"
              >
                <Sparkles className="h-5 w-5 text-pine" aria-hidden="true" />
                Explore a Demo Profile
              </h2>
              <p className="text-sm text-ink-muted">
                Four fictional Indian consumer profiles, clearly labelled as demo data.
              </p>
            </div>

            <label className="inline-flex items-center gap-2 text-xs font-medium text-ink cursor-pointer">
              <input
                type="checkbox"
                checked={freshDemo}
                onChange={(e) => setFreshDemo(e.target.checked)}
                className="h-4 w-4 rounded border-border-strong text-pine focus:ring-pine"
              />
              Use today&rsquo;s date (<code className="text-pine">fresh=true</code>)
            </label>
          </div>

          {templateError && (
            <ErrorBanner message={templateError} isNetworkError={templateNetworkError} />
          )}

          {loadingTemplates ? (
            <LoadingSkeleton rows={4} />
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {templates.map((tpl) => {
                const snap = tpl.initial_snapshot;
                const totalBalance = snap.accounts.reduce(
                  (sum, a) => sum + a.outstanding_balance_paise,
                  0
                );
                const isLoading = creatingTemplateId === tpl.template_id;
                const challenge =
                  PERSONA_CHALLENGES[tpl.template_id] ?? tpl.financial_goal;
                return (
                  <article
                    key={tpl.template_id}
                    className="flex flex-col justify-between rounded-2xl border border-border bg-surface p-5"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-2">
                            <h3 className="font-display text-lg font-bold text-ink">
                              {tpl.display_name}
                            </h3>
                            <Badge tone="synthetic">Demo profile</Badge>
                          </div>
                          <p className="mt-1 text-xs font-semibold text-pine">{challenge}</p>
                          <p className="mt-0.5 text-xs text-ink-muted">{tpl.financial_goal}</p>
                        </div>
                        <div className="text-right shrink-0">
                          <span className="text-[11px] uppercase tracking-wider text-ink-subtle block">
                            {snap.bureau_name ?? 'Bureau Score'}
                          </span>
                          <span className="font-display text-xl font-bold text-pine tabular-nums">
                            {snap.bureau_score ?? 'Unreported'}
                          </span>
                        </div>
                      </div>

                      <dl className="mt-4 grid grid-cols-3 gap-2 border-t border-border pt-3 text-xs">
                        <div>
                          <dt className="text-ink-subtle">Accounts</dt>
                          <dd className="mt-0.5 font-semibold text-ink tabular-nums">
                            {snap.accounts.length}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-ink-subtle">Total Balance</dt>
                          <dd className="mt-0.5 font-semibold text-ink tabular-nums">
                            {formatINR(totalBalance)}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-ink-subtle">Monthly Budget</dt>
                          <dd className="mt-0.5 font-semibold text-ink tabular-nums">
                            {formatINR(snap.monthly_repayment_budget_paise)}
                          </dd>
                        </div>
                      </dl>
                    </div>

                    <div className="mt-4 flex items-center justify-between pt-3 border-t border-border">
                      <span className="text-[11px] text-ink-subtle">
                        Fixture date: {formatDate(snap.observation_date)}
                      </span>
                      <Button
                        variant="accent"
                        size="sm"
                        loading={isLoading}
                        loadingLabel="Loading..."
                        disabled={creatingTemplateId !== null}
                        onClick={() => handleStartDemo(tpl.template_id)}
                      >
                        Explore {tpl.display_name}
                        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </Button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>

        {/* Manual Profile Creation — Hidden in Public Demo Mode */}
        {publicDemoMode ? (
          <section className="border-t border-border pt-8 text-xs text-ink-muted">
            <p>
              <strong>Public Demo Mode:</strong> Manual personal profile entry is disabled on this
              hosted demo so visitors only explore isolated synthetic personas. Run CreditPilot
              locally with <code>PUBLIC_DEMO_MODE=false</code> to enter your own credit records.
            </p>
          </section>
        ) : (
        <section
          aria-labelledby="manual-heading"
          className="border-t border-border pt-10 space-y-6"
        >
          <div>
            <h2
              id="manual-heading"
              className="font-display text-xl font-bold text-ink flex items-center gap-2"
            >
              <UserPlus className="h-5 w-5 text-pine" aria-hidden="true" />
              Create Your Own Profile
            </h2>
            <p className="text-sm text-ink-muted">
              Use local nicknames only—omit real account numbers or personal identification.
            </p>
          </div>

          {manualError && (
            <ErrorBanner
              message={manualError}
              isNetworkError={manualNetworkError}
              fields={manualFields}
            />
          )}

          <form
            onSubmit={handleManualSubmit}
            className="rounded-2xl border border-border bg-surface p-6 space-y-8"
          >
            {/* Section 1: Profile & Goal */}
            <div className="space-y-4">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-pine">
                1. Profile &amp; Goal
              </h3>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="manual-name" className="block text-xs font-medium text-ink mb-1">
                    Display Name *
                  </label>
                  <input
                    id="manual-name"
                    type="text"
                    required
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="e.g. Rohan"
                    className="w-full rounded-xl border border-border-strong bg-surface px-3 py-2 text-sm text-ink focus:border-pine focus:outline-none focus:ring-2 focus:ring-pine/25"
                  />
                </div>
                <div>
                  <label htmlFor="manual-goal" className="block text-xs font-medium text-ink mb-1">
                    Financial Goal *
                  </label>
                  <input
                    id="manual-goal"
                    type="text"
                    required
                    value={financialGoal}
                    onChange={(e) => setFinancialGoal(e.target.value)}
                    placeholder="e.g. Lower card utilization below 30%"
                    className="w-full rounded-xl border border-border-strong bg-surface px-3 py-2 text-sm text-ink focus:border-pine focus:outline-none focus:ring-2 focus:ring-pine/25"
                  />
                </div>
              </div>

              <label className="inline-flex items-center gap-2 text-sm font-medium text-ink cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeSnapshot}
                  onChange={(e) => setIncludeSnapshot(e.target.checked)}
                  className="h-4 w-4 rounded border-border-strong text-pine focus:ring-pine"
                />
                Include recorded credit information now
              </label>
            </div>

            {includeSnapshot && (
              <>
                {/* Section 2: Credit Summary & Budget */}
                <div className="space-y-4 border-t border-border pt-6">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-pine">
                    2. Credit Summary &amp; Monthly Budget
                  </h3>
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                    <div>
                      <label htmlFor="obs-date" className="block text-xs font-medium text-ink mb-1">
                        Record Date *
                      </label>
                      <input
                        id="obs-date"
                        type="date"
                        required
                        max={todayIso()}
                        value={observationDate}
                        onChange={(e) => setObservationDate(e.target.value)}
                        className="w-full rounded-xl border border-border-strong bg-surface px-3 py-2 text-sm text-ink focus:border-pine focus:outline-none"
                      />
                    </div>
                    <RupeeInput
                      id="manual-budget"
                      label="Monthly Repayment Budget (₹)"
                      value={budgetRupees}
                      onChange={setBudgetRupees}
                      placeholder="15000"
                    />
                    <div>
                      <label htmlFor="enquiries-6m" className="block text-xs font-medium text-ink mb-1">
                        Lender Enquiries (Last 6m)
                      </label>
                      <input
                        id="enquiries-6m"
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
                      <label htmlFor="pay-on-time" className="block text-xs font-medium text-ink mb-1">
                        Payments On Time (12m)
                      </label>
                      <input
                        id="pay-on-time"
                        type="number"
                        min={0}
                        value={paymentsOnTime}
                        onChange={(e) => setPaymentsOnTime(e.target.value)}
                        className="w-full rounded-xl border border-border-strong bg-surface px-3 py-2 text-sm text-ink tabular-nums focus:border-pine focus:outline-none"
                      />
                    </div>
                    <div>
                      <label htmlFor="pay-due" className="block text-xs font-medium text-ink mb-1">
                        Payments Due (12m)
                      </label>
                      <input
                        id="pay-due"
                        type="number"
                        min={0}
                        value={paymentsDue}
                        onChange={(e) => setPaymentsDue(e.target.value)}
                        className="w-full rounded-xl border border-border-strong bg-surface px-3 py-2 text-sm text-ink tabular-nums focus:border-pine focus:outline-none"
                      />
                    </div>
                    <div>
                      <label htmlFor="bureau-name" className="block text-xs font-medium text-ink mb-1">
                        Bureau Name (optional)
                      </label>
                      <input
                        id="bureau-name"
                        type="text"
                        value={bureauName}
                        onChange={(e) => setBureauName(e.target.value)}
                        placeholder="e.g. CIBIL"
                        className="w-full rounded-xl border border-border-strong bg-surface px-3 py-2 text-sm text-ink focus:border-pine focus:outline-none"
                      />
                    </div>
                    <div>
                      <label htmlFor="bureau-score" className="block text-xs font-medium text-ink mb-1">
                        Bureau Score (optional)
                      </label>
                      <input
                        id="bureau-score"
                        type="number"
                        min={300}
                        max={900}
                        value={bureauScore}
                        onChange={(e) => setBureauScore(e.target.value)}
                        placeholder="300-900"
                        className="w-full rounded-xl border border-border-strong bg-surface px-3 py-2 text-sm text-ink tabular-nums focus:border-pine focus:outline-none"
                      />
                    </div>
                    <div>
                      <label htmlFor="score-date" className="block text-xs font-medium text-ink mb-1">
                        Score Date (optional)
                      </label>
                      <input
                        id="score-date"
                        type="date"
                        value={scoreDate}
                        onChange={(e) => setScoreDate(e.target.value)}
                        className="w-full rounded-xl border border-border-strong bg-surface px-3 py-2 text-sm text-ink focus:border-pine focus:outline-none"
                      />
                    </div>
                  </div>
                </div>

                {/* Section 3: Accounts */}
                <div className="space-y-4 border-t border-border pt-6">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-pine">
                      3. Accounts ({accounts.length})
                    </h3>
                    <Button variant="secondary" size="sm" onClick={addAccount}>
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                      Add Account
                    </Button>
                  </div>

                  <div className="divide-y divide-border border-y border-border">
                    {accounts.map((acc, idx) => {
                      const isRevolving =
                        acc.account_type === 'credit_card' || acc.account_type === 'credit_line';
                      return (
                        <div key={idx} className="py-4 space-y-3">
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-semibold text-ink">
                              Account #{idx + 1}
                            </span>
                            {accounts.length > 1 && (
                              <button
                                type="button"
                                onClick={() => removeAccount(idx)}
                                aria-label={`Remove account ${idx + 1}`}
                                className="cp-hit-target inline-flex items-center gap-1 text-xs text-critical hover:underline"
                              >
                                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                                Remove
                              </button>
                            )}
                          </div>

                          <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                            <div>
                              <label className="block text-xs font-medium text-ink mb-1">
                                Account Key *
                              </label>
                              <input
                                type="text"
                                required
                                value={acc.account_key}
                                onChange={(e) =>
                                  updateAccount(idx, { account_key: e.target.value })
                                }
                                placeholder="everyday-card"
                                className="w-full rounded-xl border border-border-strong px-3 py-2 text-sm text-ink focus:border-pine focus:outline-none"
                              />
                            </div>
                            <div>
                              <label className="block text-xs font-medium text-ink mb-1">
                                Lender Nickname *
                              </label>
                              <input
                                type="text"
                                required
                                value={acc.lender_alias}
                                onChange={(e) =>
                                  updateAccount(idx, { lender_alias: e.target.value })
                                }
                                placeholder="Maple Bank"
                                className="w-full rounded-xl border border-border-strong px-3 py-2 text-sm text-ink focus:border-pine focus:outline-none"
                              />
                            </div>
                            <div>
                              <label className="block text-xs font-medium text-ink mb-1">
                                Account Type
                              </label>
                              <select
                                value={acc.account_type}
                                onChange={(e) =>
                                  updateAccount(idx, {
                                    account_type: e.target.value as AccountType,
                                  })
                                }
                                className="w-full rounded-xl border border-border-strong bg-surface px-3 py-2 text-sm text-ink focus:border-pine focus:outline-none"
                              >
                                <option value="credit_card">Credit Card</option>
                                <option value="credit_line">Credit Line</option>
                                <option value="personal_loan">Personal Loan</option>
                                <option value="home_loan">Home Loan</option>
                                <option value="auto_loan">Auto Loan</option>
                                <option value="education_loan">Education Loan</option>
                                <option value="other_installment">Other Installment</option>
                              </select>
                            </div>
                            <div>
                              <label className="block text-xs font-medium text-ink mb-1">
                                Opening Date *
                              </label>
                              <input
                                type="date"
                                required
                                value={acc.opening_date}
                                onChange={(e) =>
                                  updateAccount(idx, { opening_date: e.target.value })
                                }
                                className="w-full rounded-xl border border-border-strong px-3 py-2 text-sm text-ink focus:border-pine focus:outline-none"
                              />
                            </div>
                          </div>

                          <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                            <RupeeInput
                              id={`acc-bal-${idx}`}
                              label="Outstanding Balance"
                              required
                              value={acc.balanceRupees}
                              onChange={(v) => updateAccount(idx, { balanceRupees: v })}
                            />
                            {isRevolving ? (
                              <RupeeInput
                                id={`acc-lim-${idx}`}
                                label="Credit Limit"
                                value={acc.limitRupees}
                                onChange={(v) => updateAccount(idx, { limitRupees: v })}
                              />
                            ) : (
                              <RupeeInput
                                id={`acc-emi-${idx}`}
                                label="Monthly EMI"
                                value={acc.emiRupees}
                                onChange={(v) => updateAccount(idx, { emiRupees: v })}
                              />
                            )}
                            {isRevolving && (
                              <RupeeInput
                                id={`acc-min-${idx}`}
                                label="Minimum Payment"
                                value={acc.minimumRupees}
                                onChange={(v) => updateAccount(idx, { minimumRupees: v })}
                              />
                            )}
                            <div>
                              <label className="block text-xs font-medium text-ink mb-1">
                                APR (%)
                              </label>
                              <input
                                type="number"
                                step="0.1"
                                min={0}
                                value={acc.aprPct}
                                onChange={(e) => updateAccount(idx, { aprPct: e.target.value })}
                                className="w-full rounded-xl border border-border-strong px-3 py-2 text-sm text-ink tabular-nums focus:border-pine focus:outline-none"
                              />
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </>
            )}

            <div className="flex justify-end">
              <Button type="submit" loading={submittingManual} loadingLabel="Creating profile...">
                Create Profile &amp; Open Overview
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Button>
            </div>
          </form>
        </section>
        )}
      </main>
    </div>
  );
}
