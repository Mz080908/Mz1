import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';
import { applyDocumentPreferences, useI18n } from '../lib/i18n';
import type { Profile, UserPreferences, UserSettings } from '../lib/types';

interface AuthValue {
  session: Session | null;
  profile: Profile | null;
  settings: UserSettings | null;
  preferences: UserPreferences | null;
  loading: boolean;
  recovering: boolean;
  profileError: string | null;
  refresh: () => Promise<void>;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (email: string, password: string, fullName: string) => Promise<{ needsConfirmation: boolean }>;
  signInWithGoogle: () => Promise<void>;
  signOut: () => Promise<void>;
  requestPasswordReset: (email: string) => Promise<void>;
  updatePassword: (password: string) => Promise<void>;
  clearRecovering: () => void;
  saveProfile: (patch: Partial<Pick<Profile, 'display_name' | 'avatar_url'>>) => Promise<void>;
  saveSettings: (
    patch: Partial<Pick<UserSettings, 'language' | 'theme' | 'calendar_type' | 'timezone' | 'notifications_enabled'>>,
  ) => Promise<void>;
  savePreferences: (
    patch: Partial<
      Pick<
        UserPreferences,
        'default_break_minutes' | 'daily_study_target_minutes' | 'weekly_study_target_minutes' | 'planning_mode'
      >
    >,
  ) => Promise<void>;
}

const AuthContext = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const { setLang } = useI18n();
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [settings, setSettings] = useState<UserSettings | null>(null);
  const [preferences, setPreferences] = useState<UserPreferences | null>(null);
  const [loading, setLoading] = useState(true);
  const [recovering, setRecovering] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);

  const loadAccount = useCallback(
    async (userId: string) => {
      const [profileRes, settingsRes, preferencesRes] = await Promise.all([
        supabase.from('profiles').select('*').eq('id', userId).maybeSingle(),
        supabase.from('user_settings').select('*').eq('user_id', userId).maybeSingle(),
        supabase.from('user_preferences').select('*').eq('user_id', userId).maybeSingle(),
      ]);
      if (profileRes.error) {
        setProfileError('load_failed');
        return;
      }
      if (!profileRes.data) {
        setProfileError('profile_missing');
        return;
      }
      setProfile(profileRes.data as Profile);
      setProfileError(null);
      if (settingsRes.data) {
        const s = settingsRes.data as UserSettings;
        setSettings(s);
        applyDocumentPreferences(s.language, s.theme);
        setLang(s.language);
      }
      if (preferencesRes.data) setPreferences(preferencesRes.data as UserPreferences);
    },
    [setLang],
  );

  useEffect(() => {
    let active = true;
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (!active) return;
      if (event === 'PASSWORD_RECOVERY') setRecovering(true);
      setSession(nextSession);
      if (nextSession?.user) {
        if (event === 'TOKEN_REFRESHED') return;
        const userId = nextSession.user.id;
        // Defer queries: awaiting Supabase calls inside this callback can deadlock.
        setTimeout(() => {
          if (!active) return;
          void loadAccount(userId).finally(() => {
            if (active) setLoading(false);
          });
        }, 0);
      } else {
        setProfile(null);
        setSettings(null);
        setPreferences(null);
        setLoading(false);
      }
    });
    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [loadAccount]);

  const refresh = useCallback(async () => {
    if (!session?.user) return;
    await loadAccount(session.user.id);
  }, [session, loadAccount]);

  const signIn = useCallback(async (email: string, password: string) => {
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    if (error) throw error;
  }, []);

  const signUp = useCallback(async (email: string, password: string, fullName: string) => {
    const { data, error } = await supabase.auth.signUp({
      email: email.trim().toLowerCase(),
      password,
      options: {
        data: { full_name: fullName.trim() },
        emailRedirectTo: `${window.location.origin}/auth`,
      },
    });
    if (error) throw error;
    return { needsConfirmation: !data.session };
  }, []);

  const signInWithGoogle = useCallback(async () => {
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: `${window.location.origin}/auth` },
    });
    if (error) throw error;
  }, []);

  const signOut = useCallback(async () => {
    await supabase.auth.signOut();
    setRecovering(false);
    setProfile(null);
    setSettings(null);
    setPreferences(null);
    sessionStorage.removeItem('mz.recovery');
  }, []);

  const requestPasswordReset = useCallback(async (email: string) => {
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim().toLowerCase(), {
      redirectTo: `${window.location.origin}/auth?mode=recovery`,
    });
    if (error) throw error;
  }, []);

  const updatePassword = useCallback(async (password: string) => {
    const { error } = await supabase.auth.updateUser({ password });
    if (error) throw error;
    setRecovering(false);
    sessionStorage.removeItem('mz.recovery');
  }, []);

  const clearRecovering = useCallback(() => {
    setRecovering(false);
    sessionStorage.removeItem('mz.recovery');
  }, []);

  const saveProfile = useCallback(
    async (patch: Partial<Pick<Profile, 'display_name' | 'avatar_url'>>) => {
      if (!session?.user) throw new Error('not_authenticated');
      const { data, error } = await supabase
        .from('profiles')
        .update(patch)
        .eq('id', session.user.id)
        .select('*')
        .single();
      if (error) throw error;
      setProfile(data as Profile);
    },
    [session],
  );

  const saveSettings = useCallback(
    async (
      patch: Partial<Pick<UserSettings, 'language' | 'theme' | 'calendar_type' | 'timezone' | 'notifications_enabled'>>,
    ) => {
      if (!session?.user) throw new Error('not_authenticated');
      const { data, error } = await supabase
        .from('user_settings')
        .update(patch)
        .eq('user_id', session.user.id)
        .select('*')
        .single();
      if (error) throw error;
      const next = data as UserSettings;
      setSettings(next);
      applyDocumentPreferences(next.language, next.theme);
      setLang(next.language);
    },
    [session, setLang],
  );

  const savePreferences = useCallback(
    async (
      patch: Partial<
        Pick<
          UserPreferences,
          'default_break_minutes' | 'daily_study_target_minutes' | 'weekly_study_target_minutes' | 'planning_mode'
        >
      >,
    ) => {
      if (!session?.user) throw new Error('not_authenticated');
      const { data, error } = await supabase
        .from('user_preferences')
        .update(patch)
        .eq('user_id', session.user.id)
        .select('*')
        .single();
      if (error) throw error;
      setPreferences(data as UserPreferences);
    },
    [session],
  );

  const value = useMemo<AuthValue>(
    () => ({
      session,
      profile,
      settings,
      preferences,
      loading,
      recovering,
      profileError,
      refresh,
      signIn,
      signUp,
      signInWithGoogle,
      signOut,
      requestPasswordReset,
      updatePassword,
      clearRecovering,
      saveProfile,
      saveSettings,
      savePreferences,
    }),
    [
      session,
      profile,
      settings,
      preferences,
      loading,
      recovering,
      profileError,
      refresh,
      signIn,
      signUp,
      signInWithGoogle,
      signOut,
      requestPasswordReset,
      updatePassword,
      clearRecovering,
      saveProfile,
      saveSettings,
      savePreferences,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth(): AuthValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
