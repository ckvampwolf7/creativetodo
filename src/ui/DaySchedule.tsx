/** 하루 시간표 (명세 4장 '날짜와 시간'): 약속과 시간 블록을 시각순으로, 겹침·지연과 빈 시간을 함께 보여 준다. */
import { useEffect, useState } from 'react';
import { completeTask, reopenTask } from '../domain/rules';
import { dayAlert, dayItems, type DayItem } from '../domain/schedule';
import type { ISODate, Millis } from '../domain/types';
import { clock, dayWindow, MINUTE } from '../domain/zoned';
import { t } from '../i18n';
import { useApp } from '../state/AppState';
import { durationText } from './format';
import { IconLock, IconPlus, IconRepeat, IconShuffle } from './icons';

/** 지연·현재 시각 표시를 위해 30초마다 다시 그린다 */
export function useNow(): Millis {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 30_000);
    const vis = () => setNow(Date.now());
    document.addEventListener('visibilitychange', vis);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', vis);
    };
  }, []);
  return now;
}

export interface EventRef {
  eventId: string;
  date: ISODate;
}

interface Props {
  date: ISODate;
  selectedTask?: string;
  onOpenTask: (id: string) => void;
  onOpenEvent: (e: EventRef) => void;
  onAddEvent: (date: ISODate) => void;
  onReschedule: (date: ISODate) => void;
}

type Row = { kind: 'item'; item: DayItem } | { kind: 'free'; start: Millis; end: Millis } | { kind: 'now'; at: Millis };

const MIN_GAP = 15 * MINUTE;

function buildRows(items: DayItem[], win: { start: Millis; end: Millis }, from: Millis, now: Millis | null): Row[] {
  const rows: Row[] = [];
  let cursor = Math.max(win.start, from);
  for (const item of items) {
    const gapEnd = Math.min(item.start, win.end);
    if (gapEnd - cursor >= MIN_GAP) rows.push({ kind: 'free', start: cursor, end: gapEnd });
    rows.push({ kind: 'item', item });
    cursor = Math.max(cursor, item.end);
  }
  if (win.end - cursor >= MIN_GAP) rows.push({ kind: 'free', start: cursor, end: win.end });
  if (now !== null) {
    // 지금 표시는 시작 시각이 지금 이후인 첫 행 앞에 둔다
    const i = rows.findIndex((r) => (r.kind === 'now' ? false : r.kind === 'item' ? r.item.start > now : r.start >= now));
    rows.splice(i < 0 ? rows.length : i, 0, { kind: 'now', at: now });
  }
  return rows;
}

