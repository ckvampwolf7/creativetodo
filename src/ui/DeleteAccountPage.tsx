/** 앱 없이 계정을 지우는 웹 페이지 (명세 6.1): #/delete-account */
import { useState } from 'react';
import { APP_NAME } from '../config/app';
import { t } from '../i18n';
import type { SyncApi, SyncUser } from '../sync/apiTypes';
import { AuthForm, errorText } from './AuthForm';

export function DeleteAccountPage() {
  const [api, setApi] = useState<SyncApi | null>(null);
  const [user, setUser] = useState<SyncUser | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const getApi = async () => {
    if (api) return api;
    const { createSyncApi } = await import('../sync/api');
    const a = await createSyncApi(undefined, { ephemeral: true });
    setApi(a);
    return a;
  };

  const del = async () => {
    setBusy(true);
    setError(null);
    try {
      await (await getApi()).deleteAccount();
      setDone(true);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="delete-page">
      <h1 className="view-title">{t('delpage.title')}</h1>
      <p className="settings-text">{t('delpage.intro', { app: APP_NAME })}</p>
      {/* Play 계정 삭제 요건: 삭제 방법, 지워지는 데이터와 남는 데이터, 보관 기간 */}
      <h2 className="group-title">{t('delpage.stepsTitle')}</h2>
      <p className="settings-text">{t('delpage.steps')}</p>
      <h2 className="group-title">{t('delpage.deletedTitle')}</h2>
      <p className="settings-text">{t('delpage.deleted')}</p>
      <h2 className="group-title">{t('delpage.keptTitle')}</h2>
      <p className="settings-text">{t('delpage.kept')}</p>
      {done ? (
        <p className="settings-text" role="status">
          {t('delpage.done')}
        </p>
      ) : user ? (
        <>
          <p className="settings-text">{t('delpage.confirm', { email: user.email })}</p>
          <div className="auth-form__actions">
            <button type="button" className="btn btn--primary btn--danger" disabled={busy} onClick={() => void del()}>
              {t('sync.deleteDo')}
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => {
                void api?.signOut();
                setUser(null);
              }}
            >
              {t('sync.cancel')}
            </button>
          </div>
        </>
      ) : (
        <AuthForm getApi={getApi} allowSignUp={false} submitLabel={t('delpage.signIn')} onUser={setUser} />
      )}
      {error && (
        <p className="settings-error" role="alert">
          {error}
        </p>
      )}
      <p className="settings-text">
        <a href="#/today" onClick={() => window.location.reload()}>
          {t('delpage.back')}
        </a>
      </p>
    </main>
  );
}
