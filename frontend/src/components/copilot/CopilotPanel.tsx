import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  ArrowRight,
  Bot,
  Info,
  RefreshCw,
  Send,
  ShieldCheck,
  X,
} from 'lucide-react';
import { api, ApiError } from '../../api/client';
import { useWorkspace } from '../../context/WorkspaceContext';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Disclosure } from '../ui/Disclosure';
import { formatDate } from '../../lib/format';
import type {
  AppPage,
  AssistantResponse,
  AssistantStatus,
  ConversationTurn,
} from '../../types/api';

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  response?: AssistantResponse;
}

const PAGE_MAP: Record<string, { page: AppPage; label: string; prompts: string[] }> = {
  '/overview': {
    page: 'overview',
    label: 'Overview',
    prompts: [
      'What should I focus on first?',
      'How much discretionary room is in my budget?',
      'Explain my reported score and utilization.',
    ],
  },
  '/health': {
    page: 'health',
    label: 'Credit Health',
    prompts: [
      'Which credit factor needs attention most?',
      'Is any information missing from my profile?',
      'How is revolving utilization calculated?',
    ],
  },
  '/improve': {
    page: 'improve',
    label: 'My Plan',
    prompts: [
      'Why is my top action ranked first?',
      'What should I verify at Day 30 and Day 60?',
      'Does marking an action complete verify it?',
    ],
  },
  '/repayment-lab': {
    page: 'repayment_lab',
    label: 'Repayment Lab',
    prompts: [
      'Explain the four strategy trade-offs.',
      'Why are obligations paid before extra card paydowns?',
      'Do I have any contractual funding gap?',
    ],
  },
  '/loans': {
    page: 'loans',
    label: 'Loan Savings',
    prompts: [
      'How do switching fees affect break-even?',
      'What assumptions does the loan calculator use?',
    ],
  },
  '/journey': {
    page: 'journey',
    label: 'Credit Journey',
    prompts: [
      'What changes should I track over time?',
      'Why are trends hidden for a single observation?',
    ],
  },
  '/profiles': {
    page: 'profiles',
    label: 'Profiles',
    prompts: [
      'How are demo profiles separated from personal ones?',
      'What happens when I update my financial goal?',
    ],
  },
};

