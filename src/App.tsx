import { lazy, Suspense, type ReactNode } from 'react';
import { Navigate, Outlet, Route, Routes, useNavigate } from 'react-router-dom';
import AuthPage from './pages/AuthPage';
import { AppLayout } from './components/AppLayout';
import { DeskZoomProvider } from './components/StudyDesk';
import { useAuth } from './context/AuthContext';
import { supabaseConfigured } from './lib/supabase';
import { useI18n } from './lib/i18n';
import { Button, Spinner } from './components/ui';

const DashboardPage = lazy(() => import('./pages/DashboardPage'));
const LearningPage = lazy(() => import('./pages/LearningPage'));
const PlannerPage = lazy(() => import('./pages/PlannerPage'));
const TimerPage = lazy(() => import('./pages/TimerPage'));
const GoalsPage = lazy(() => import('./pages/GoalsPage'));
const ReviewsPage = lazy(() => import('./pages/ReviewsPage'));
const ExamsPage = lazy(() => import('./pages/ExamsPage'));
const ReportsPage = lazy(() => import('./pages/ReportsPage'));
const AssistantPage = lazy(() => import('./pages/AssistantPage'));
const SettingsPage = lazy(() => import('./pages/SettingsPage'));
const AdminPage = lazy(() => import('./pages/AdminPage'));

function FullScreenLoader({ label }: { label: string }) {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-canvas text-soft">
      <Spinner className="h-6 w-6" />
      <p className="text-sm">{label}</p>
    </div>
  );
}

function FullScreenMessage({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children?: ReactNode;
}) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-canvas px-4">
      <div className="w-full max-w-md rounded-2xl border border-surface/60 bg-panel p-6 text-center">
        <span className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-surface">
          <svg viewBox="0 0 32 32" className="h-8 w-8" aria-hidden="true">
            <path d="M7 23V9l9 10 9-10v14" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
          </svg>
        </span>
        <h1 className="text-lg font-semibold text-ink">{title}</h1>
        {description ? <p className="mt-2 text-sm text-soft">{description}</p> : null}
        {children ? <div className="mt-4">{children}</div> : null}
      </div>
    </div>
  );
}

function SetupScreen() {
  const { t } = useI18n();
  return (
    <FullScreenMessage title={t('misc.setupTitle')} description={t('misc.setupDesc')}>
      <div className="space-y-2 text-start">
        <div className="rounded-lg border border-surface/70 bg-canvas/50 px-3 py-2">
          <p className="font-mono text-xs text-ink">{t('misc.setupUrl')}</p>
          <p className="font-mono text-xs text-soft">https://hgjxoddilqexkongmkjj.supabase.co</p>
        </div>
        <div className="rounded-lg border border-surface/70 bg-canvas/50 px-3 py-2">
          <p className="font-mono text-xs text-ink">{t('misc.setupKey')}</p>
          <p className="text-xs text-soft">{t('misc.setupNote')}</p>
        </div>
      </div>
    </FullScreenMessage>
  );
}

function RequireAuth() {
  const { session, profile, loading, profileError, signOut } = useAuth();
  const { t } = useI18n();
  const navigate = useNavigate();

  if (loading || (session && !profile && !profileError)) {
    return <FullScreenLoader label={t('misc.loadingApp')} />;
  }
  if (!session) return <Navigate to="/auth" replace />;

  if (profileError) {
    return (
      <FullScreenMessage
        title={t('misc.appName')}
        description={profileError === 'profile_missing' ? t('misc.profileMissing') : t('settings.loadFailed')}
      >
        <Button
          variant="secondary"
          onClick={() => {
            void signOut();
            navigate('/auth', { replace: true });
          }}
        >
          {t('nav.logout')}
        </Button>
      </FullScreenMessage>
    );
  }

  if (profile?.account_status === 'suspended') {
    return (
      <FullScreenMessage title={t('misc.suspendedTitle')} description={t('misc.suspendedDesc')}>
        <Button
          variant="secondary"
          onClick={() => {
            void signOut();
            navigate('/auth', { replace: true });
          }}
        >
          {t('nav.logout')}
        </Button>
      </FullScreenMessage>
    );
  }

  return <Outlet />;
}

function RequireAdmin() {
  const { profile } = useAuth();
  if (profile?.role !== 'admin') return <Navigate to="/" replace />;
  return <Outlet />;
}

function NotFound() {
  const { t } = useI18n();
  return (
    <div className="py-16 text-center">
      <p className="text-3xl font-semibold text-soft">404</p>
      <p className="mt-2 text-sm text-ink">{t('misc.notFound')}</p>
      <Button className="mt-4" onClick={() => window.location.assign('/')}>
        {t('misc.backHome')}
      </Button>
    </div>
  );
}

export default function App() {
  const { t } = useI18n();
  if (!supabaseConfigured) return <SetupScreen />;
  return (
    <Suspense fallback={<FullScreenLoader label={t('misc.loadingApp')} />}>
      <DeskZoomProvider>
        <Routes>
        <Route path="/auth" element={<AuthPage />} />
        <Route element={<RequireAuth />}>
          <Route element={<AppLayout />}>
            <Route index element={<DashboardPage />} />
            <Route path="learning" element={<LearningPage />} />
            <Route path="planner" element={<PlannerPage />} />
            <Route path="timer" element={<TimerPage />} />
            <Route path="goals" element={<GoalsPage />} />
            <Route path="reviews" element={<ReviewsPage />} />
            <Route path="exams" element={<ExamsPage />} />
            <Route path="reports" element={<ReportsPage />} />
            <Route path="assistant" element={<AssistantPage />} />
            <Route path="settings" element={<SettingsPage />} />
            <Route element={<RequireAdmin />}>
              <Route path="admin" element={<AdminPage />} />
            </Route>
            <Route path="*" element={<NotFound />} />
          </Route>
        </Route>
        </Routes>
      </DeskZoomProvider>
    </Suspense>
  );
}
