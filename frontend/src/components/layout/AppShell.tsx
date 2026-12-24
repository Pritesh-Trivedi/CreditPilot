import { useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  Activity,
  Bot,
  Calculator,
  Compass,
  History,
  LayoutDashboard,
  ListChecks,
  Menu,
  Plus,
  SlidersHorizontal,
  Users,
  X,
} from 'lucide-react';
import { useWorkspace } from '../../context/WorkspaceContext';
import { CopilotPanel } from '../copilot/CopilotPanel';
import { ErrorBanner } from '../ui/StateViews';
import { Badge } from '../ui/Badge';
import { formatDate } from '../../lib/format';

const NAV_ITEMS = [
  { to: '/overview', label: 'Overview', icon: LayoutDashboard },
  { to: '/health', label: 'Credit Health', icon: Activity },
  { to: '/improve', label: 'My Plan', icon: ListChecks },
  { to: '/repayment-lab', label: 'Repayment Lab', icon: SlidersHorizontal },
  { to: '/loans', label: 'Loan Savings', icon: Calculator },
  { to: '/journey', label: 'Credit Journey', icon: History },
  { to: '/profiles', label: 'Profiles', icon: Users },
];

export function AppShell() {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [copilotOpen, setCopilotOpen] = useState(false);
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [compact, setCompact] = useState(() => window.innerWidth < 1024);
  useEffect(() => {
    const media = window.matchMedia('(max-width: 1023px)');
    const resize = () => {
      setCompact(media.matches);
      if (!media.matches) setMobileOpen(false);
    };
    media.addEventListener('change', resize);
    return () => media.removeEventListener('change', resize);
  }, []);
  const menuButton = useRef<HTMLButtonElement>(null);
  const copilotButton = useRef<HTMLButtonElement>(null);
  useEffect(() => { window.scrollTo(0, 0); }, [pathname]);
  useEffect(() => {
    if (!mobileOpen && !copilotOpen) return;
    function escape(event: KeyboardEvent) {
      if (event.key !== 'Escape') return;
      if (mobileOpen) {
        setMobileOpen(false);
        requestAnimationFrame(() => menuButton.current?.focus());
      } else {
        setCopilotOpen(false);
        requestAnimationFrame(() => copilotButton.current?.focus());
      }
    }
    window.addEventListener('keydown', escape);
    return () => window.removeEventListener('keydown', escape);
  }, [mobileOpen, copilotOpen]);
  const {
    profileError, snapshotError, refreshProfiles, refreshSnapshots,
    profiles,
    activeProfileId,
    activeProfile,
    snapshots,
    selectedSnapshotId,
    selectProfile,
    selectSnapshot,
  } = useWorkspace();

  const renderNavLinks = (onNavigate?: () => void) => (
    <nav aria-label="Primary navigation" className="space-y-1">
      {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
        <NavLink
          key={to}
          to={to}
          onClick={onNavigate}
          className={({ isActive }) =>
            `flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors duration-150 ${
              isActive
                ? 'bg-pine text-white'
                : 'text-ink-muted hover:bg-pine-soft/70 hover:text-pine'
            }`
          }
        >
          <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{label}</span>
        </NavLink>
      ))}
    </nav>
  );

  return (
    <div className="min-h-screen bg-canvas text-ink flex flex-col lg:flex-row">
      {/* Desktop Sidebar (~240px) */}
      <aside className="hidden lg:flex lg:w-60 lg:flex-col lg:fixed lg:inset-y-0 border-r border-border bg-surface">
        <div className="flex h-16 items-center gap-2.5 px-5 border-b border-border">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-pine text-leaf">
            <Compass className="h-4 w-4" aria-hidden="true" />
          </div>
          <div>
            <span className="font-display text-xl font-bold tracking-tight text-pine block leading-none">
              CreditPilot
            </span>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
          {renderNavLinks()}

          <div className="border-t border-border pt-4">
            <button
              type="button"
              onClick={() => navigate('/onboarding')}
              className="cp-btn-press flex w-full items-center justify-center gap-2 rounded-xl border border-border-strong bg-canvas px-3 py-2 text-xs font-medium text-ink hover:bg-pine-soft hover:text-pine"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              Add profile
            </button>
          </div>
        </div>

        <div className="border-t border-border px-4 py-3 text-[11px] leading-relaxed text-ink-subtle">
          Educational planning tools only. Bureau score changes are never predicted.
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div
            className="fixed inset-0 bg-ink/40"
            onClick={() => setMobileOpen(false)}
            aria-hidden="true"
          />
          <aside className="fixed inset-y-0 left-0 w-72 max-w-[85vw] bg-surface border-r border-border flex flex-col z-10">
            <div className="flex h-16 items-center justify-between px-4 border-b border-border">
              <div className="flex items-center gap-2">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-pine text-leaf">
                  <Compass className="h-4 w-4" aria-hidden="true" />
                </div>
                <span className="font-display text-base font-bold text-pine">CreditPilot</span>
              </div>
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                autoFocus
                aria-label="Close navigation menu"
                className="cp-hit-target rounded-lg p-1.5 text-ink-muted hover:bg-canvas"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-3 space-y-4">
              {renderNavLinks(() => setMobileOpen(false))}
              <div className="border-t border-border pt-3">
                <button
                  type="button"
                  onClick={() => {
                    setMobileOpen(false);
                    navigate('/onboarding');
                  }}
                  className="cp-btn-press flex w-full items-center justify-center gap-2 rounded-xl border border-border-strong bg-canvas px-3 py-2 text-xs font-medium text-ink"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  Add profile
                </button>
              </div>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Column */}
      <div ref={(node) => { if (node) node.inert = mobileOpen || (compact && copilotOpen); }} className="workspace flex-1 lg:ml-60 flex flex-col min-w-0">
        <header className="sticky top-0 z-30 border-b border-border bg-canvas/95 backdrop-blur-sm">
          <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3 sm:px-8">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={() => setMobileOpen(true)}
                ref={menuButton}
                aria-label="Open navigation menu"
                className="cp-hit-target lg:hidden rounded-lg border border-border bg-surface p-1.5 text-ink hover:bg-canvas"
              >
                <Menu className="h-5 w-5" aria-hidden="true" />
              </button>
              <span className="lg:hidden font-display text-base font-bold text-pine">
                CreditPilot
              </span>
              {activeProfile && (
                <div className="hidden sm:flex items-center gap-2 min-w-0">
                  <Badge tone={activeProfile.source === 'synthetic' ? 'synthetic' : 'manual'}>
                    {activeProfile.source === 'synthetic' ? 'Demo profile' : 'Personal'}
                  </Badge>
                  <p className="truncate text-xs text-ink-muted max-w-md" title={activeProfile.financial_goal}>
                    {activeProfile.financial_goal}
                  </p>
                </div>
              )}
            </div>

            <div className="profile-controls flex items-center gap-2 shrink-0">
              {profiles.length > 0 && (
                <label className="flex items-center gap-1.5 text-xs text-ink-muted">
                  <span className="sr-only">Active Profile</span>
                  <select
                    aria-label="Active profile"
                    value={activeProfileId ?? ''}
                    onChange={(e) => {
                      const id = Number(e.target.value);
                      if (!Number.isNaN(id)) selectProfile(id);
                    }}
                    className="rounded-xl border border-border-strong bg-surface px-2.5 py-1.5 text-xs font-medium text-ink focus:border-pine focus:outline-none focus:ring-2 focus:ring-pine/20"
                  >
                    {profiles.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.display_name} ({p.source === 'synthetic' ? 'Demo' : 'Personal'})
                      </option>
                    ))}
                  </select>
                </label>
              )}

              {snapshots.length > 1 && (
                <label className="flex items-center gap-1.5 text-xs text-ink-muted">
                  <span className="sr-only">Recorded Date</span>
                  <select
                    aria-label="Recorded date"
                    value={selectedSnapshotId ?? snapshots[0]?.id ?? ''}
                    onChange={(e) => {
                      const id = Number(e.target.value);
                      if (!Number.isNaN(id)) selectSnapshot(id);
                    }}
                    className="rounded-xl border border-border-strong bg-surface px-2.5 py-1.5 text-xs font-medium text-ink focus:border-pine focus:outline-none focus:ring-2 focus:ring-pine/20"
                  >
                    {snapshots.map((s, i) => (
                      <option key={s.id} value={s.id}>
                        {formatDate(s.observation_date)}
                        {i === 0 ? ' (Latest)' : ''}
                      </option>
                    ))}
                  </select>
                </label>
              )}

              <button
                type="button"
                onClick={() => setCopilotOpen((v) => !v)}
                ref={copilotButton}
                aria-expanded={copilotOpen}
                className={`cp-btn-press inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold ${
                  copilotOpen
                    ? 'border-pine bg-pine text-white'
                    : 'border-pine/20 bg-leaf text-pine hover:bg-[#b8e28c]'
                }`}
              >
                <Bot className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">Credit Copilot</span>
                <span className="sm:hidden">Copilot</span>
              </button>
            </div>
          </div>
        </header>

        <main className="flex-1 mx-auto w-full max-w-6xl px-4 py-6 sm:px-8 sm:py-8">
          {profileError || snapshotError ? (
            <ErrorBanner message={profileError ?? snapshotError ?? ''} onRetry={() => void (profileError ? refreshProfiles() : refreshSnapshots())} />
          ) : <Outlet />}
        </main>
      </div>

      <CopilotPanel open={copilotOpen} onClose={() => { setCopilotOpen(false); requestAnimationFrame(() => copilotButton.current?.focus()); }} />
    </div>
  );
}
