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
  pine: 'bg-pine-soft text-pine border-pine/15',
  leaf: 'bg-leaf-soft text-pine border-pine/20',
  neutral: 'bg-canvas text-ink-muted border-border',
  warning: 'bg-warning-soft text-warning border-warning-border',
  critical: 'bg-critical-soft text-critical border-critical-border',
  synthetic: 'bg-[#EEF3F8] text-[#284B6E] border-[#CBD9E6]',
  manual: 'bg-leaf-soft text-pine border-pine/20',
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
      className={`inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-full border px-2.5 py-0.5 text-xs font-medium leading-tight ${TONE_CLASSES[tone]} ${className}`}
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
  if (['moderate', 'partial', 'short', 'review', 'upcoming', 'descriptive'].includes(s)) {
    return 'warning';
  }
  if (['arrears', 'overdue', 'high', 'very_high', 'over_limit', 'missing'].includes(s)) {
    return 'critical';
  }
  return 'neutral';
}
