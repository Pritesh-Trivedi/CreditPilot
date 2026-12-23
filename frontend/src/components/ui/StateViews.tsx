import React from 'react';
import { AlertCircle, RefreshCw, WifiOff } from 'lucide-react';
import { Button } from './Button';
import type { FieldError } from '../../types/api';

export function LoadingSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Loading content">
      <div className="h-8 w-56 rounded-lg bg-border/60 animate-pulse" />
      <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: rows }).map((_, i) => (
          <div key={i} className="h-28 rounded-xl bg-surface/70 p-4 animate-pulse">
            <div className="h-3 w-24 rounded bg-border/80" />
            <div className="mt-4 h-6 w-36 rounded bg-border/60" />
            <div className="mt-3 h-3 w-44 rounded bg-border/50" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function ErrorBanner({
  title,
  message,
  fields,
  isNetworkError = false,
  onRetry,
}: {
  title?: string;
  message: string;
  fields?: FieldError[];
  isNetworkError?: boolean;
  onRetry?: () => void;
}) {
  const hasFieldErrors = Boolean(fields && fields.length > 0);
  const resolvedTitle =
    title ??
    (isNetworkError
      ? 'Connection issue'
      : hasFieldErrors
        ? 'Please check the highlighted details'
        : 'Unable to load data');

  return (
    <div
      role="alert"
      className="rounded-xl border border-critical-border bg-critical-soft p-4 text-sm text-critical"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-2.5">
          {isNetworkError ? (
            <WifiOff className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          ) : (
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          )}
          <div>
            <p className="font-semibold text-ink">{resolvedTitle}</p>
            <p className="mt-0.5 text-ink-muted">{message}</p>
            {hasFieldErrors && (
              <ul className="mt-2 list-disc pl-5 space-y-1 text-xs text-critical">
                {fields!.map((f, idx) => (
                  <li key={idx}>
                    <span className="font-medium">{f.location.join(' → ')}:</span> {f.message}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
        {onRetry && (
          <Button variant="secondary" size="sm" onClick={onRetry} className="shrink-0">
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Retry
          </Button>
        )}
      </div>
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
  icon,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
  icon?: React.ReactNode;
}) {
  return (
    <div className="border-y border-border py-12 text-center">
      {icon && (
        <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-pine-soft text-pine">
          {icon}
        </div>
      )}
      <h2 className="font-display text-lg font-semibold text-ink">{title}</h2>
      <p className="mx-auto mt-1.5 max-w-md text-sm text-ink-muted">{description}</p>
      {action && <div className="mt-5 flex justify-center">{action}</div>}
    </div>
  );
}
