import React from 'react';

export type BadgeTone =
  | 'pine'
  | 'leaf'
  | 'neutral'
  | 'warning'
  | 'critical'
  | 'synthetic'
  | 'manual';

const TONE_CLASSES: Record<BadgeTone, string> = {
  pine: 'bg-pine-soft text-pine',
  leaf: 'bg-leaf-soft text-pine',
  neutral: 'bg-canvas text-ink-muted',
  warning: 'bg-warning-soft text-warning',
  critical: 'bg-critical-soft text-critical',
  synthetic: 'bg-[#EEF3F8] text-[#284B6E]',
  manual: 'bg-leaf-soft text-pine',
};

export function Badge({
  tone = 'neutral',
  children,
  className = '',
}: {
  tone?: BadgeTone;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1 max-w-full rounded-md px-2 py-0.5 text-xs font-medium leading-tight ${TONE_CLASSES[tone]} ${className}`}
    >
      {children}
    </span>
  );
}

export function toneForFactorStatus(status: string): BadgeTone {
  const s = status.toLowerCase();
  if (['on_time', 'healthy', 'established', 'complete', 'observed'].includes(s)) {
    return 'leaf';
  }
  if (['moderate', 'partial', 'short_history', 'frequent', 'review', 'upcoming'].includes(s)) {
    return 'warning';
  }
  if (['missed_payments', 'arrears', 'overdue', 'high', 'very_high', 'over_limit'].includes(s)) {
    return 'critical';
  }
  return 'neutral';
}
