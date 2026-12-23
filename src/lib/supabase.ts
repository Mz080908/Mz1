import { createClient } from '@supabase/supabase-js';

const url = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim();
const anonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim();

export const supabaseConfigured = Boolean(url && anonKey && url.startsWith('http'));

// A placeholder client keeps imports safe when the app is opened without env vars;
// the UI shows a setup screen in that case and never calls the network.
export const supabase = createClient(
  supabaseConfigured ? (url as string) : 'https://placeholder.supabase.co',
  supabaseConfigured ? (anonKey as string) : 'placeholder-key',
  {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
      flowType: 'pkce',
    },
  },
);

export const vapidPublicKey = (import.meta.env.VITE_VAPID_PUBLIC_KEY as string | undefined)?.trim() || '';

/** Converts an error (PostgREST / RPC / Auth) into a stable code for translation. */
export function errorCode(error: unknown): string {
  if (!error) return 'unknown';
  const e = error as { code?: string; message?: string; error_code?: string };
  const msg = (e.message ?? '').toLowerCase();
  if (msg.includes('signup_not_invited')) return 'signup_not_invited';
  if (msg.includes('invalid login credentials')) return 'invalid_credentials';
  if (msg.includes('email not confirmed')) return 'email_not_confirmed';
  if (msg.includes('user already registered')) return 'user_exists';
  if (msg.includes('rate limit') || e.code === 'over_email_send_rate_limit') return 'rate_limited';
  if (msg.includes('session_already_active')) return 'session_already_active';
  if (msg.includes('session_already_completed')) return 'session_already_completed';
  if (msg.includes('session_not_ac') || msg.includes('session_not_paused')) return 'session_state';
  if (msg.includes('session_too_short')) return 'session_too_short';
  if (msg.includes('session_overlap')) return 'session_overlap';
  if (msg.includes('topic_cycle')) return 'topic_cycle';
  if (msg.includes('topic_subject_mismatch')) return 'topic_subject_mismatch';
  if (msg.includes('last_admin')) return 'last_admin';
  if (msg.includes('cannot_suspend_self')) return 'cannot_suspend_self';
  if (msg.includes('cannot_suspend_owner')) return 'cannot_suspend_owner';
  if (msg.includes('owner_role_locked')) return 'owner_role_locked';
  if (msg.includes('owner_only_admin')) return 'owner_only_admin';
  if (msg.includes('user_already_exists')) return 'user_already_exists';
  if (msg.includes('invitation_exists')) return 'invitation_exists';
  if (msg.includes('not_authorized')) return 'not_authorized';
  const code = e.error_code || e.code;
  if (code) return code;
  return 'unknown';
}
