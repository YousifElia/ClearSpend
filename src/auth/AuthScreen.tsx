import { ArrowLeft, Cloud, Eye, EyeOff, Landmark, Lock, MailCheck } from 'lucide-react';
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { BrandMark } from '../components/layout/AppShell';
import { Button } from '../components/ui/Button';
import { describedBy, Field, Input } from '../components/ui/Field';
import { useToast } from '../components/ui/Toast';
import { BRAND } from '../config/brand';
import { AccountError, accountMessage, MIN_PASSWORD_LENGTH } from './account';
import { useAccount } from './AccountProvider';

export type AuthMode = 'sign-in' | 'sign-up' | 'check-email' | 'forgot' | 'reset-sent' | 'new-password';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const PROMISES = [
  { icon: Cloud, title: 'On every device.', body: 'Changes save on this device first and sync to your account in the background, so ClearSpend keeps working offline.' },
  { icon: Lock, title: 'Private to your account.', body: 'Your password and per-account access rules keep your records to you. They’re stored on ClearSpend’s server and aren’t end-to-end encrypted.' },
  { icon: Landmark, title: 'Your bank, your choice.', body: 'Connect a bank through Plaid where it’s set up, or import a CSV export. ClearSpend never sees your bank password, and nothing tracks you.' },
];

/** Google's standard "G" mark, as its sign-in branding requires. */
function GoogleMark() {
  return (
    <svg viewBox="0 0 48 48" className="size-[18px]" aria-hidden="true">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  );
}

function LinkButton({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="-mx-0.5 rounded px-0.5 font-semibold text-ink underline decoration-line-strong underline-offset-4 hover:decoration-ink">
      {children}
    </button>
  );
}

function PasswordInput({ id, value, onChange, autoComplete, error, hint }: { id: string; value: string; onChange: (v: string) => void; autoComplete: string; error?: string; hint?: ReactNode }) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="relative">
      <Input
        id={id}
        type={visible ? 'text' : 'password'}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        autoComplete={autoComplete}
        spellCheck={false}
        autoCapitalize="none"
        className="pr-12"
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(id, error, hint)}
      />
      <button
        type="button"
        onClick={() => setVisible((v) => !v)}
        aria-label={visible ? 'Hide password' : 'Show password'}
        aria-controls={id}
        className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-r-lg text-ink-3 hover:text-ink"
      >
        {visible ? <EyeOff className="size-[18px]" aria-hidden="true" /> : <Eye className="size-[18px]" aria-hidden="true" />}
      </button>
    </div>
  );
}

