import { useState } from 'react';
import { Download, RefreshCw } from 'lucide-react';
import { api, ApiError } from '../../api/client';
import { Button } from './Button';
import type { StrategyName } from '../../types/api';

interface ReportDownloadButtonProps {
  profileId: number;
  snapshotId?: number | null;
  strategy?: StrategyName | null;
  budgetPaise?: number | null;
  horizonDays?: number | null;
  label?: string;
}

export function ReportDownloadButton({
  profileId,
  snapshotId,
  strategy,
  budgetPaise,
  horizonDays,
  label = 'Download Plan PDF',
}: ReportDownloadButtonProps) {
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleDownload() {
    setDownloading(true);
    setError(null);
    try {
      await api.downloadReportPdf(profileId, {
        snapshot_id: snapshotId,
        strategy,
        budget_paise: budgetPaise,
        horizon_days: horizonDays,
      });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to download PDF report.');
    } finally {
      setDownloading(false);
    }
  }

  return (
    <div className="inline-flex flex-col items-start sm:items-end gap-1.5">
      <Button
        variant="secondary"
        size="md"
        loading={downloading}
        loadingLabel="Generating PDF..."
        onClick={() => void handleDownload()}
      >
        <Download className="h-4 w-4" aria-hidden="true" />
        {label}
      </Button>
      {error && (
        <div className="flex items-center gap-2 text-xs text-critical" role="alert">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => void handleDownload()}
            className="inline-flex items-center gap-1 font-medium text-pine hover:underline"
          >
            <RefreshCw className="h-3 w-3" aria-hidden="true" />
            Retry
          </button>
        </div>
      )}
    </div>
  );
}