export function DaySchedule({ date, selectedTask, onOpenTask, onOpenEvent, onAddEvent, onReschedule }: Props) {
  const { db, today, run } = useApp();
  const now = useNow();
  const tz = db.settings.timeZone;
  const items = dayItems(db, date, today, now);
  const past = date < today;
  const alert = past ? { conflicts: 0, late: 0 } : dayAlert(items);
  const win = dayWindow(date, db.settings.dayStart, db.settings.dayEnd, tz);
  const isToday = date === today;
  const rows = buildRows(items, win, isToday ? now : win.start, isToday ? now : null);
  const hm = (ms: Millis) => clock(ms, tz);

  return (
    <section className="sched" aria-label={t('schedule.title')}>
      {(alert.conflicts > 0 || alert.late > 0) && (
        <div className="sched-alert" role="status">
          <p className="sched-alert__text">
            {[alert.conflicts > 0 && t('schedule.alertConflicts', { n: alert.conflicts }), alert.late > 0 && t('schedule.alertLate', { n: alert.late })]
              .filter(Boolean)
              .join(' · ')}
            <span className="sched-alert__hint">{t('schedule.alertHint')}</span>
          </p>
          <button type="button" className="btn btn--primary btn--small" onClick={() => onReschedule(date)}>
            <IconShuffle width={16} height={16} /> {t('schedule.reschedule')}
          </button>
        </div>
      )}

      <div className="sched__tools">
        <h2 className="group-title sched__title">{t('schedule.title')}</h2>
        <button type="button" className="btn btn--small" onClick={() => onAddEvent(date)}>
          <IconPlus width={16} height={16} /> {t('schedule.addEvent')}
        </button>
        <button
          type="button"
          className="btn btn--small"
          disabled={past}
          title={past ? t('schedule.pastDay') : undefined}
          onClick={() => onReschedule(date)}
        >
          <IconShuffle width={16} height={16} /> {t('schedule.reschedule')}
        </button>
      </div>

      {items.length === 0 && <p className="sched__empty">{t('schedule.empty')}</p>}

      {items.length > 0 && (
        <ol className="sched__list">
          {rows.map((r, i) => {
            if (r.kind === 'now')
              return (
                <li key="now" className="sched-now" aria-label={t('schedule.now', { time: hm(r.at) })}>
                  <span className="sched-now__label">{hm(r.at)}</span>
                </li>
              );
            if (r.kind === 'free')
              return (
                <li key={`free-${i}`} className="sched-free">
                  <span className="sched__time" aria-hidden="true">{hm(r.start)}</span>
                  <span className="sched-free__text">
                    <span className="sr-only">{t('schedule.from', { start: hm(r.start) })} </span>
                    {t('schedule.free', { d: durationText(Math.round((r.end - r.start) / MINUTE)) })}
                  </span>
                </li>
              );
            const it = r.item;
            const len = durationText(Math.round((it.end - it.start) / MINUTE));
            if (it.kind === 'event') {
              return (
                <li key={`e-${it.occ.eventId}-${it.occ.date}`} className={`sched-item sched-item--event ${it.conflict ? 'is-conflict' : ''}`}>
                  <span className="sched__time" aria-hidden="true">
                    {hm(it.start)}
                    <span className="sched__end">{hm(it.end)}</span>
                  </span>
                  <button type="button" className="sched-card" onClick={() => onOpenEvent({ eventId: it.occ.eventId, date: it.occ.date })}>
                    <span className="sr-only">{t('schedule.range', { start: hm(it.start), end: hm(it.end) })} </span>
                    <span className="sched-card__title">{it.occ.title}</span>
                    <span className="sched-card__meta">
                      <span className="tag tag--event">{t('schedule.event')}</span>
                      <span>{len}</span>
                      {it.occ.recurring && (
                        <span className="sched-card__icon" title={t('schedule.repeat')}>
                          <IconRepeat width={14} height={14} /> {it.occ.changed ? t('schedule.changed') : t('schedule.repeat')}
                        </span>
                      )}
                      {it.conflict && <span className="tag tag--due">{t('schedule.conflict')}</span>}
                    </span>
                  </button>
                </li>
              );
            }
            const done = !!it.task.completedAt;
            const title = it.task.title || t('task.untitled');
            return (
              <li
                key={`b-${it.task.id}`}
                className={`sched-item sched-item--task ${done ? 'is-done' : ''} ${it.conflict && !done ? 'is-conflict' : ''} ${it.inProgress ? 'is-doing' : ''} ${it.task.id === selectedTask ? 'is-selected' : ''}`}
              >
                <span className="sched__time" aria-hidden="true">
                  {hm(it.start)}
                  <span className="sched__end">{hm(it.end)}</span>
                </span>
                <span className="sched-card sched-card--task">
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={done}
                    aria-label={t('task.completeLabel', { title })}
                    className="check"
                    onClick={() =>
                      done ? run((d, at) => reopenTask(d, it.task.id, at)) : run((d, at) => completeTask(d, it.task.id, at), { toast: t('toast.completed') })
                    }
                  >
                    <svg viewBox="0 0 20 20" aria-hidden="true">
                      <path d="M5 10.4 8.4 13.8 15 6.6" />
                    </svg>
                  </button>
                  <button type="button" className="sched-card__body" onClick={() => onOpenTask(it.task.id)}>
                    <span className="sr-only">{t('schedule.range', { start: hm(it.start), end: hm(it.end) })} </span>
                    <span className="sched-card__title">{title}</span>
                    <span className="sched-card__meta">
                      <span>{len}</span>
                      {done && <span className="tag">{t('schedule.done')}</span>}
                      {it.inProgress && <span className="tag tag--doing">{t('schedule.inProgress')}</span>}
                      {it.block.locked && !done && (
                        <span className="sched-card__icon">
                          <IconLock width={14} height={14} /> {t('schedule.locked')}
                        </span>
                      )}
                      {it.conflict && !done && <span className="tag tag--due">{t('schedule.conflict')}</span>}
                      {it.late && !done && !past && <span className="tag tag--warn">{t('schedule.late')}</span>}
                    </span>
                  </button>
                </span>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
