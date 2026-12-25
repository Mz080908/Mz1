import { useEffect, useState, type FormEvent } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { Languages } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { errorMessage, useI18n } from '../lib/i18n';
import { errorCode } from '../lib/supabase';
import { Button, ErrorBox, Field, Input, Spinner, useToast } from '../components/ui';

type Mode = 'login' | 'signup' | 'forgot';

function validEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

export default function AuthPage() {
  const { session, loading, recovering, clearRecovering, signIn, signUp, signInWithGoogle, requestPasswordReset, updatePassword, signOut } =
    useAuth();
  const { t, lang, setLang } = useI18n();
  const { toast } = useToast();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const recoveryQuery = params.get('mode') === 'recovery';
  const recoveryMode = recoveryQuery || recovering;

  const [mode, setMode] = useState<Mode>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [fullName, setFullName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  useEffect(() => {
    if (recovering) sessionStorage.setItem('mz.recovery', '1');
  }, [recovering]);

  // Clear stale messages only on explicit form switches. Keeping them out of an
  // effect lets the signup "check your inbox" message survive the switch to login.
  const changeMode = (next: Mode) => {
    setError(null);
    setInfo(null);
    setMode(next);
  };

  if (!recoveryMode && session && !loading) {
    return <Navigate to="/" replace />;
  }

  const handleError = (err: unknown) => {
    setError(errorMessage(t, errorCode(err)));
  };

  // Leave recovery mode for good: clear both the state flag and the ?mode=recovery URL.
  const exitRecovery = () => {
    clearRecovering();
    navigate('/auth', { replace: true });
  };

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);
    if (busy) return;
    setBusy(true);
    try {
      if (mode === 'forgot') {
        if (!validEmail(email)) {
          setError(t('auth.emailInvalid'));
          return;
        }
        await requestPasswordReset(email);
        setInfo(t('auth.resetSent'));
      } else if (mode === 'login') {
        if (!validEmail(email) || !password) {
          setError(!validEmail(email) ? t('auth.emailInvalid') : t('common.required'));
          return;
        }
        await signIn(email, password);
        navigate('/', { replace: true });
      } else {
        if (!validEmail(email)) {
          setError(t('auth.emailInvalid'));
          return;
        }
        if (password.length < 8) {
          setError(t('auth.passwordTooShort'));
          return;
        }
        if (password !== confirm) {
          setError(t('auth.passwordsMismatch'));
          return;
        }
        const { needsConfirmation } = await signUp(email, password, fullName);
        if (needsConfirmation) {
          setInfo(t('auth.checkEmail'));
          setMode('login');
          setPassword('');
          setConfirm('');
        } else {
          navigate('/', { replace: true });
        }
      }
    } catch (err) {
      handleError(err);
    } finally {
      setBusy(false);
    }
  };

  const onGoogle = async () => {
    setError(null);
    setBusy(true);
    try {
      await signInWithGoogle();
    } catch (err) {
      handleError(err);
      setBusy(false);
    }
  };

  const onResetPassword = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (password.length < 8) {
      setError(t('auth.passwordTooShort'));
      return;
    }
    if (password !== confirm) {
      setError(t('auth.passwordsMismatch'));
      return;
    }
    setBusy(true);
    try {
      await updatePassword(password);
      toast(t('auth.passwordUpdated'));
      clearRecovering();
      navigate('/', { replace: true });
    } catch (err) {
      handleError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center bg-canvas px-4 py-10">
      <div
        className="pointer-events-none absolute inset-x-0 top-0 h-64 opacity-60"
        style={{
          background:
            'radial-gradient(60% 100% at 50% 0%, color-mix(in srgb, var(--c-steel) 35%, transparent) 0%, transparent 70%)',
        }}
        aria-hidden="true"
      />
      <button
        type="button"
        onClick={() => setLang(lang === 'fa' ? 'en' : 'fa')}
        className="absolute end-4 top-4 flex items-center gap-1.5 rounded-lg border border-surface/70 bg-panel/70 px-2.5 py-1.5 text-xs text-soft hover:text-ink"
      >
        <Languages className="h-3.5 w-3.5" />
        {lang === 'fa' ? 'English' : 'فارسی'}
      </button>

      <div className="relative w-full max-w-md">
        <div className="mb-6 flex flex-col items-center text-center">
          <span className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-panel ring-1 ring-soft/30">
            <svg viewBox="0 0 32 32" className="h-9 w-9" aria-hidden="true">
              <path d="M7 23V9l9 10 9-10v14" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
            </svg>
          </span>
          <h1 className="text-xl font-semibold">MZ Planner</h1>
          <p className="mt-1 text-sm text-soft">{t('auth.loginIntro')}</p>
        </div>

        <div className="card rounded-float p-5 sm:p-6">
          {loading ? (
            <div className="flex items-center justify-center gap-2 py-8 text-sm text-soft">
              <Spinner />
              {t('common.loading')}
            </div>
          ) : recoveryMode ? (
            <div>
              <h2 className="mb-1 text-base font-semibold">{t('auth.recoveryTitle')}</h2>
              <p className="mb-4 text-xs text-soft">{t('auth.resetDescNote')}</p>
              {session ? (
                <form onSubmit={onResetPassword} className="space-y-3">
                  <Field label={t('auth.newPassword')} required>
                    <Input
                      type="password"
                      dir="ltr"
                      autoComplete="new-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      minLength={8}
                      required
                    />
                  </Field>
                  <Field label={t('auth.confirmPassword')} required>
                    <Input
                      type="password"
                      dir="ltr"
                      autoComplete="new-password"
                      value={confirm}
                      onChange={(e) => setConfirm(e.target.value)}
                      minLength={8}
                      required
                    />
                  </Field>
                  {error ? <ErrorBox message={error} /> : null}
                  <Button type="submit" className="w-full" disabled={busy} status={busy ? 'loading' : 'idle'}>
                    {t('auth.updatePassword')}
                  </Button>
                </form>
              ) : (
                <div className="space-y-3">
                  <ErrorBox message={t('auth.recoveryInvalid')} />
                  <div className="flex flex-col gap-2">
                    <Button
                      variant="secondary"
                      onClick={() => {
                        exitRecovery();
                        changeMode('forgot');
                      }}
                    >
                      {t('auth.sendReset')}
                    </Button>
                    <Button
                      variant="ghost"
                      onClick={async () => {
                        await signOut();
                        exitRecovery();
                        changeMode('login');
                      }}
                    >
                      {t('auth.backToLogin')}
                    </Button>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <>
              <div className="mb-4 flex items-center justify-between">
                <h2 className="text-base font-semibold">
                  {mode === 'login'
                    ? t('auth.welcomeBack')
                    : mode === 'signup'
                      ? t('auth.createAccount')
                      : t('auth.resetTitle')}
                </h2>
                {mode !== 'login' ? (
                  <button
                    type="button"
                    className="text-xs text-soft underline-offset-2 hover:text-ink hover:underline"
                    onClick={() => changeMode('login')}
                  >
                    {t('auth.backToLogin')}
                  </button>
                ) : null}
              </div>

              {mode === 'forgot' ? (
                <p className="mb-3 text-xs text-soft">{t('auth.resetDesc')}</p>
              ) : null}

              <form onSubmit={onSubmit} className="space-y-3" noValidate>
                {mode === 'signup' ? (
                  <Field label={t('auth.fullName')}>
                    <Input value={fullName} onChange={(e) => setFullName(e.target.value)} autoComplete="name" />
                  </Field>
                ) : null}
                <Field label={t('auth.email')} required>
                  <Input
                    type="email"
                    dir="ltr"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    autoComplete="email"
                    inputMode="email"
                    required
                  />
                </Field>

                {mode !== 'forgot' ? (
                  <Field label={t('auth.password')} required>
                    <Input
                      type="password"
                      dir="ltr"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                      minLength={mode === 'signup' ? 8 : undefined}
                      required
                    />
                    {mode === 'login' ? (
                      <button
                        type="button"
                        className="mt-1 text-xs text-soft underline-offset-2 hover:text-ink hover:underline"
                        onClick={() => changeMode('forgot')}
                      >
                        {t('auth.forgot')}
                      </button>
                    ) : null}
                  </Field>
                ) : null}

                {mode === 'signup' ? (
                  <Field label={t('auth.confirmPassword')} required>
                    <Input
                      type="password"
                      dir="ltr"
                      value={confirm}
                      onChange={(e) => setConfirm(e.target.value)}
                      autoComplete="new-password"
                      minLength={8}
                      required
                    />
                  </Field>
                ) : null}

                {error ? <ErrorBox message={error} /> : null}
                {info ? (
                  <p className="rounded-lg border border-good/40 bg-good/10 px-3 py-2 text-xs text-good" role="status">
                    {info}
                  </p>
                ) : null}

                <Button type="submit" className="w-full" disabled={busy} status={busy ? 'loading' : 'idle'}>
                  {mode === 'login'
                    ? t('auth.loginBtn')
                    : mode === 'signup'
                      ? t('auth.signupBtn')
                      : t('auth.sendReset')}
                </Button>
              </form>

              {mode !== 'forgot' ? (
                <>
                  <div className="my-4 flex items-center gap-3 text-xs text-soft/80">
                    <span className="h-px flex-1 bg-surface/70" />
                    {t('auth.or')}
                    <span className="h-px flex-1 bg-surface/70" />
                  </div>
                  <Button variant="secondary" className="w-full" onClick={() => void onGoogle()} disabled={busy}>
                    {t('auth.google')}
                  </Button>
                </>
              ) : null}

              <p className="mt-4 text-center text-xs text-soft">
                {mode === 'signup' ? t('auth.haveAccount') : t('auth.noAccount')}{' '}
                <button
                  type="button"
                  className="font-medium text-ink underline-offset-2 hover:underline"
                  onClick={() => changeMode(mode === 'signup' ? 'login' : mode === 'forgot' ? 'login' : 'signup')}
                >
                  {mode === 'signup' ? t('auth.loginBtn') : t('auth.signupBtn')}
                </button>
              </p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
