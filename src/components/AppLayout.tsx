import { useEffect, useState, type ComponentType } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  BarChart3,
  CalendarDays,
  ClipboardCheck,
  Languages,
  Layers,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  RefreshCw,
  Settings,
  Shield,
  Sparkles,
  Sun,
  Target,
  Timer,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useAuth } from '../context/AuthContext';
import { errorMessage, useI18n, type TKey } from '../lib/i18n';
import { errorCode, supabase } from '../lib/supabase';
import { dayEndUtc, todayKey } from '../lib/date';
import { cx, useToast } from './ui';
import { TRANSITION } from '../lib/motion';

interface NavItem {
  to: string;
  key: TKey;
  icon: ComponentType<{ className?: string }>;
  adminOnly?: boolean;
  end?: boolean;
}

const NAV: NavItem[] = [
  { to: '/', key: 'nav.dashboard', icon: LayoutDashboard, end: true },
  { to: '/learning', key: 'nav.learning', icon: Layers },
  { to: '/planner', key: 'nav.planner', icon: CalendarDays },
  { to: '/timer', key: 'nav.timer', icon: Timer },
  { to: '/goals', key: 'nav.goals', icon: Target },
  { to: '/reviews', key: 'nav.reviews', icon: RefreshCw },
  { to: '/exams', key: 'nav.exams', icon: ClipboardCheck },
  { to: '/reports', key: 'nav.reports', icon: BarChart3 },
  { to: '/assistant', key: 'nav.assistant', icon: Sparkles },
  { to: '/settings', key: 'nav.settings', icon: Settings },
  { to: '/admin', key: 'nav.admin', icon: Shield, adminOnly: true },
];

function initials(name: string | null | undefined, fallback: string): string {
  const source = (name || fallback || '?').trim();
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return source.slice(0, 2).toUpperCase();
}

