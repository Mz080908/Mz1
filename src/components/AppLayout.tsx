import { useEffect, useRef, useState, type ComponentType, type RefObject } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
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
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useAuth } from '../context/AuthContext';
import { errorMessage, useI18n, type TKey } from '../lib/i18n';
import { errorCode, supabase } from '../lib/supabase';
import { dayEndUtc, todayKey } from '../lib/date';
import { cx, useToast } from './ui';
import { EASE, MOTION, TRANSITION } from '../lib/motion';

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

/** Measures the active item inside a container so one pill can slide between items. */
function useActivePill(
  containerRef: RefObject<HTMLElement | null>,
  orientation: 'vertical' | 'horizontal',
  key: string,
  enabled = true,
  selector = '[aria-current="page"]',
) {
  const [pill, setPill] = useState<{ pos: number; size: number } | null>(null);
  useEffect(() => {
    const container = containerRef.current;
    if (!container || !enabled) {
      setPill(null);
      return;
    }
    const update = () => {
      const active = container.querySelector<HTMLElement>(selector);
      if (!active) {
        setPill(null);
        return;
      }
      setPill(
        orientation === 'vertical'
          ? { pos: active.offsetTop, size: active.offsetHeight }
          : { pos: active.offsetLeft, size: active.offsetWidth },
      );
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(container);
    container.querySelectorAll<HTMLElement>('a, button').forEach((el) => ro.observe(el));
    void document.fonts?.ready.then(update);
    return () => ro.disconnect();
  }, [containerRef, orientation, key, enabled, selector]);
  return pill;
}

function SideNav({ items, onNavigate }: { items: NavItem[]; onNavigate?: () => void }) {
  const { t } = useI18n();
  const { pathname } = useLocation();
  const ref = useRef<HTMLElement>(null);
  const pill = useActivePill(ref, 'vertical', pathname);
  const reduce = useReducedMotion();

  return (
    <nav ref={ref} className="relative flex-1 space-y-1 overflow-y-auto p-3">
      {pill ? (
        <motion.span
          aria-hidden="true"
          className="lens pointer-events-none absolute inset-x-3 z-0 rounded-full"
          initial={false}
          animate={{ top: pill.pos, height: pill.size }}
          transition={
            reduce
              ? { duration: 0 }
              : { top: { duration: 0.36, ease: EASE }, height: { duration: 0.55, ease: EASE } }
          }
        />
      ) : null}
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
                'relative z-10 flex items-center gap-2.5 rounded-full px-3.5 py-2 text-sm transition-colors duration-[var(--motion-fast)]',
                isActive ? 'text-ink' : 'text-soft hover:bg-surface/50 hover:text-ink',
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
}

function MobileBar({ items, onMore }: { items: NavItem[]; onMore: () => void }) {
  const { t } = useI18n();
  const { pathname } = useLocation();
  const ref = useRef<HTMLElement>(null);
  // The raised timer button is positioned outside the row, so it never drives the pill.
  const pill = useActivePill(ref, 'horizontal', pathname, true, '[aria-current="page"]:not([data-timer])');
  const reduce = useReducedMotion();
  const byPath = (to: string) => items.find((item) => item.to === to);
  const slots: (NavItem | 'timer')[] = [];
  const dash = byPath('/');
  if (dash) slots.push(dash);
  const planner = byPath('/planner');
  if (planner) slots.push(planner);
  slots.push('timer');
  const reviews = byPath('/reviews');
  if (reviews) slots.push(reviews);
  const timerActive = pathname === '/timer';

  return (
    <div className="fixed inset-x-3 bottom-[calc(0.75rem+env(safe-area-inset-bottom))] z-40 lg:hidden">
      <nav
        ref={ref}
        aria-label={t('nav.menu')}
        className="glass float relative flex items-center justify-around rounded-full p-1.5"
      >
        {pill ? (
          <motion.span
            aria-hidden="true"
            className="lens pointer-events-none absolute inset-y-1.5 z-0 rounded-full"
            initial={false}
            animate={{ left: pill.pos, width: pill.size }}
            transition={
              reduce
                ? { duration: 0 }
                : { left: { duration: 0.36, ease: EASE }, width: { duration: 0.55, ease: EASE } }
            }
          />
        ) : null}
        {slots.map((slot) => {
          if (slot === 'timer') {
            return <span key="timer-slot" className="h-11 w-11 shrink-0" aria-hidden="true" />;
          }
          const Icon = slot.icon;
          return (
            <NavLink
              key={slot.to}
              to={slot.to}
              end={slot.end}
              className={({ isActive }) =>
                cx(
                  'relative z-10 flex h-11 min-w-11 flex-1 flex-col items-center justify-center gap-0.5 rounded-full px-1 text-xs transition-colors duration-[var(--motion-fast)]',
                  isActive ? 'font-medium text-ink' : 'text-soft hover:text-ink',
                )
              }
            >
              <Icon className="h-5 w-5 shrink-0" />
              <span className="max-w-full truncate">{t(slot.key)}</span>
            </NavLink>
          );
        })}
        <button
          type="button"
          onClick={onMore}
          className="relative z-10 flex h-11 min-w-11 flex-1 flex-col items-center justify-center gap-0.5 rounded-full px-1 text-xs text-soft transition-colors duration-[var(--motion-fast)] hover:text-ink"
        >
          <Menu className="h-5 w-5 shrink-0" />
          <span className="max-w-full truncate">{t('nav.more')}</span>
        </button>

        <Link
          to="/timer"
          data-timer
          aria-label={t('nav.timer')}
          aria-current={timerActive ? 'page' : undefined}
          className={cx(
            'btn-primary btn-sheen absolute left-1/2 top-0 z-20 flex h-14 w-14 -translate-x-1/2 items-center justify-center rounded-full will-change-transform active:scale-95',
            timerActive
              ? '-translate-y-[calc(58%+4px)] scale-[1.07] ring-2 ring-blue/50'
              : '-translate-y-[58%] scale-100',
          )}
          style={{
            transitionProperty: 'transform, box-shadow',
            transitionDuration: reduce ? '0ms' : '420ms',
            transitionTimingFunction: 'var(--motion-spring)',
          }}
        >
          <Timer className="h-6 w-6" />
        </Link>
      </nav>
    </div>
  );
}

export function AppLayout() {
  const { profile, settings, session, signOut, saveSettings } = useAuth();
  const { t, lang, dir } = useI18n();
  const { toast } = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const reduceMotion = useReducedMotion();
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
    <div className="min-h-screen bg-canvas text-ink">
      <aside className="glass float fixed inset-y-4 start-4 z-30 hidden w-60 flex-col overflow-hidden rounded-[26px] border border-hairline lg:flex">
        {brand}
        <SideNav items={items} />
        {footer}
      </aside>

      <header className="glass sticky top-0 z-30 flex h-[calc(3.5rem+env(safe-area-inset-top))] items-center justify-between border-b border-surface/50 px-4 pt-[env(safe-area-inset-top)] lg:hidden">
        <span className="flex items-center gap-2">
          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-surface ring-1 ring-soft/30">
            <svg viewBox="0 0 32 32" className="h-5 w-5" aria-hidden="true">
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
          <span className="text-sm font-semibold">MZ Planner</span>
        </span>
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
            className="fixed inset-0 z-50 bg-black/60 lg:hidden"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={TRANSITION.fast}
            onClick={() => setDrawerOpen(false)}
          >
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-label={t('nav.menu')}
              className="glass float flex h-full w-72 max-w-[85vw] flex-col rounded-e-float pb-[env(safe-area-inset-bottom)] pt-[env(safe-area-inset-top)]"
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
              <SideNav items={items} onNavigate={() => setDrawerOpen(false)} />
              {footer}
            </motion.div>
          </motion.div>
        ) : null}
      </AnimatePresence>

      {drawerOpen ? null : <MobileBar items={items} onMore={() => setDrawerOpen(true)} />}

      <div className="lg:ps-[17rem]">
        <div className="mx-auto w-full max-w-6xl px-4 pb-[calc(7rem+env(safe-area-inset-bottom))] pt-5 sm:px-6 lg:px-8 lg:pb-7 lg:pt-7">
          <motion.div
            key={location.pathname}
            initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 16, scale: 0.985, filter: 'blur(6px)' }}
            animate={reduceMotion ? { opacity: 1 } : { opacity: 1, y: 0, scale: 1, filter: 'blur(0px)' }}
            transition={{ duration: MOTION.enter, ease: EASE }}
            className="page-enter"
          >
            <Outlet />
          </motion.div>
        </div>
      </div>
    </div>
  );
}