export function CopilotPanel({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const { pathname } = useLocation();
  const { activeProfile, activeSnapshot, copilotContext } = useWorkspace();

  const [status, setStatus] = useState<AssistantStatus | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [question, setQuestion] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastFailedQuestion, setLastFailedQuestion] = useState<string | null>(null);
  const [manualConsent, setManualConsent] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const endRef = useRef<HTMLDivElement | null>(null);

  const pageMeta = useMemo(
    () => PAGE_MAP[pathname] ?? PAGE_MAP['/overview'],
    [pathname]
  );

  useEffect(() => {
    const controller = new AbortController();
    api
      .getAssistantStatus(controller.signal)
      .then((s) => setStatus(s))
      .catch(() => {
        // Status check failure still allows deterministic fallback
      });
    return () => controller.abort();
  }, []);

  // Reset conversation and consent when switching profiles or observations
  useEffect(() => {
    abortRef.current?.abort();
    setMessages([]);
    setQuestion('');
    setError(null);
    setLastFailedQuestion(null);
    setManualConsent(false);
    setLoading(false);
  }, [activeProfile?.id, activeSnapshot?.id]);

  useEffect(() => {
    const log = endRef.current?.parentElement;
    if (log) log.scrollTop = log.scrollHeight;
  }, [messages, loading]);

  useEffect(() => {
    if (open) closeRef.current?.focus({ preventScroll: true });
  }, [open]);

  async function sendQuestion(rawText: string) {
    const trimmed = rawText.trim();
    if (!trimmed || !activeProfile || loading) return;

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: trimmed,
    };

    const historyTurns: ConversationTurn[] = messages.slice(-6).map((m) => ({
      role: m.role,
      content: m.text.slice(0, 600),
    }));

    setMessages((prev) => [...prev, userMsg]);
    setQuestion('');
    setError(null);
    setLastFailedQuestion(null);
    setLoading(true);

    try {
      const resp = await api.askAssistant(
        activeProfile.id,
        {
          question: trimmed,
          snapshot_id: activeSnapshot?.id ?? null,
          current_page: pageMeta.page,
          selected_strategy: copilotContext.selectedStrategy ?? null,
          scenario_budget_paise: copilotContext.scenarioBudgetPaise ?? null,
          scenario_horizon_days: copilotContext.scenarioHorizonDays ?? 30,
          custom_repayments_paise: copilotContext.customRepaymentsPaise ?? null,
          loan_scenario: pageMeta.page === 'loans' ? (copilotContext.loanScenario ?? null) : null,
          history: historyTurns,
          external_ai_consent: activeProfile.source === 'manual' ? manualConsent : false,
        },
        controller.signal
      );

      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          text: resp.answer,
          response: resp,
        },
      ]);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setError(err instanceof ApiError ? err.message : 'Unable to reach Credit Copilot.');
      setLastFailedQuestion(trimmed);
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    void sendQuestion(question);
  }

  if (!open) return null;

  const isManual = activeProfile?.source === 'manual';
  const groqAvailable = status?.mode_for_demo === 'groq';

  return (
    <aside
      aria-label="Credit Copilot"
      className="fixed inset-0 z-50 lg:z-auto lg:w-[340px] xl:w-96 lg:shrink-0 border-l border-border bg-surface flex flex-col h-dvh lg:h-screen lg:sticky lg:top-0"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3.5">
        <div className="flex items-center gap-2 min-w-0">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-pine text-leaf shrink-0">
            <Bot className="h-4 w-4" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h2 className="font-display text-sm font-bold text-ink leading-tight">
              Credit Copilot
            </h2>
            <p className="text-[11px] text-ink-subtle truncate">
              {activeProfile
                ? `${activeProfile.display_name} · ${pageMeta.label}`
                : 'Select a profile'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <Badge tone={groqAvailable && (!isManual || manualConsent) ? 'leaf' : 'neutral'}>
            {groqAvailable && (!isManual || manualConsent) ? 'AI available' : 'Local Guidance'}
          </Badge>
          <button
            type="button"
            onClick={onClose}
            ref={closeRef}
            aria-label="Close Credit Copilot"
            className="cp-hit-target rounded-lg p-1.5 text-ink-muted hover:bg-canvas"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Active Context & Privacy Consent Bar */}
      {activeProfile && (
        <div className="border-b border-border bg-canvas/70 px-4 py-2.5 text-[11px] text-ink-muted space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span>
              {activeProfile.source === 'synthetic' ? 'Demo profile' : 'Personal profile'}
              {activeSnapshot ? ` · ${formatDate(activeSnapshot.observation_date)}` : ''}
            </span>
            {messages.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  abortRef.current?.abort();
                  setLoading(false);
                  setLastFailedQuestion(null);
                  setMessages([]);
                  setError(null);
                }}
                className="text-pine hover:underline font-medium"
              >
                Clear chat
              </button>
            )}
          </div>

          {isManual && groqAvailable && (
            <label className="flex items-start gap-2 text-[11px] text-ink cursor-pointer">
              <input
                type="checkbox"
                checked={manualConsent}
                onChange={(e) => setManualConsent(e.target.checked)}
                className="mt-0.5 h-3.5 w-3.5 rounded border-border-strong text-pine focus:ring-pine"
              />
              <span>
                Allow sending anonymized credit summary (no name or lender aliases) to Groq AI.
                Otherwise local deterministic guidance is used.
              </span>
            </label>
          )}
        </div>
      )}

      {/* Conversation Area */}
      <div role="log" aria-label="Conversation" className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 py-4 space-y-4">
        {!activeProfile ? (
          <div className="py-8 text-center text-xs text-ink-muted">
            Select or create a profile to ask questions about your credit plan.
          </div>
        ) : messages.length === 0 ? (
          <div className="space-y-4">
            <p className="font-semibold text-sm text-pine">Questions about {pageMeta.label}</p>
            <div className="space-y-2">
              {pageMeta.prompts.map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => void sendQuestion(p)}
                  className="w-full text-left rounded-xl border border-border bg-canvas px-3 py-2 text-xs font-medium text-ink hover:border-pine/40 hover:bg-pine-soft/40 transition-colors"
                >
                  {p}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((m) => (
            <div
              key={m.id}
              className={m.role === 'user' ? 'flex justify-end' : 'space-y-2.5'}
            >
              {m.role === 'user' ? (
                <div className="max-w-[85%] rounded-2xl rounded-br-sm bg-pine px-3.5 py-2 text-xs text-white leading-relaxed">
                  {m.text}
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge tone={m.response?.mode === 'groq' ? 'leaf' : 'neutral'}>
                      {m.response?.mode === 'groq'
                        ? `Live AI · ${m.response.model ?? 'Groq'}`
                        : 'Local deterministic guidance'}
                    </Badge>
                    {m.response?.fallback_reason && (
                      <span className="text-xs text-ink-subtle">
                        ({m.response.fallback_reason.replace(/_/g, ' ')})
                      </span>
                    )}
                  </div>

                  <p className="whitespace-pre-line text-sm text-ink leading-relaxed">
                    {m.text.replace(/\*\*/g, '')}
                  </p>

                  {m.response && m.response.evidence_items.length > 0 && (
                    <dl className="divide-y divide-border border-y border-border text-xs">
                      {m.response.evidence_items.map((ev) => (
                        <div key={ev.id} className="py-2">
                          <dt className="text-ink-subtle">{ev.label}</dt>
                          <dd className="mt-0.5 font-medium text-ink tabular-nums leading-relaxed">
                            {ev.value}
                          </dd>
                        </div>
                      ))}
                    </dl>
                  )}

                  {m.response && m.response.suggested_next_actions.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {m.response.suggested_next_actions.map((act, idx) => (
                        <Link
                          key={idx}
                          to={act.route}
                          onClick={() => { if (window.innerWidth < 1024) onClose(); }}
                          className="inline-flex items-center gap-1 rounded-lg border border-border-strong bg-surface px-2.5 py-1 text-[11px] font-medium text-pine hover:bg-pine-soft/60"
                        >
                          <span>{act.title}</span>
                          <ArrowRight className="h-3 w-3" aria-hidden="true" />
                        </Link>
                      ))}
                    </div>
                  )}

                  {m.response && m.response.follow_up_questions.length > 0 && (
                    <div className="space-y-1">
                      {m.response.follow_up_questions.map((fq, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => void sendQuestion(fq)}
                          className="block text-left text-[11px] text-pine hover:underline"
                        >
                          → {fq}
                        </button>
                      ))}
                    </div>
                  )}

                  {m.response && (
                    <Disclosure label="Privacy & limitations">
                      <div className="text-xs text-ink-subtle space-y-1">
                        <p className="flex items-center gap-1">
                          <ShieldCheck className="h-3 w-3 text-pine shrink-0" aria-hidden="true" />
                          <span>{m.response.privacy_notice}</span>
                        </p>
                        {m.response.limitations.map((lim, i) => (
                          <p key={i} className="flex items-start gap-1">
                            <Info className="h-3 w-3 mt-0.5 shrink-0" aria-hidden="true" />
                            <span>{lim}</span>
                          </p>
                        ))}
                      </div>
                    </Disclosure>
                  )}
                </div>
              )}
            </div>
          ))
        )}

        {loading && (
          <div className="text-xs text-ink-subtle animate-pulse" aria-live="polite">
            Checking the selected record…
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="rounded-xl border border-critical-border bg-critical-soft p-3 text-xs text-critical space-y-2"
          >
            <p>{error}</p>
            {lastFailedQuestion && (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => void sendQuestion(lastFailedQuestion)}
              >
                <RefreshCw className="h-3 w-3" aria-hidden="true" />
                Retry
              </Button>
            )}
          </div>
        )}

        <div ref={endRef} />
      </div>

      {/* Input Footer */}
      <form onSubmit={handleSubmit} className="border-t border-border p-3 space-y-2">
        <div className="flex items-center gap-2">
          <input
            type="text"
            maxLength={800}
            disabled={!activeProfile || loading}
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder={
              activeProfile
                ? 'Ask about your factors, plan, or strategies...'
                : 'Select a profile first'
            }
            aria-label="Ask Credit Copilot"
            className="flex-1 rounded-xl border border-border-strong bg-surface px-3 py-2 text-xs text-ink placeholder:text-ink-subtle focus:border-pine focus:outline-none focus:ring-2 focus:ring-pine/20 disabled:bg-canvas"
          />
          <Button
            type="submit"
            size="sm"
            disabled={!activeProfile || !question.trim() || loading}
            aria-label="Send question"
          >
            <Send className="h-3.5 w-3.5" aria-hidden="true" />
          </Button>
        </div>
        <p className="text-xs text-ink-subtle">
          Keep personal details out of questions. No score predictions.
        </p>
      </form>
    </aside>
  );
}
