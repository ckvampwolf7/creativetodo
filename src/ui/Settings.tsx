import { useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { APP_NAME } from '../config/app';
import { backupFileName, exportBackup, parseBackup, type ParseResult } from '../domain/backup';
import { t } from '../i18n';
import { useApp } from '../state/AppState';
import { saveTextFile } from '../platform/files';
import { isPersisted, requestPersistence } from '../platform/persist';
import { ChoiceDialog } from './Dialog';
import type { ViewProps } from './Views';
import { IconMenu } from './icons';
import { NotifySettings, PlanningSettings } from './SettingsSchedule';

declare const __APP_VERSION__: string;

export function SettingsView({ go, narrow }: ViewProps) {
  const { db, store, replaceAll, toast } = useApp();
  const fileRef = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<Extract<ParseResult, { ok: true }> | null>(null);
  const [error, setError] = useState(false);
  const [persisted, setPersisted] = useState<boolean | null>(null);
  const [pendingCount, setPendingCount] = useState(0);
  const native = Capacitor.isNativePlatform();

  useEffect(() => {
    void isPersisted().then(setPersisted);
    void store.pendingChangeCount().then(setPendingCount);
  }, [store, db]);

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
    await replaceAll(pending.db);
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
        <p className="settings-text">{t('settings.pending', { n: pendingCount })}</p>
        <p className="settings-text settings-text--quiet">{t('settings.version', { v: __APP_VERSION__ })}</p>
      </div>

      <ChoiceDialog
        open={!!pending}
        title={t('settings.import')}
        message={pending ? t('settings.importConfirm', pending.counts) : ''}
        onClose={() => setPending(null)}
        cancelLabel={t('confirm.cancel')}
        choices={[{ label: t('settings.importDo'), danger: true, onSelect: () => void doRestore() }]}
      />
    </section>
  );
}
