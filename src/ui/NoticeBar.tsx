/** 웹: 열려 있는 동안 화면 안에서 보여 주는 일정 알림 (Android 는 시스템 알림을 쓴다) */
import { useEffect, useState } from 'react';
import type { Notice } from '../domain/notify';
import { clock } from '../domain/zoned';
import { t } from '../i18n';
import { useApp } from '../state/AppState';
import { actOnNotice, dismissNotice, isNative, subscribeActiveNotices } from '../platform/notifier';
import { IconBell } from './icons';

export function NoticeBar() {
  const { db } = useApp();
  const [list, setList] = useState<Notice[]>([]);
  useEffect(() => (isNative ? undefined : subscribeActiveNotices(setList)), []);
  if (list.length === 0) return null;
  const tz = db.settings.timeZone;
  return (
    <div className="notices" role="region" aria-label={t('notify.inApp')} aria-live="assertive">
      {list.map((n) => (
        <div key={n.key} className="notice" role="alert">
          <span className="notice__icon">
            <IconBell />
          </span>
          <span className="notice__text">
            <span className="notice__title">{n.title || t('task.untitled')}</span>
            <span className="notice__time">
              {clock(n.start, tz)}–{clock(n.end, tz)} · {n.kind === 'event' ? t('schedule.event') : t('notify.blockStart')}
            </span>
          </span>
          <span className="notice__actions">
            {n.kind === 'block' ? (
              <>
                <button type="button" className="btn btn--small btn--primary" onClick={() => actOnNotice(n, 'start')}>
                  {t('notify.start')}
                </button>
                <button type="button" className="btn btn--small" onClick={() => actOnNotice(n, 'reschedule')}>
                  {t('notify.reschedule')}
                </button>
              </>
            ) : (
              <button type="button" className="btn btn--small" onClick={() => actOnNotice(n, 'open')}>
                {t('notify.open')}
              </button>
            )}
            <button type="button" className="toast__close" aria-label={t('detail.close')} onClick={() => dismissNotice(n.key)}>
              ×
            </button>
          </span>
        </div>
      ))}
    </div>
  );
}
