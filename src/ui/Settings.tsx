import { useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { APP_NAME, WEB_URL } from '../config/app';
import { backupFileName, exportBackup, parseBackup, type ParseResult } from '../domain/backup';
import { detectLocale, loadLocalePref, LOCALES, saveLocalePref, t, type LocalePref } from '../i18n';
import { useApp } from '../state/AppState';
import { saveTextFile } from '../platform/files';
import { isPersisted, requestPersistence } from '../platform/persist';
import { ChoiceDialog } from './Dialog';
import type { ViewProps } from './Views';
import { IconMenu } from './icons';
import { NotifySettings, PlanningSettings } from './SettingsSchedule';
import { SyncSettings } from './SyncSettings';
import { restoreTx } from '../sync/model';

declare const __APP_VERSION__: string;

/** 화면 언어. 이 기기에만 저장하고 바로 바꾼다. 언어 이름은 그 언어로 쓴다. */
function LanguageSettings() {
  const [pref, setPref] = useState<LocalePref>(loadLocalePref);
  const choose = (p: LocalePref) => {
    setPref(p);
    saveLocalePref(p);
  };
  return (
    <div className="settings-block">
      <h2 className="group-title" id="settings-language">
        {t('settings.language')}
      </h2>
      <label className="field">
        <span className="sr-only">{t('settings.language')}</span>
        <select aria-labelledby="settings-language" value={pref} onChange={(e) => choose(e.target.value as LocalePref)}>
          <option value="auto">{t('settings.languageAuto', { lang: t(`lang.${detectLocale()}`) })}</option>
          {LOCALES.map((l) => (
            <option key={l} value={l} lang={l}>
              {t(`lang.${l}`)}
            </option>
          ))}
        </select>
      </label>
      <p className="settings-text settings-text--quiet">{t('settings.languageHint')}</p>
    </div>
  );
}

export function SettingsView({ go, narrow }: ViewProps) {
  const { db, replaceAll, toast, run, sync } = useApp();
  const fileRef = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<Extract<ParseResult, { ok: true }> | null>(null);
  const [error, setError] = useState(false);
  const [persisted, setPersisted] = useState<boolean | null>(null);
  const native = Capacitor.isNativePlatform();

  useEffect(() => {
    void isPersisted().then(setPersisted);
  }, []);

  const doExport = async () => {
    const now = Date.now();
    const where = await saveTextFile(backupFileName(now, APP_NAME), JSON.stringify(exportBackup(db, now), null, 2), 'export');
    toast(t('settings.exported', { where }));
  };

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    setError(false);
    const r = parseBackup(await file.text());
    if (fileRef.current) fileRef.current.value = '';
    if (!r.ok) {
      setError(true);
      return;
    }
    setPending(r);
  };

  const doRestore = async () => {
    if (!pending) return;
    const now = Date.now();
    // 현재 데이터를 백업 파일로 먼저 저장한 뒤 전체를 교체한다.
    await saveTextFile(backupFileName(now, `${APP_NAME}-before-restore`), JSON.stringify(exportBackup(db, now), null, 2), 'safety');
    // 동기화 중이면 전체 교체 대신 변경으로 복원해 다른 기기에도 보낸다 (명세 6.1)
    if (sync.enabled) run((d, at) => restoreTx(d, pending.db, at));
    else await replaceAll(pending.db);
    setPending(null);
    toast(t('toast.restoredBackup'));
  };

  return (
    <section className="view view--settings">
      <header className="view-head">
        {narrow && (
          <button type="button" className="icon-btn view-head__menu" aria-label={t('nav.menu')} onClick={() => go({ view: 'nav' })}>
            <IconMenu />
          </button>
        )}
        <div className="view-head__text">
          <h1 className="view-title">{t('settings.title')}</h1>
        </div>
      </header>

      <LanguageSettings />
      <SyncSettings />
      <PlanningSettings />
      <NotifySettings />

      <div className="settings-block">
        <h2 className="group-title">{t('settings.backup')}</h2>
        <p className="settings-text">{t('settings.exportHint')}</p>
        <button type="button" className="btn btn--primary" onClick={() => void doExport()}>
          {t('settings.export')}
        </button>
        <p className="settings-text">{t('settings.importHint')}</p>
        <label className="btn file-btn">
          {t('settings.import')}
          <input ref={fileRef} type="file" accept="application/json,.json" className="sr-only" onChange={(e) => void onFile(e.target.files?.[0])} />
        </label>
        {error && (
          <p className="settings-error" role="alert">
            {t('settings.importBad')}
          </p>
        )}
      </div>

      <div className="settings-block">
        <h2 className="group-title">{t('settings.storage')}</h2>
        <p className="settings-text">{native ? t('settings.storageAndroid') : t('settings.storageWeb')}</p>
        {!native && persisted !== null && (
          <p className="settings-text">
            {persisted ? t('settings.persisted') : t('settings.notPersisted')}{' '}
            {!persisted && (
              <button type="button" className="btn btn--small" onClick={() => void requestPersistence(true).then(setPersisted)}>
                {t('settings.persist')}
              </button>
            )}
          </p>
        )}
      </div>

      <div className="settings-block">
        <h2 className="group-title">{t('settings.about')}</h2>
        {/* 웹은 같은 사이트의 페이지, Android 는 공개 웹 주소를 시스템 브라우저로 연다 */}
        <p className="settings-text settings-links">
          <a href={native ? `${WEB_URL}/privacy.html` : './privacy.html'} target="_blank" rel="noopener">
            {t('settings.privacy')}
          </a>
          <a href={native ? `${WEB_URL}/delete-account.html` : './delete-account.html'} target="_blank" rel="noopener">
            {t('settings.deletePage')}
          </a>
        </p>
        <p className="settings-text settings-text--quiet">{t('settings.version', { v: __APP_VERSION__ })}</p>
      </div>

      <ChoiceDialog
        open={!!pending}
        title={t('settings.import')}
        message={pending ? t('settings.importConfirm', pending.counts) + (sync.enabled ? `
${t('sync.restoreWarn')}` : '') : ''}
        onClose={() => setPending(null)}
        cancelLabel={t('confirm.cancel')}
        choices={[{ label: t('settings.importDo'), danger: true, onSelect: () => void doRestore() }]}
      />
    </section>
  );
}
