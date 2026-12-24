import { Suspense, lazy } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AppShell } from './components/layout/AppShell';
import { LoadingSkeleton } from './components/ui/StateViews';
import { WorkspaceProvider, useWorkspace } from './context/WorkspaceContext';

const OnboardingPage = lazy(() =>
  import('./pages/OnboardingPage').then((m) => ({ default: m.OnboardingPage }))
);
const OverviewPage = lazy(() =>
  import('./pages/OverviewPage').then((m) => ({ default: m.OverviewPage }))
);
const CreditHealthPage = lazy(() =>
  import('./pages/CreditHealthPage').then((m) => ({ default: m.CreditHealthPage }))
);
const ImprovePage = lazy(() =>
  import('./pages/ImprovePage').then((m) => ({ default: m.ImprovePage }))
);
const RepaymentLabPage = lazy(() =>
  import('./pages/RepaymentLabPage').then((m) => ({ default: m.RepaymentLabPage }))
);
const LoanOpportunitiesPage = lazy(() =>
  import('./pages/LoanOpportunitiesPage').then((m) => ({ default: m.LoanOpportunitiesPage }))
);
const CreditJourneyPage = lazy(() =>
  import('./pages/CreditJourneyPage').then((m) => ({ default: m.CreditJourneyPage }))
);
const ProfileManagementPage = lazy(() =>
  import('./pages/ProfileManagementPage').then((m) => ({ default: m.ProfileManagementPage }))
);

function HomeRedirect() {
  const { profiles, loadingProfiles } = useWorkspace();

  if (loadingProfiles) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-12">
        <LoadingSkeleton rows={3} />
      </div>
    );
  }

  return <Navigate to={profiles.length > 0 ? '/overview' : '/onboarding'} replace />;
}

export function App() {
  return (
    <WorkspaceProvider>
      <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <Suspense
          fallback={
            <div className="mx-auto max-w-5xl px-4 py-10">
              <LoadingSkeleton rows={3} />
            </div>
          }
        >
          <Routes>
            <Route path="/" element={<HomeRedirect />} />
            <Route path="/onboarding" element={<OnboardingPage />} />
            <Route element={<AppShell />}>
              <Route path="/overview" element={<OverviewPage />} />
              <Route path="/health" element={<CreditHealthPage />} />
              <Route path="/improve" element={<ImprovePage />} />
              <Route path="/repayment-lab" element={<RepaymentLabPage />} />
              <Route path="/loans" element={<LoanOpportunitiesPage />} />
              <Route path="/journey" element={<CreditJourneyPage />} />
              <Route path="/profiles" element={<ProfileManagementPage />} />
            </Route>
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Suspense>
      </BrowserRouter>
    </WorkspaceProvider>
  );
}

export default App;
