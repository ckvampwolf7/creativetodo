/** 설정 › 동기화 (명세 6.1, 6.2) */
import { useEffect, useRef, useState } from 'react';
import { APP_NAME } from '../config/app';
import { backupFileName, exportBackup } from '../domain/backup';
import { t, type MessageKey } from '../i18n';
import { saveTextFile } from '../platform/files';
import { useApp } from '../state/AppState';
import type { SyncUser } from '../sync/apiTypes';
import type { EnablePlan } from '../sync/engine';
import { AuthForm, errorText } from './AuthForm';
import { ChoiceDialog } from './Dialog';
import { shortDateTime } from './format';

export function SyncSettings() {
  const { sync, syncStatus: st, db, toast } = useApp();
  const [signingIn, setSigningIn] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [plan, setPlan] = useState<EnablePlan | null>(null);
  const [askSignOut, setAskSignOut] = useState(false);
  const [askDelete, setAskDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const chosen = useRef(false);

  // 다른 탭에서 끄거나 켜면 열려 있던 로그인 양식을 닫는다
  useEffect(() => {
    if (st.phase !== 'off') setSigningIn(false);
  }, [st.phase]);

  const backup = async () => {
    const now = Date.now();
    const where = await saveTextFile(backupFileName(now, `${APP_NAME}-before-sync`), JSON.stringify(exportBackup(db, now), null, 2), 'safety');
    toast(t('sync.backupSaved', { where }));
  };

  const finish = async (p: EnablePlan, mode: 'merge' | 'replace') => {
    setError(null);
    try {
      if (p.needChoice) await backup();
      await sync.finishEnable(p, mode);
      toast(t('sync.enabled'));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setPlan(null);
    }
  };

  const onUser = async (user: SyncUser) => {
    setPreparing(true);
    try {
      const p = await sync.prepareEnable(user);
      setSigningIn(false);
      if (p.needChoice) {
        chosen.current = false;
        setPlan(p);
      }
      // 한쪽만 데이터가 있으면 묻지 않는다: 기기가 비었으면 계정 데이터를, 아니면 합친다
      else await finish(p, p.local.total === 0 && p.remote.total > 0 ? 'replace' : 'merge');
    } finally {
      setPreparing(false);
    }
  };

  // 고르지 않고 닫으면 로그인도 취소한다 (고르면 onClose 다음에 onSelect 가 바로 불린다)
  const closePlan = () => {
    queueMicrotask(() => {
      if (chosen.current) return;
      setPlan(null);
      void sync.getApi().then((api) => api.signOut());
    });
  };
  const choose = (p: EnablePlan, mode: 'merge' | 'replace') => {
    chosen.current = true;
    void finish(p, mode);
  };

  const onResume = async (user: SyncUser) => {
    const r = await sync.resume(user);
    if (r === 'otherAccount') {
      await (await sync.getApi()).signOut();
      setError(t('sync.otherAccount'));
    }
  };

  const signOut = async (keep: boolean) => {
    await sync.signOut(keep);
    toast(t('sync.signedOutDone'));
  };

  const deleteAccount = async () => {
    setError(null);
    try {
      await sync.deleteAccount();
      toast(t('sync.deleted'));
    } catch (e) {
      setError(errorText(e));
    }
  };

  const on = st.phase !== 'off';
  const counts = plan && {
    lt: plan.local.tasks,
    lp: plan.local.projects,
    le: plan.local.events,
    rt: plan.remote.tasks,
    rp: plan.remote.projects,
    re: plan.remote.events,
  };

  return (
    <div className="settings-block" id="sync">
      <h2 className="group-title">{t('sync.title')}</h2>

      {!on && !signingIn && (
        <>
          <p className="settings-text">{t('sync.offText')}</p>
          <p className="settings-text settings-text--quiet">{t('sync.offPending', { n: st.pending })}</p>
          <button type="button" className="btn btn--primary" onClick={() => setSigningIn(true)}>
            {t('sync.enable')}
          </button>
        </>
      )}

      {!on && signingIn && (
        <>
          {preparing && <p className="settings-text">{t('sync.preparing')}</p>}
          <AuthForm getApi={() => sync.getApi()} onUser={onUser} onCancel={() => setSigningIn(false)} />
        </>
      )}

      {st.phase === 'signedOut' && (
        <>
          <p className="settings-text">{t('sync.signedOutText')}</p>
          <AuthForm getApi={() => sync.getApi()} initialEmail={st.email ?? ''} lockEmail allowSignUp={false} onUser={onResume} />
          <p className="settings-text settings-text--quiet">{t('sync.pending', { n: st.pending })}</p>
          <button type="button" className="btn" onClick={() => setAskSignOut(true)}>
            {t('sync.signOut')}
          </button>
        </>
      )}

      {on && st.phase !== 'signedOut' && (
        <>
          <p className="settings-text">{t('sync.account', { email: st.email ?? '' })}</p>
          <p className="settings-text" aria-live="polite">
            {st.lastSyncAt ? t('sync.lastSync', { time: shortDateTime(st.lastSyncAt) }) : t('sync.never')}
            {' · '}
            {t('sync.pending', { n: st.pending })}
          </p>
          {st.phase !== 'idle' && <p className={`settings-text sync-phase sync-phase--${st.phase}`}>{t(`sync.phase.${st.phase}` as MessageKey)}</p>}
          <div className="auth-form__actions">
            <button type="button" className="btn btn--primary" onClick={() => sync.kick()} disabled={st.phase === 'syncing'}>
              {t('sync.now')}
            </button>
            <button type="button" className="btn" onClick={() => setAskSignOut(true)}>
              {t('sync.signOut')}
            </button>
            <button type="button" className="btn btn--danger" onClick={() => setAskDelete(true)}>
              {t('sync.delete')}
            </button>
          </div>
          <p className="settings-text settings-text--quiet">{t('sync.deleteWeb')}</p>
        </>
      )}

      {error && (
        <p className="settings-error" role="alert">
          {error}
        </p>
      )}

      <ChoiceDialog
        open={!!plan}
        title={plan?.otherAccount ? t('sync.choiceOtherTitle') : t('sync.choiceTitle')}
        message={plan && counts ? (plan.otherAccount ? t('sync.choiceOther') : '') + t('sync.choiceMsg', counts) : ''}
        onClose={closePlan}
        cancelLabel={t('sync.cancel')}
        choices={
          plan
            ? [
                { label: t('sync.merge'), hint: t('sync.mergeHint'), primary: true, onSelect: () => choose(plan, 'merge') },
                { label: t('sync.replace'), hint: t('sync.replaceHint'), danger: true, onSelect: () => choose(plan, 'replace') },
              ]
            : []
        }
      />

      <ChoiceDialog
        open={askSignOut}
        title={t('sync.signOut')}
        message={(st.pending > 0 ? t('sync.signOutPending', { n: st.pending }) : '') + t('sync.signOutMsg')}
        onClose={() => setAskSignOut(false)}
        cancelLabel={t('sync.cancel')}
        choices={[
          { label: t('sync.keep'), hint: t('sync.keepHint'), primary: true, onSelect: () => void signOut(true) },
          { label: t('sync.wipe'), danger: true, onSelect: () => void signOut(false) },
        ]}
      />

      <ChoiceDialog
        open={askDelete}
        title={t('sync.delete')}
        message={t('sync.deleteMsg')}
        onClose={() => setAskDelete(false)}
        cancelLabel={t('sync.cancel')}
        choices={[{ label: t('sync.deleteDo'), danger: true, onSelect: () => void deleteAccount() }]}
      />
    </div>
  );
}