export function AppLayout() {
  const { profile, settings, session, signOut, saveSettings } = useAuth();
  const { t, lang, dir } = useI18n();
  const { toast } = useToast();
  const navigate = useNavigate();
  const [drawerOpen, setDrawerOpen] = useState(false);

  const items = NAV.filter((item) => !item.adminOnly || profile?.role === 'admin');
  const tz = settings?.timezone ?? 'UTC';
  const email = session?.user.email ?? '';

  useEffect(() => {
    if (!drawerOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDrawerOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [drawerOpen]);

  // Browser notifications while the app is open; permission is requested in Settings.
  useEffect(() => {
    if (!settings?.notifications_enabled || !profile) return;
    if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
    let cancelled = false;
    const check = async () => {
      const today = todayKey(tz);
      const endOfDay = dayEndUtc(today, tz).toISOString();
      const [tasksRes, reviewsRes] = await Promise.all([
        supabase
          .from('tasks')
          .select('id')
          .eq('user_id', profile.id)
          .in('status', ['todo', 'in_progress'])
          .is('deleted_at', null)
          .or(`scheduled_date.eq.${today},and(scheduled_date.is.null,due_date.eq.${today})`),
        supabase
          .from('reviews')
          .select('id')
          .eq('user_id', profile.id)
          .eq('status', 'pending')
          .lte('due_at', endOfDay),
      ]);
      if (cancelled) return;
      const tasks = tasksRes.data?.length ?? 0;
      const reviews = reviewsRes.data?.length ?? 0;
      const total = tasks + reviews;
      const fingerprint = `${today}:${tasks}:${reviews}`;
      if (total > 0 && localStorage.getItem('mz.notif.last') !== fingerprint) {
        localStorage.setItem('mz.notif.last', fingerprint);
        try {
          new Notification(t('settings.reminderTitle'), {
            body: `${t('planner.todaysTasks')}: ${tasks} · ${t('dash.reviewsDue')}: ${reviews}`,
            icon: '/icon.svg',
          });
        } catch {
          /* notification construction can fail on some browsers */
        }
      }
    };
    void check();
    const interval = window.setInterval(() => void check(), 300_000);
    window.addEventListener('focus', check);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
      window.removeEventListener('focus', check);
    };
  }, [settings, profile, tz, t]);

  const toggleLanguage = async () => {
    try {
      await saveSettings({ language: lang === 'fa' ? 'en' : 'fa' });
    } catch (error) {
      toast(errorMessage(t, errorCode(error)), 'error');
    }
  };

  const toggleTheme = async () => {
    try {
      await saveSettings({ theme: settings?.theme === 'light' ? 'dark' : 'light' });
    } catch (error) {
      toast(errorMessage(t, errorCode(error)), 'error');
    }
  };

  const handleSignOut = async () => {
    await signOut();
    navigate('/auth', { replace: true });
  };

  const navList = (onNavigate?: () => void) => (
    <nav className="flex-1 space-y-1 overflow-y-auto p-3">
      {items.map((item) => {
        const Icon = item.icon;
        return (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end}
            onClick={onNavigate}
            className={({ isActive }) =>
              cx(
                'flex items-center gap-2.5 rounded-full px-3.5 py-2 text-sm transition-[background-color,color,box-shadow] duration-[var(--motion-fast)] ease-[var(--motion-ease)]',
                isActive
                  ? 'lens text-ink'
                  : 'text-soft hover:bg-surface/50 hover:text-ink',
              )
            }
          >
            <Icon className="h-4 w-4 shrink-0" />
            <span className="truncate">{t(item.key)}</span>
          </NavLink>
        );
      })}
    </nav>
  );

  const footer = (
    <div className="border-t border-surface/50 p-3">
      <div className="mb-2 flex items-center gap-2.5 px-1">
        {profile?.avatar_url ? (
          <img src={profile.avatar_url} alt="" className="h-8 w-8 rounded-full object-cover" />
        ) : (
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-surface text-xs font-semibold text-ink">
            {initials(profile?.display_name, email)}
          </span>
        )}
        <div className="min-w-0 flex-1">
          <p className="truncate text-xs font-medium text-ink">{profile?.display_name || email}</p>
          <p className="truncate text-xs text-soft">{profile?.role === 'admin' ? t('admin.adminRole') : t('admin.userRole')}</p>
        </div>
      </div>
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => void toggleLanguage()}
          className="flex h-8 flex-1 items-center justify-center gap-1.5 rounded-full bg-surface/50 text-xs text-soft transition-colors duration-[var(--motion-fast)] hover:bg-surface hover:text-ink"
          title={t('settings.languageLabel')}
        >
          <Languages className="h-3.5 w-3.5" />
          {lang === 'fa' ? 'EN' : 'FA'}
        </button>
        <button
          type="button"
          onClick={() => void toggleTheme()}
          className="flex h-8 flex-1 items-center justify-center gap-1.5 rounded-full bg-surface/50 text-xs text-soft transition-colors duration-[var(--motion-fast)] hover:bg-surface hover:text-ink"
          title={t('settings.themeLabel')}
        >
          {settings?.theme === 'light' ? <Moon className="h-3.5 w-3.5" /> : <Sun className="h-3.5 w-3.5" />}
          {settings?.theme === 'light' ? t('settings.dark') : t('settings.light')}
        </button>
        <button
          type="button"
          onClick={() => void handleSignOut()}
          className="flex h-8 w-8 items-center justify-center rounded-full bg-surface/50 text-soft transition-colors duration-[var(--motion-fast)] hover:bg-danger/20 hover:text-danger"
          title={t('nav.logout')}
          aria-label={t('nav.logout')}
        >
          <LogOut className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );

  const brand = (
    <div className="flex items-center gap-2.5 px-4 pb-3 pt-4">
      <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-surface ring-1 ring-soft/30">
        <svg viewBox="0 0 32 32" className="h-6 w-6" aria-hidden="true">
          <path
            d="M7 23V9l9 10 9-10v14"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.4"
            strokeLinecap="round"
            className="text-ink"
          />
        </svg>
      </span>
      <div className="leading-tight">
        <p className="text-sm font-semibold text-ink">MZ Planner</p>
        <p className="text-xs text-soft">{t('misc.appTagline')}</p>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-base text-ink">
      <aside className="glass fixed inset-y-0 start-0 z-30 hidden w-60 flex-col border-e border-surface/50 lg:flex">
        {brand}
        {navList()}
        {footer}
      </aside>

      <header className="glass sticky top-0 z-30 flex h-14 items-center justify-between border-b border-surface/50 px-3 lg:hidden">
        <button
          type="button"
          onClick={() => setDrawerOpen(true)}
          className="rounded-full p-2 text-soft transition-colors duration-[var(--motion-fast)] hover:bg-surface/50 hover:text-ink"
          aria-label={t('nav.menu')}
        >
          <Menu className="h-5 w-5" />
        </button>
        <span className="text-sm font-semibold">MZ Planner</span>
        <button
          type="button"
          onClick={() => void toggleLanguage()}
          className="flex h-9 items-center gap-1.5 rounded-full px-2.5 text-xs text-soft transition-colors duration-[var(--motion-fast)] hover:bg-surface/50 hover:text-ink"
        >
          <Languages className="h-4 w-4" />
          {lang === 'fa' ? 'EN' : 'FA'}
        </button>
      </header>

      <AnimatePresence>
        {drawerOpen ? (
          <motion.div
            className="fixed inset-0 z-40 bg-black/60 lg:hidden"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={TRANSITION.fast}
            onClick={() => setDrawerOpen(false)}
          >
            <motion.div
              className="glass float flex h-full w-72 max-w-[85vw] flex-col rounded-e-float"
              initial={{ x: dir === 'rtl' ? 48 : -48 }}
              animate={{ x: 0 }}
              exit={{ x: dir === 'rtl' ? 48 : -48 }}
              transition={TRANSITION.normal}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between pe-3">
                {brand}
                <button
                  type="button"
                  onClick={() => setDrawerOpen(false)}
                  className="rounded-full p-1.5 text-soft hover:bg-surface/60 hover:text-ink"
                  aria-label={t('common.close')}
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              {navList(() => setDrawerOpen(false))}
              {footer}
            </motion.div>
          </motion.div>
        ) : null}
      </AnimatePresence>

      <div className="lg:ps-60">
        <div className="mx-auto w-full max-w-6xl px-4 py-5 sm:px-6 lg:px-8 lg:py-7">
          <Outlet />
        </div>
      </div>
    </div>
  );
}
