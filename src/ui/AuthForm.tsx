/** 이메일·비밀번호 로그인. 가입 확인과 비밀번호 재설정은 메일로 받은 코드로 한다 (명세 6.1). */
import { useState, type FormEvent } from 'react';
import { t, type MessageKey } from '../i18n';
import type { SyncApi, SyncUser } from '../sync/apiTypes';
import { SyncError } from '../sync/apiTypes';

type Mode = 'signin' | 'signup' | 'signupCode' | 'reset' | 'resetCode';

export function errorText(e: unknown): string {
  const code = e instanceof SyncError ? e.code : 'other';
  return t(`sync.err.${code}` as MessageKey);
}

export function AuthForm({
  getApi,
  initialEmail = '',
  lockEmail = false,
  allowSignUp = true,
  submitLabel,
  onUser,
  onCancel,
}: {
  getApi: () => Promise<SyncApi>;
  initialEmail?: string;
  lockEmail?: boolean;
  allowSignUp?: boolean;
  submitLabel?: string;
  onUser: (u: SyncUser) => Promise<void> | void;
  onCancel?: () => void;
}) {
  const [mode, setMode] = useState<Mode>('signin');
  const [email, setEmail] = useState(initialEmail);
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const go = (m: Mode) => {
    setMode(m);
    setError(null);
    setInfo(null);
    setCode('');
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const api = await getApi();
      const mail = email.trim();
      if (mode === 'signin') await onUser(await api.signIn(mail, password));
      else if (mode === 'signup') {
        if (password.length < 8) throw new SyncError('weak_password');
        const u = await api.signUp(mail, password);
        if (u) await onUser(u);
        else {
          go('signupCode');
          setInfo(t('sync.codeSent', { email: mail }));
        }
      } else if (mode === 'signupCode') await onUser(await api.verifySignup(mail, code));
      else if (mode === 'reset') {
        await api.sendReset(mail);
        go('resetCode');
        setInfo(t('sync.codeSent', { email: mail }));
      } else {
        if (password.length < 8) throw new SyncError('weak_password');
        await onUser(await api.verifyReset(mail, code, password));
      }
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const needPassword = mode === 'signin' || mode === 'signup' || mode === 'resetCode';
  const needCode = mode === 'signupCode' || mode === 'resetCode';
  const label =
    mode === 'signin'
      ? (submitLabel ?? t('sync.signIn'))
      : mode === 'signup'
        ? t('sync.signUpDo')
        : mode === 'reset'
          ? t('sync.resetDo')
          : mode === 'resetCode'
            ? t('sync.resetFinish')
            : t('sync.verify');

  return (
    <form className="auth-form" onSubmit={(e) => void submit(e)} noValidate>
      {info && <p className="settings-text">{info}</p>}
      <label className="field">
        <span className="field__label">{t('sync.email')}</span>
        <input
          type="email"
          autoComplete="email"
          required
          value={email}
          readOnly={lockEmail || mode === 'signupCode' || mode === 'resetCode'}
          onChange={(e) => setEmail(e.target.value)}
        />
      </label>
      {needCode && (
        <label className="field">
          <span className="field__label">{t('sync.code')}</span>
          <input inputMode="numeric" autoComplete="one-time-code" required value={code} onChange={(e) => setCode(e.target.value)} />
        </label>
      )}
      {needPassword && (
        <label className="field">
          <span className="field__label">{mode === 'signin' ? t('sync.password') : t('sync.passwordNew')}</span>
          <input
            type="password"
            autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
            required
            minLength={mode === 'signin' ? undefined : 8}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
      )}
      {error && (
        <p className="settings-error" role="alert">
          {error}
        </p>
      )}
      <div className="auth-form__actions">
        <button type="submit" className="btn btn--primary" disabled={busy || !email.trim()}>
          {label}
        </button>
        {onCancel && (
          <button type="button" className="btn" onClick={onCancel}>
            {t('sync.cancel')}
          </button>
        )}
      </div>
      <div className="auth-form__links">
        {mode === 'signin' ? (
          <>
            {allowSignUp && (
              <button type="button" className="link-btn" onClick={() => go('signup')}>
                {t('sync.toSignUp')}
              </button>
            )}
            <button type="button" className="link-btn" onClick={() => go('reset')}>
              {t('sync.toReset')}
            </button>
          </>
        ) : (
          <button type="button" className="link-btn" onClick={() => go('signin')}>
            {t('sync.back')}
          </button>
        )}
      </div>
    </form>
  );
}
