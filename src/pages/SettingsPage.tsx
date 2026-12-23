import { useEffect, useMemo, useState } from 'react';
import { Bell, Lock, Save, User } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { errorCode, supabase, vapidPublicKey } from '../lib/supabase';
import { errorMessage, useI18n } from '../lib/i18n';
import { allTimezones } from '../lib/date';
import type { CalendarType, Language, Theme } from '../lib/types';
import {
  Badge,
  Button,
  Card,
  Field,
  Input,
  PageHeader,
  Select,
  useToast,
} from '../components/ui';

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = window.atob(base64);
  const output = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) output[i] = raw.charCodeAt(i);
  return output;
}

export default function SettingsPage() {
  const { profile, session, settings, preferences, saveProfile, saveSettings, savePreferences, updatePassword } = useAuth();
  const { t } = useI18n();
  const { toast } = useToast();
  const uid = profile?.id ?? '';

  const [displayName, setDisplayName] = useState('');
  const [avatarUrl, setAvatarUrl] = useState('');

  const [language, setLanguage] = useState<Language>('fa');
  const [theme, setTheme] = useState<Theme>('dark');
  const [calendarType, setCalendarType] = useState<CalendarType>('jalali');
  const [timezone, setTimezone] = useState('Asia/Tehran');
  const [notificationsEnabled, setNotificationsEnabled] = useState(true);

  const [dailyTarget, setDailyTarget] = useState('360');
  const [weeklyTarget, setWeeklyTarget] = useState('1800');
  const [breakMinutes, setBreakMinutes] = useState('10');
  const [planningMode, setPlanningMode] = useState<'manual' | 'hybrid'>('hybrid');

  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busy, setBusy] = useState<string | null>(null);

  const [perm, setPerm] = useState<NotificationPermission | 'unsupported'>(
    typeof Notification === 'undefined' ? 'unsupported' : Notification.permission,
  );
  const [pushSubscribed, setPushSubscribed] = useState(false);

  const timezones = useMemo(() => {
    const zones = allTimezones();
    const current = settings?.timezone;
    return current && !zones.includes(current) ? [current, ...zones] : zones;
  }, [settings?.timezone]);

  useEffect(() => {
    if (profile) {
      setDisplayName(profile.display_name ?? '');
      setAvatarUrl(profile.avatar_url ?? '');
    }
  }, [profile]);

  useEffect(() => {
    if (settings) {
      setLanguage(settings.language);
      setTheme(settings.theme);
      setCalendarType(settings.calendar_type);
      setTimezone(settings.timezone);
      setNotificationsEnabled(settings.notifications_enabled);
    }
  }, [settings]);

  useEffect(() => {
    if (preferences) {
      setDailyTarget(String(preferences.daily_study_target_minutes));
      setWeeklyTarget(String(preferences.weekly_study_target_minutes));
      setBreakMinutes(String(preferences.default_break_minutes));
      setPlanningMode(preferences.planning_mode);
    }
  }, [preferences]);

  useEffect(() => {
    if (!vapidPublicKey || !('serviceWorker' in navigator) || typeof Notification === 'undefined') return;
    if (Notification.permission !== 'granted') return;
    let cancelled = false;
    navigator.serviceWorker.ready
      .then((registration) => registration.pushManager.getSubscription())
      .then((subscription) => {
        if (!cancelled) setPushSubscribed(Boolean(subscription));
      })
      .catch(() => {
        /* push is optional */
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const fail = (err: unknown) => toast(errorMessage(t, errorCode(err)), 'error');

  const handleProfile = async () => {
    if (busy) return;
    setBusy('profile');
    try {
      await saveProfile({ display_name: displayName.trim() || null, avatar_url: avatarUrl.trim() || null });
      toast(t('settings.profileSaved'));
    } catch (err) {
      fail(err);
    } finally {
      setBusy(null);
    }
  };

  const handleSettings = async () => {
    if (busy) return;
    setBusy('settings');
    try {
      await saveSettings({
        language,
        theme,
        calendar_type: calendarType,
        timezone,
        notifications_enabled: notificationsEnabled,
      });
      toast(t('settings.settingsSaved'));
    } catch (err) {
      fail(err);
    } finally {
      setBusy(null);
    }
  };

  const handlePreferences = async () => {
    if (busy) return;
    const daily = Number(dailyTarget);
    const weekly = Number(weeklyTarget);
    const rest = Number(breakMinutes);
    if (![daily, weekly, rest].every((n) => Number.isFinite(n) && n >= 0)) {
      toast(t('exams.validNumbers'), 'error');
      return;
    }
    if (daily > 960 || weekly > 6720) {
      toast(t('settings.targetTooHigh'), 'error');
      return;
    }
    setBusy('prefs');
    try {
      await savePreferences({
        daily_study_target_minutes: Math.round(daily),
        weekly_study_target_minutes: Math.round(weekly),
        default_break_minutes: Math.round(rest),
        planning_mode: planningMode,
      });
      toast(t('settings.preferencesSaved'));
    } catch (err) {
      fail(err);
    } finally {
      setBusy(null);
    }
  };

  const handlePassword = async () => {
    if (busy) return;
    if (newPassword.length < 8) {
      toast(t('auth.passwordTooShort'), 'error');
      return;
    }
    if (newPassword !== confirmPassword) {
      toast(t('settings.passwordMismatch'), 'error');
      return;
    }
    setBusy('password');
    try {
      await updatePassword(newPassword);
      setNewPassword('');
      setConfirmPassword('');
      toast(t('settings.passwordChanged'));
    } catch (err) {
      fail(err);
    } finally {
      setBusy(null);
    }
  };

  const updateNotificationsEnabled = async (value: boolean) => {
    setNotificationsEnabled(value);
    try {
      await saveSettings({ notifications_enabled: value });
    } catch (err) {
      setNotificationsEnabled(!value);
      fail(err);
    }
  };

  const enableBrowserNotifications = async () => {
    if (typeof Notification === 'undefined') return;
    try {
      const result = await Notification.requestPermission();
      setPerm(result);
      if (result !== 'granted') return;
      if (!notificationsEnabled) await updateNotificationsEnabled(true);
      if (vapidPublicKey && 'serviceWorker' in navigator) {
        const registration = await navigator.serviceWorker.ready;
        const existing = await registration.pushManager.getSubscription();
        const subscription =
          existing ??
          (await registration.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: urlBase64ToUint8Array(vapidPublicKey),
          }));
        const json = subscription.toJSON();
        const keys = json.keys as { p256dh?: string; auth?: string } | undefined;
        if (json.endpoint && keys?.p256dh && keys.auth) {
          const { error: insertError } = await supabase.from('push_subscriptions').insert({
            user_id: uid,
            endpoint: json.endpoint,
            p256dh: keys.p256dh,
            auth: keys.auth,
            user_agent: navigator.userAgent,
          });
          if (insertError && errorCode(insertError) !== '23505') throw insertError;
          setPushSubscribed(true);
        }
      }
    } catch (err) {
      fail(err);
    }
  };

  const email = session?.user.email ?? '';
  const permText =
    perm === 'granted'
      ? t('settings.notificationsGranted')
      : perm === 'denied'
        ? t('settings.notificationsDenied')
        : t('settings.notificationsDefault');

  return (
    <div>
      <PageHeader title={t('settings.title')} subtitle={t('settings.subtitle')} />

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <h2 className="mb-1 flex items-center gap-2 text-sm font-semibold">
            <User className="h-4 w-4" /> {t('settings.profile')}
          </h2>
          <p className="mb-3 text-xs text-soft">{t('settings.profileDesc')}</p>
          <div className="space-y-3">
            <div className="flex items-center gap-3">
              {avatarUrl ? (
                <img
                  src={avatarUrl}
                  alt=""
                  className="h-12 w-12 rounded-full border border-surface object-cover"
                  onError={(e) => {
                    e.currentTarget.style.display = 'none';
                  }}
                />
              ) : null}
              <div className="min-w-0 flex-1">
                <Field label={t('settings.displayName')}>
                  <Input value={displayName} onChange={(e) => setDisplayName(e.target.value)} maxLength={120} />
                </Field>
              </div>
            </div>
            <Field label={t('settings.avatarUrl')}>
              <Input dir="ltr" value={avatarUrl} onChange={(e) => setAvatarUrl(e.target.value)} placeholder="https://…" maxLength={1000} />
            </Field>
            <Field label={t('settings.email')}>
              <Input dir="ltr" value={email} readOnly disabled />
            </Field>
            <Button onClick={() => void handleProfile()} disabled={busy !== null}>
              <Save className="h-4 w-4" /> {busy === 'profile' ? t('common.working') : t('settings.saveProfile')}
            </Button>
          </div>
        </Card>

        <Card>
          <h2 className="mb-1 text-sm font-semibold">{t('settings.localization')}</h2>
          <p className="mb-3 text-xs text-soft">{t('settings.localizationDesc')}</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t('settings.languageLabel')}>
              <Select value={language} onChange={(e) => setLanguage(e.target.value as Language)}>
                <option value="fa">فارسی</option>
                <option value="en">English</option>
              </Select>
            </Field>
            <Field label={t('settings.themeLabel')}>
              <Select value={theme} onChange={(e) => setTheme(e.target.value as Theme)}>
                <option value="dark">{t('settings.dark')}</option>
                <option value="light">{t('settings.light')}</option>
              </Select>
            </Field>
            <Field label={t('settings.calendarLabel')}>
              <Select value={calendarType} onChange={(e) => setCalendarType(e.target.value as CalendarType)}>
                <option value="jalali">{t('settings.jalali')}</option>
                <option value="gregorian">{t('settings.gregorian')}</option>
              </Select>
            </Field>
            <Field label={t('settings.timezoneLabel')}>
              <Select value={timezone} onChange={(e) => setTimezone(e.target.value)}>
                {timezones.map((zone) => (
                  <option key={zone} value={zone}>
                    {zone}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <div className="mt-4">
            <Button onClick={() => void handleSettings()} disabled={busy !== null}>
              <Save className="h-4 w-4" /> {busy === 'settings' ? t('common.working') : t('settings.saveSettings')}
            </Button>
          </div>
        </Card>

        <Card>
          <h2 className="mb-1 text-sm font-semibold">{t('settings.preferences')}</h2>
          <p className="mb-3 text-xs text-soft">{t('settings.preferencesDesc')}</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t('settings.dailyTargetLabel')}>
              <Input type="number" min={0} max={960} value={dailyTarget} onChange={(e) => setDailyTarget(e.target.value)} />
            </Field>
            <Field label={t('settings.weeklyTargetLabel')}>
              <Input type="number" min={0} max={6720} value={weeklyTarget} onChange={(e) => setWeeklyTarget(e.target.value)} />
            </Field>
            <Field label={t('settings.breakLabel')}>
              <Input type="number" min={0} max={240} value={breakMinutes} onChange={(e) => setBreakMinutes(e.target.value)} />
            </Field>
            <Field label={t('settings.planningMode')}>
              <Select value={planningMode} onChange={(e) => setPlanningMode(e.target.value as 'manual' | 'hybrid')}>
                <option value="manual">{t('settings.manual')}</option>
                <option value="hybrid">{t('settings.hybrid')}</option>
              </Select>
            </Field>
          </div>
          <div className="mt-4">
            <Button onClick={() => void handlePreferences()} disabled={busy !== null}>
              <Save className="h-4 w-4" /> {busy === 'prefs' ? t('common.working') : t('settings.savePreferences')}
            </Button>
          </div>
        </Card>

        <div className="space-y-4">
          <Card>
            <h2 className="mb-1 flex items-center gap-2 text-sm font-semibold">
              <Bell className="h-4 w-4" /> {t('settings.notificationsLabel')}
            </h2>
            <p className="mb-3 text-xs text-soft">{t('settings.notificationsDesc')}</p>
            <label className="mb-3 flex items-center justify-between gap-3 rounded-lg border border-surface/60 bg-base/30 px-3 py-2">
              <span className="text-xs text-soft">{t('settings.notificationsLabel')}</span>
              <input
                type="checkbox"
                className="h-4 w-4 accent-[#98A9C4]"
                checked={notificationsEnabled}
                onChange={(e) => void updateNotificationsEnabled(e.target.checked)}
              />
            </label>
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="secondary" size="sm" onClick={() => void enableBrowserNotifications()} disabled={perm === 'denied' || perm === 'unsupported'}>
                {t('settings.enableNotifications')}
              </Button>
              {perm === 'granted' ? <Badge tone="good">{t('settings.notificationsGranted')}</Badge> : null}
            </div>
            <p className="mt-2 text-[11px] text-soft">{permText}</p>
            <p className="mt-2 text-[11px] leading-5 text-soft">
              {pushSubscribed ? t('settings.pushReady') : t('settings.pushNotConfigured')}
            </p>
          </Card>

          <Card>
            <h2 className="mb-1 flex items-center gap-2 text-sm font-semibold">
              <Lock className="h-4 w-4" /> {t('settings.security')}
            </h2>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={t('settings.newPasswordLabel')} hint={t('settings.passwordHint')}>
                <Input
                  type="password"
                  dir="ltr"
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  minLength={8}
                />
              </Field>
              <Field label={t('settings.confirmNew')}>
                <Input
                  type="password"
                  dir="ltr"
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  minLength={8}
                />
              </Field>
            </div>
            <div className="mt-4">
              <Button variant="secondary" onClick={() => void handlePassword()} disabled={busy !== null || !newPassword}>
                {busy === 'password' ? t('common.working') : t('settings.changePassword')}
              </Button>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
