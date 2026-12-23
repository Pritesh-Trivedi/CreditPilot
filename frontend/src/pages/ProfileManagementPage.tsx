import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, Plus, Save, Users } from 'lucide-react';
import { api, ApiError } from '../api/client';
import { useWorkspace } from '../context/WorkspaceContext';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { ErrorBanner, LoadingSkeleton } from '../components/ui/StateViews';
import { formatDate, formatDateTime } from '../lib/format';
import type { FieldError } from '../types/api';

export function ProfileManagementPage() {
  const {
    profiles,
    activeProfile,
    activeProfileId,
    snapshots,
    selectedSnapshotId,
    loadingProfiles,
    selectProfile,
    selectSnapshot,
    refreshProfiles,
    bumpDataVersion,
  } = useWorkspace();

  const [displayName, setDisplayName] = useState('');
  const [financialGoal, setFinancialGoal] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isNetworkError, setIsNetworkError] = useState(false);
  const [fields, setFields] = useState<FieldError[]>([]);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  useEffect(() => {
    if (activeProfile) {
      setDisplayName(activeProfile.display_name);
      setFinancialGoal(activeProfile.financial_goal);
      setError(null);
      setIsNetworkError(false);
      setFields([]);
      setSavedNotice(null);
    }
  }, [activeProfile]);

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    if (!activeProfile) return;
    setError(null);
    setIsNetworkError(false);
    setFields([]);
    setSavedNotice(null);

    if (!displayName.trim() || !financialGoal.trim()) {
      setError('Display name and financial goal cannot be empty.');
      return;
    }

    setSaving(true);
    try {
      await api.patchProfile(activeProfile.id, {
        display_name: displayName.trim(),
        financial_goal: financialGoal.trim(),
      });
      await refreshProfiles(activeProfile.id);
      bumpDataVersion();
      setSavedNotice('Profile updated. Future credit updates will use this updated goal.');
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
        setIsNetworkError(err.code === 'network_error');
        setFields(err.fields);
      } else {
        setError('Unable to update profile.');
      }
    } finally {
      setSaving(false);
    }
  }

  if (loadingProfiles) {
    return <LoadingSkeleton rows={3} />;
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-ink flex items-center gap-2.5">
            <Users className="h-6 w-6 text-pine" aria-hidden="true" />
            Profiles
          </h1>
          <p className="mt-1 text-sm text-ink-muted">
            Switch between demo and personal profiles, update your goal, or pick a recorded date.
          </p>
        </div>

        <Link to="/onboarding">
          <Button variant="accent" size="md">
            <Plus className="h-4 w-4" aria-hidden="true" />
            Add Demo or Manual Profile
          </Button>
        </Link>
      </div>

      {/* Active Profile Editor */}
      {activeProfile && (
        <section className="rounded-2xl border border-border bg-surface p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-bold text-ink">
              Active Profile ({activeProfile.display_name})
            </h2>
            <Badge tone={activeProfile.source === 'synthetic' ? 'synthetic' : 'manual'}>
              {activeProfile.source === 'synthetic' ? 'Demo profile' : 'Personal'}
            </Badge>
          </div>

          {error && (
            <ErrorBanner message={error} isNetworkError={isNetworkError} fields={fields} />
          )}
          {savedNotice && (
            <div className="rounded-xl border border-pine/20 bg-leaf-soft px-4 py-2.5 text-xs font-medium text-pine flex items-center gap-2">
              <Check className="h-4 w-4" aria-hidden="true" />
              {savedNotice}
            </div>
          )}

          <form onSubmit={handleSaveProfile} className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="edit-name" className="block text-xs font-medium text-ink mb-1">
                  Display Name *
                </label>
                <input
                  id="edit-name"
                  type="text"
                  required
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="w-full rounded-xl border border-border-strong bg-surface px-3 py-2 text-sm text-ink focus:border-pine focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="edit-goal" className="block text-xs font-medium text-ink mb-1">
                  Financial Goal *
                </label>
                <input
                  id="edit-goal"
                  type="text"
                  required
                  value={financialGoal}
                  onChange={(e) => setFinancialGoal(e.target.value)}
                  className="w-full rounded-xl border border-border-strong bg-surface px-3 py-2 text-sm text-ink focus:border-pine focus:outline-none"
                />
              </div>
            </div>

            {snapshots.length > 0 && (
              <div>
                <label htmlFor="active-snap" className="block text-xs font-medium text-ink mb-1">
                  Selected Credit Record
                </label>
                <select
                  id="active-snap"
                  value={selectedSnapshotId ?? snapshots[0]?.id ?? ''}
                  onChange={(e) => selectSnapshot(Number(e.target.value))}
                  className="w-full sm:w-80 rounded-xl border border-border-strong bg-surface px-3 py-2 text-sm text-ink focus:border-pine focus:outline-none"
                >
                  {snapshots.map((s, i) => (
                    <option key={s.id} value={s.id}>
                      {formatDate(s.observation_date)}
                      {i === 0 ? ' (Latest)' : ''} — {s.accounts.length} accounts
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="flex justify-end">
              <Button type="submit" loading={saving} loadingLabel="Saving...">
                <Save className="h-4 w-4" aria-hidden="true" />
                Save Changes
              </Button>
            </div>
          </form>
        </section>
      )}

      {/* All Profiles List */}
      <section className="space-y-3">
        <h2 className="font-display text-lg font-bold text-ink">
          All Profiles ({profiles.length})
        </h2>

        <div className="divide-y divide-border border-y border-border">
          {profiles.map((p) => {
            const isActive = p.id === activeProfileId;
            return (
              <article
                key={p.id}
                className="py-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-display text-base font-bold text-ink">{p.display_name}</h3>
                    <Badge tone={p.source === 'synthetic' ? 'synthetic' : 'manual'}>
                      {p.source === 'synthetic' ? 'Demo profile' : 'Personal'}
                    </Badge>
                    {isActive && <Badge tone="pine">Active</Badge>}
                  </div>
                  <p className="text-sm text-ink-muted">{p.financial_goal}</p>
                  <p className="text-[11px] text-ink-subtle">
                    Created {formatDateTime(p.created_at)}
                  </p>
                </div>

                <Button
                  variant={isActive ? 'primary' : 'secondary'}
                  size="sm"
                  onClick={() => selectProfile(p.id)}
                >
                  {isActive ? 'Active Profile' : 'Switch to Profile'}
                </Button>
              </article>
            );
          })}
        </div>
      </section>
    </div>
  );
}