export function AuthScreen({ initialMode = 'sign-in', notice = null }: { initialMode?: AuthMode; notice?: string | null }) {
  const { service, state, finishRecovery } = useAccount();
  const toast = useToast();
  const id = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<{ email?: string; password?: string }>({});
  const [resent, setResent] = useState(false);
  const [googleEnabled, setGoogleEnabled] = useState(false);
  const firstRender = useRef(true);

  useEffect(() => {
    let active = true;
    void service.providers().then((p) => active && setGoogleEnabled(p.google));
    return () => {
      active = false;
    };
  }, [service]);

  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    heading.current?.focus();
  }, [mode]);

  const go = (next: AuthMode) => {
    setMode(next);
    setError(null);
    setFieldErrors({});
    setPassword('');
    setResent(false);
  };

  const validate = (needsEmail: boolean, passwordRule: 'none' | 'present' | 'strong') => {
    const errors: { email?: string; password?: string } = {};
    if (needsEmail && !EMAIL_PATTERN.test(email.trim())) errors.email = 'Enter your email address, like name@example.com.';
    if (passwordRule === 'present' && !password) errors.password = 'Enter your password.';
    if (passwordRule === 'strong' && password.length < MIN_PASSWORD_LENGTH) errors.password = `Use at least ${MIN_PASSWORD_LENGTH} characters.`;
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) {
      window.requestAnimationFrame(() => document.querySelector<HTMLElement>('[data-auth-form] [aria-invalid="true"]')?.focus());
      return false;
    }
    return true;
  };

  const run = async (task: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await task();
    } catch (failure) {
      setError(accountMessage(failure));
      if (failure instanceof AccountError && failure.kind === 'unconfirmed') setResent(false);
    } finally {
      setBusy(false);
    }
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const address = email.trim();
    if (mode === 'sign-in' && validate(true, 'present')) void run(async () => void (await service.signIn(address, password)));
    if (mode === 'sign-up' && validate(true, 'strong'))
      void run(async () => {
        const { needsConfirmation } = await service.signUp(address, password);
        if (needsConfirmation) go('check-email');
      });
    if (mode === 'forgot' && validate(true, 'none'))
      void run(async () => {
        await service.sendPasswordReset(address);
        go('reset-sent');
      });
    if (mode === 'new-password' && validate(false, 'strong'))
      void run(async () => {
        await service.updatePassword(password);
        toast.success('New password saved.');
        if (state.status === 'recovery') finishRecovery(state.user);
      });
  };

  const resend = () =>
    void run(async () => {
      await service.resendConfirmation(email.trim());
      setResent(true);
    });

  const emailField = (
    <Field label="Email" htmlFor={`${id}-email`} error={fieldErrors.email}>
      <Input
        id={`${id}-email`}
        type="email"
        inputMode="email"
        autoComplete={mode === 'sign-up' ? 'email' : 'username'}
        autoCapitalize="none"
        spellCheck={false}
        value={email}
        onChange={(e) => {
          setEmail(e.target.value);
          if (fieldErrors.email) setFieldErrors((f) => ({ ...f, email: undefined }));
        }}
        aria-invalid={fieldErrors.email ? true : undefined}
        aria-describedby={describedBy(`${id}-email`, fieldErrors.email)}
      />
    </Field>
  );

  const passwordHint = mode === 'sign-up' || mode === 'new-password' ? `At least ${MIN_PASSWORD_LENGTH} characters. A few unrelated words are easy to remember and hard to guess.` : undefined;
  const passwordField = (
    <Field label={mode === 'new-password' ? 'New password' : 'Password'} htmlFor={`${id}-password`} error={fieldErrors.password} hint={passwordHint}>
      <PasswordInput
        id={`${id}-password`}
        value={password}
        onChange={(value) => {
          setPassword(value);
          if (fieldErrors.password) setFieldErrors((f) => ({ ...f, password: undefined }));
        }}
        autoComplete={mode === 'sign-in' ? 'current-password' : 'new-password'}
        error={fieldErrors.password}
        hint={passwordHint}
      />
    </Field>
  );

  const titles: Record<AuthMode, string> = {
    'sign-in': 'Sign in',
    'sign-up': 'Create your account',
    'check-email': 'Check your email',
    forgot: 'Reset your password',
    'reset-sent': 'Check your email',
    'new-password': 'Choose a new password',
  };

  return (
    <main className="min-h-dvh lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
      <section className="bg-forest px-5 py-8 text-on-forest sm:px-10 sm:py-12 dark:bg-forest-2 lg:sticky lg:top-0 lg:flex lg:h-dvh lg:flex-col lg:px-14 lg:py-14">
        <div className="flex items-center gap-2.5">
          <BrandMark onForest />
          <span className="display text-xl font-semibold">{BRAND.name}</span>
        </div>
        <div className="lg:my-auto">
          <p className="display mt-8 max-w-xl text-[28px] leading-[1.1] font-semibold sm:text-[40px] lg:mt-0">Your spending, understood — on every device you use.</p>
          <ul className="mt-8 max-w-lg divide-y divide-forest-line border-y border-forest-line text-[15px] max-lg:hidden">
            {PROMISES.map((item) => (
              <li key={item.title} className="flex gap-3 py-3.5">
                <item.icon className="mt-0.5 size-[18px] shrink-0 text-lime" aria-hidden="true" />
                <p>
                  <span className="font-semibold text-on-forest">{item.title}</span> <span className="text-on-forest-2">{item.body}</span>
                </p>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <div className="px-4 py-10 sm:px-10 sm:py-14 lg:flex lg:flex-col lg:justify-center lg:px-14">
        <div className="mx-auto w-full max-w-md">
          {(mode === 'check-email' || mode === 'reset-sent') && <MailCheck className="mb-4 size-8 text-accent" aria-hidden="true" />}
          <h1 ref={heading} tabIndex={-1} className="display text-[28px] leading-tight font-semibold focus:outline-none">
            {titles[mode]}
          </h1>

          {mode === 'sign-in' && (
            <p className="mt-2 text-[15px] text-ink-2">
              New to {BRAND.name}? <LinkButton onClick={() => go('sign-up')}>Create an account</LinkButton>
            </p>
          )}
          {mode === 'sign-up' && (
            <p className="mt-2 text-[15px] text-ink-2">
              Already have one? <LinkButton onClick={() => go('sign-in')}>Sign in</LinkButton>
            </p>
          )}
          {mode === 'forgot' && <p className="mt-2 text-[15px] text-ink-2">Enter your account’s email and we’ll send a link to choose a new password.</p>}
          {mode === 'new-password' && <p className="mt-2 text-[15px] text-ink-2">Pick a password you don’t use anywhere else. You’ll use it to sign in on every device.</p>}

          {notice && (mode === 'sign-in' || mode === 'forgot') && (
            <p className="mt-5 rounded-lg bg-info-soft px-3 py-2.5 text-[14px] text-info" role="status">
              {notice}
            </p>
          )}
          {error && (
            <div className="mt-5 rounded-lg bg-danger-soft px-3 py-2.5 text-[14px] text-danger" role="alert">
              <p>{error}</p>
              {mode === 'sign-in' && /confirm your email/i.test(error) && EMAIL_PATTERN.test(email.trim()) && (
                <button type="button" onClick={resend} className="mt-1 font-semibold underline underline-offset-2 hover:no-underline">
                  Send the confirmation email again
                </button>
              )}
            </div>
          )}

          {(mode === 'check-email' || mode === 'reset-sent') && (
            <div className="mt-3 space-y-4 text-[15px] text-ink-2">
              {mode === 'check-email' ? (
                <p>
                  We sent a confirmation link to <strong className="font-semibold text-ink">{email.trim()}</strong>. Open it on any device to finish creating your account, then sign in.
                </p>
              ) : (
                <p>
                  If an account exists for <strong className="font-semibold text-ink">{email.trim()}</strong>, a reset link is on its way. Open it to choose a new password.
                </p>
              )}
              <p className="text-[14px] text-ink-3">
                Nothing after a few minutes? Check your spam folder.{' '}
                {mode === 'check-email' &&
                  (resent ? (
                    <span role="status">Sent again.</span>
                  ) : (
                    <LinkButton onClick={resend}>Send it again</LinkButton>
                  ))}
              </p>
              <Button variant="primary" className="w-full" onClick={() => go('sign-in')} loading={busy}>
                Back to sign in
              </Button>
            </div>
          )}

          {googleEnabled && (mode === 'sign-in' || mode === 'sign-up') && (
            <div className="mt-6">
              <button
                type="button"
                onClick={() => void run(() => service.signInWithGoogle())}
                disabled={busy}
                className="press flex h-11 w-full items-center justify-center gap-2.5 rounded-lg border border-line-strong bg-surface text-[15px] font-semibold text-ink transition-colors hover:border-control hover:bg-subtle disabled:opacity-60"
              >
                <GoogleMark />
                Continue with Google
              </button>
              <p className="mt-5 flex items-center gap-3 text-[13px] text-ink-3" aria-hidden="true">
                <span className="h-px flex-1 bg-line" />
                or use your email
                <span className="h-px flex-1 bg-line" />
              </p>
            </div>
          )}

          {(mode === 'sign-in' || mode === 'sign-up' || mode === 'forgot' || mode === 'new-password') && (
            <form data-auth-form className={googleEnabled && (mode === 'sign-in' || mode === 'sign-up') ? 'mt-4 grid gap-4' : 'mt-6 grid gap-4'} onSubmit={submit} noValidate>
              {mode !== 'new-password' && emailField}
              {mode !== 'forgot' && passwordField}
              {mode === 'sign-in' && (
                <p className="-mt-1 text-[14px]">
                  <LinkButton onClick={() => go('forgot')}>Forgot your password?</LinkButton>
                </p>
              )}
              <Button type="submit" variant="primary" className="mt-1 w-full" loading={busy}>
                {mode === 'sign-in' ? 'Sign in' : mode === 'sign-up' ? 'Create account' : mode === 'forgot' ? 'Send reset link' : 'Save new password'}
              </Button>
              {mode === 'forgot' && (
                <button type="button" onClick={() => go('sign-in')} className="inline-flex min-h-10 items-center justify-center gap-1.5 text-[14px] font-semibold text-ink-2 hover:text-ink">
                  <ArrowLeft className="size-4" aria-hidden="true" /> Back to sign in
                </button>
              )}
            </form>
          )}

          {mode === 'sign-up' && (
            <p className="mt-5 text-[13px] text-ink-3">Your records sync through your account so they’re available on your other devices. Sample data always stays on the device where you load it.</p>
          )}
          <ul className="mt-8 divide-y divide-line border-y border-line text-[14px] lg:hidden">
            {PROMISES.map((item) => (
              <li key={item.title} className="flex gap-3 py-3">
                <item.icon className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden="true" />
                <p>
                  <span className="font-semibold text-ink">{item.title}</span> <span className="text-ink-2">{item.body}</span>
                </p>
              </li>
            ))}
          </ul>
          <p className="mt-8 text-[13px] text-ink-3">
            {BRAND.name} offers general financial education, not personalized legal, tax, investment or professional financial advice.
          </p>
        </div>
      </div>
    </main>
  );
}
