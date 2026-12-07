/** 설정: 계획 시간(동기화 대상)과 이 기기의 알림 설정 (명세 4장 '알림', 6.2) */
import { useEffect, useState } from 'react';
import { deviceTimeZone } from '../domain/dates';
import type { NotifyPrefs } from '../domain/notify';
import { updatePlanning, type PlanningPatch } from '../domain/rules';
import { t, type MessageKey } from '../i18n';
import { useApp } from '../state/AppState';
import { enableExact, isNative, loadPrefs, onPrefsChange, permissionInfo, requestPermission, savePrefs, type PermissionInfo } from '../platform/notifier';

const WEEK = [1, 2, 3, 4, 5, 6, 7];

function timeZones(): string[] {
  try {
    return (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.('timeZone') ?? [];
  } catch {
    return [];
  }
}

export function PlanningSettings() {
  const { db, run } = useApp();
  const s = db.settings;
  const [bad, setBad] = useState(false);
  const [tzText, setTzText] = useState(s.timeZone);
  const [prevTz, setPrevTz] = useState(s.timeZone);
  if (prevTz !== s.timeZone) {
    setPrevTz(s.timeZone);
    setTzText(s.timeZone);
  }
  const device = deviceTimeZone();
  const apply = (patch: PlanningPatch) => {
    const before = db.settings;
    const tx = run((d, now) => updatePlanning(d, patch, now));
    const unchanged = Object.entries(patch).every(([k, v]) => JSON.stringify(before[k as keyof typeof before]) === JSON.stringify(v));
    setBad(!tx && !unchanged);
  };

  return (
    <div className="settings-block">
      <h2 className="group-title">{t('settings.planning')}</h2>
      <div className="settings-grid">
        <label className="field">
          <span className="field__label">{t('settings.timeZone')}</span>
          <input
            list="tz-list"
            value={tzText}
            onChange={(e) => setTzText(e.target.value)}
            onBlur={() => tzText !== s.timeZone && apply({ timeZone: tzText.trim() })}
            onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
          />
          <datalist id="tz-list">
            {timeZones().map((z) => (
              <option key={z} value={z} />
            ))}
          </datalist>
        </label>
        <label className="field">
          <span className="field__label">{t('settings.dayStart')}</span>
          <input type="time" step={300} value={s.dayStart} onChange={(e) => e.target.value && apply({ dayStart: e.target.value })} />
        </label>
        <label className="field">
          <span className="field__label">{t('settings.dayEnd')}</span>
          <input type="time" step={300} value={s.dayEnd} onChange={(e) => e.target.value && apply({ dayEnd: e.target.value })} />
        </label>
      </div>
      {s.timeZone !== device && (
        <button type="button" className="btn btn--small" onClick={() => apply({ timeZone: device })}>
          {t('settings.useDeviceTz', { tz: device })}
        </button>
      )}
      <p className="settings-text settings-text--quiet">{t('settings.timeZoneHint')}</p>
      <fieldset className="weekdays" aria-label={t('settings.workDays')}>
        <legend className="field__label">{t('settings.workDays')}</legend>
        {WEEK.map((d) => (
          <label key={d} className={`weekdays__day ${s.workDays.includes(d) ? 'is-on' : ''}`}>
            <input
              type="checkbox"
              checked={s.workDays.includes(d)}
              onChange={(e) => apply({ workDays: e.target.checked ? [...s.workDays, d] : s.workDays.filter((x) => x !== d) })}
            />
            {t(`weekday.${d}` as MessageKey)}
          </label>
        ))}
      </fieldset>
      {bad && (
        <p className="settings-error" role="alert">
          {t('settings.planBad')}
        </p>
      )}
    </div>
  );
}

export function NotifySettings() {
  const [prefs, setPrefs] = useState<NotifyPrefs>(loadPrefs);
  const [perm, setPerm] = useState<PermissionInfo | null>(null);
  const [exactDenied, setExactDenied] = useState(false);
  useEffect(() => onPrefsChange(() => setPrefs(loadPrefs())), []);
  useEffect(() => {
    void permissionInfo().then(setPerm);
    const onVis = () => document.visibilityState === 'visible' && void permissionInfo().then(setPerm);
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);
  const set = (p: Partial<NotifyPrefs>) => savePrefs({ ...prefs, ...p });
  const lead = (v: string) => Math.max(0, Math.min(240, Math.round(Number(v) || 0)));

  return (
    <div className="settings-block">
      <h2 className="group-title">{t('settings.notify')}</h2>
      {!isNative && <p className="settings-text">{t('settings.notifyWeb')}</p>}
      {isNative && perm && !perm.granted && (
        <p className="settings-text">
          {t('settings.notifyDenied')}{' '}
          <button type="button" className="btn btn--small" onClick={() => void requestPermission().then(() => permissionInfo().then(setPerm))}>
            {t('settings.notifyAllow')}
          </button>
        </p>
      )}
      <div className="settings-row">
        <label className="check-field">
          <input type="checkbox" checked={prefs.events} onChange={(e) => set({ events: e.target.checked })} />
          {t('settings.notifyEvents')}
        </label>
        <label className="field field--inline">
          <input type="number" inputMode="numeric" min={0} max={240} step={5} disabled={!prefs.events} value={prefs.eventLeadMin} onChange={(e) => set({ eventLeadMin: lead(e.target.value) })} />
          <span className="field__label">{t('settings.notifyEventLead')}</span>
        </label>
      </div>
      <div className="settings-row">
        <label className="check-field">
          <input type="checkbox" checked={prefs.blocks} onChange={(e) => set({ blocks: e.target.checked })} />
          {t('settings.notifyBlocks')}
        </label>
        <label className="field field--inline">
          <input type="number" inputMode="numeric" min={0} max={240} step={5} disabled={!prefs.blocks} value={prefs.blockLeadMin} onChange={(e) => set({ blockLeadMin: lead(e.target.value) })} />
          <span className="field__label">{t('settings.notifyBlockLead')}</span>
        </label>
      </div>
      {isNative && (
        <>
          <label className="check-field">
            <input
              type="checkbox"
              checked={prefs.exact}
              onChange={(e) => {
                const on = e.target.checked;
                void enableExact(on).then((granted) => setExactDenied(on && !granted));
              }}
            />
            {t('settings.notifyExact')}
          </label>
          <p className="settings-text settings-text--quiet">{t('settings.notifyExactHint')}</p>
          {exactDenied && <p className="settings-error">{t('settings.notifyExactDenied')}</p>}
        </>
      )}
      <p className="settings-text settings-text--quiet">{t('settings.notifyDevice')}</p>
    </div>
  );
}
