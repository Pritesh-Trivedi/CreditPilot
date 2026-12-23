import { FlaskConical, Info } from 'lucide-react';
import { Badge } from './Badge';
import { formatDate } from '../../lib/format';
import type { DataSource } from '../../types/api';

interface ProvenanceBannerProps {
  source: DataSource;
  observationDate: string;
  bureauName?: string | null;
  bureauScore?: number | null;
  scoreObservationDate?: string | null;
  isHypothetical?: boolean;
  hypotheticalNote?: string;
}

export function ProvenanceBanner({
  source,
  observationDate,
  bureauName,
  bureauScore,
  scoreObservationDate,
  isHypothetical = false,
  hypotheticalNote,
}: ProvenanceBannerProps) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-y border-border py-2.5 text-xs text-ink-muted">
      <div className="flex flex-wrap items-center gap-2.5">
        <Badge tone={source === 'synthetic' ? 'synthetic' : 'manual'}>
          {source === 'synthetic' ? 'Demo profile' : 'Your credit record'}
        </Badge>
        <span>
          Recorded <strong className="font-medium text-ink">{formatDate(observationDate)}</strong>
        </span>
        <span className="text-border-strong" aria-hidden="true">
          ·
        </span>
        {bureauScore !== null && bureauScore !== undefined ? (
          <span>
            {bureauName ?? 'Bureau'} score:{' '}
            <strong className="font-medium text-ink tabular-nums">{bureauScore}</strong>
            {scoreObservationDate ? ` (${formatDate(scoreObservationDate)})` : ''}
          </span>
        ) : (
          <span className="inline-flex items-center gap-1">
            <Info className="h-3.5 w-3.5 text-ink-subtle" aria-hidden="true" />
            No bureau score recorded
          </span>
        )}
      </div>

      {isHypothetical && (
        <span className="inline-flex items-center gap-1.5 text-warning font-medium">
          <FlaskConical className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          {hypotheticalNote ?? 'Hypothetical scenario · Does not change saved records'}
        </span>
      )}
    </div>
  );
}
