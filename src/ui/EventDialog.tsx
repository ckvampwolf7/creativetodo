/** 고정 약속 추가·수정 (명세 4장): 반복 약속은 ‘이번만’ 또는 ‘전체’를 골라 수정하고, ‘+15분’·‘+30분’으로 종료를 늘린다. */
import { useState } from 'react';
import { weekday } from '../domain/dates';
import { addEvent, deleteEvent, extendEvent, updateEvent } from '../domain/rules';
import { occurrenceOn } from '../domain/schedule';
import type { ISODate, Millis } from '../domain/types';
import { ceil5, clock, formatHM, fromZoned, parseHM, toZoned } from '../domain/zoned';
import { t, type MessageKey } from '../i18n';
import { useApp } from '../state/AppState';
import { Dialog } from './Dialog';
import { fullDate } from './format';
import { ConflictCopies } from './ConflictCopies';

export type EventDialogTarget = { mode: 'new'; date: ISODate } | { mode: 'edit'; eventId: string; date: ISODate };

const WEEK = [1, 2, 3, 4, 5, 6, 7];

export function EventDialog({ target, onClose }: { target: EventDialogTarget | null; onClose: () => void }) {
  return (
    <Dialog open={!!target} onClose={onClose} title={target?.mode === 'edit' ? t('event.edit') : t('event.new')} className="dialog--form">
      {target && <EventForm key={target.mode === 'edit' ? `${target.eventId}-${target.date}` : `new-${target.date}`} target={target} onClose={onClose} />}
    </Dialog>
  );
}

function defaultStart(date: ISODate, today: ISODate, dayStart: string, now: Millis, tz: string): number {
  if (date !== today) return parseHM(dayStart);
  const m = toZoned(ceil5(now), tz).minutes;
  return Math.min(Math.max(Math.ceil(m / 30) * 30, parseHM(dayStart)), 23 * 60);
}

function EventForm({ target, onClose }: { target: EventDialogTarget; onClose: () => void }) {
  const { db, run, today, now } = useApp();
  const tz = db.settings.timeZone;
  const ev = target.mode === 'edit' ? db.events[target.eventId] : undefined;
  const occ = ev ? occurrenceOn(ev, target.date, tz) : null;
  const recurring = !!ev?.repeat;

  const initStart = occ ? toZoned(occ.start, tz).minutes : defaultStart(target.date, today, db.settings.dayStart, now(), tz);
  const initEnd = occ ? toZoned(occ.end, tz).minutes : Math.min(initStart + 60, 24 * 60 - 5);

  const [title, setTitle] = useState(ev?.title ?? '');
  const [notes, setNotes] = useState(ev?.notes ?? '');
  const [date, setDate] = useState<ISODate>(target.date);
  const [start, setStart] = useState(formatHM(initStart));
  const [end, setEnd] = useState(formatHM(initEnd));
  const [repeat, setRepeat] = useState(recurring);
  const [days, setDays] = useState<number[]>(ev?.repeat?.weekdays ?? [weekday(target.date)]);
  const [until, setUntil] = useState(ev?.repeat?.until ?? '');
  const [scope, setScope] = useState<'once' | 'all'>(recurring ? 'once' : 'all');
  const [error, setError] = useState<MessageKey | null>(null);

  if (target.mode === 'edit' && (!ev || !occ)) {
    // 다른 탭·기기에서 지워졌거나 회차가 취소됨
    return (
      <div className="dialog__actions">
        <button type="button" className="btn" onClick={onClose}>
          {t('detail.close')}
        </button>
      </div>
    );
  }

  const onceOnly = recurring && scope === 'once';

  const save = () => {
    const s = parseHM(start);
    const e = parseHM(end);
    if (!onceOnly && !title.trim()) return setError('event.needTitle');
    if (!(e > s)) return setError('event.bad');
    if (repeat && !onceOnly && days.length === 0) return setError('event.needDay');
    const rep = repeat ? { weekdays: days, until: until || null } : null;
    if (target.mode === 'new') {
      run((d, at) => addEvent(d, { title, notes, start: fromZoned(date, s, tz), end: fromZoned(date, e, tz), repeat: rep }, at)?.tx, { toast: t('toast.eventAdded') });
    } else if (onceOnly) {
      run((d, at) => updateEvent(d, ev!.id, { start: fromZoned(target.date, s, tz), end: fromZoned(target.date, e, tz) }, 'once', target.date, at), { toast: t('toast.eventSaved') });
    } else {
      // 반복 약속 전체: 첫 회차 날짜에 벽시계 시각을 적용한다. 반복을 끄면 지금 보고 있는 날짜의 약속이 된다.
      const base = recurring && repeat ? toZoned(ev!.start, tz).date : date;
      run((d, at) => updateEvent(d, ev!.id, { title, notes, start: fromZoned(base, s, tz), end: fromZoned(base, e, tz), repeat: rep }, 'all', null, at), {
        toast: t('toast.eventSaved'),
      });
    }
    onClose();
  };

  const extend = (n: number) => {
    if (!ev || !occ) return;
    run((d, at) => extendEvent(d, ev.id, occ, n, at), { toast: t('toast.extended', { time: clock(occ.end + n * 60_000, tz) }) });
    onClose();
  };

  const remove = (which: 'once' | 'all') => {
    if (!ev) return;
    run((d, at) => deleteEvent(d, ev.id, which, target.date, at), { toast: t('toast.eventDeleted') });
    onClose();
  };

  return (
    <form
      className="form"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      {recurring && (
        <fieldset className="segmented" aria-label={t('event.scope')}>
          {(['once', 'all'] as const).map((k) => (
            <label key={k} className={`segmented__opt ${scope === k ? 'is-on' : ''}`}>
              <input type="radio" name="scope" value={k} checked={scope === k} onChange={() => setScope(k)} />
              {t(k === 'once' ? 'event.once' : 'event.all')}
            </label>
          ))}
        </fieldset>
      )}
      {recurring && <p className="form__hint">{t(scope === 'once' ? 'event.onceHint' : 'event.allHint')}</p>}

      <label className="field">
        <span className="field__label">{t('event.title')}</span>
        <input value={title} maxLength={200} required={!onceOnly} disabled={onceOnly} autoFocus={target.mode === 'new'} onChange={(e) => setTitle(e.target.value)} />
      </label>

      <div className="form__row">
        {target.mode === 'new' || (!recurring && scope === 'all') ? (
          <label className="field">
            <span className="field__label">{t('event.date')}</span>
            <input type="date" value={date} required onChange={(e) => e.target.value && setDate(e.target.value)} />
          </label>
        ) : (
          <p className="field">
            <span className="field__label">{t('event.date')}</span>
            <span className="form__static">{fullDate(target.date)}</span>
          </p>
        )}
        <label className="field">
          <span className="field__label">{t('event.start')}</span>
          <input type="time" value={start} step={300} required onChange={(e) => setStart(e.target.value)} />
        </label>
        <label className="field">
          <span className="field__label">{t('event.end')}</span>
          <input type="time" value={end} step={300} required onChange={(e) => setEnd(e.target.value)} />
        </label>
      </div>

      {ev && occ && (
        <div className="form__row form__row--tight">
          <span className="field__label">{t('event.extend')}</span>
          {[15, 30].map((n) => (
            <button key={n} type="button" className="btn btn--small" onClick={() => extend(n)}>
              {t('event.plus', { n })}
            </button>
          ))}
        </div>
      )}

      {!onceOnly && (
        <>
          <label className="check-field">
            <input type="checkbox" checked={repeat} onChange={(e) => setRepeat(e.target.checked)} />
            {t('event.repeat')}
          </label>
          {repeat && (
            <>
              <fieldset className="weekdays" aria-label={t('event.weekdays')}>
                {WEEK.map((d) => (
                  <label key={d} className={`weekdays__day ${days.includes(d) ? 'is-on' : ''}`}>
                    <input
                      type="checkbox"
                      checked={days.includes(d)}
                      onChange={(e) => setDays(e.target.checked ? [...days, d].sort() : days.filter((x) => x !== d))}
                    />
                    {t(`weekday.${d}` as MessageKey)}
                  </label>
                ))}
              </fieldset>
              <label className="field">
                <span className="field__label">{t('event.until')}</span>
                <input type="date" value={until} min={date} onChange={(e) => setUntil(e.target.value)} />
              </label>
            </>
          )}
          <label className="field">
            <span className="field__label">{t('event.notes')}</span>
            <textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </label>
          {ev && <ConflictCopies entity="events" id={ev.id} current={notes} copies={ev.conflicts} onUse={setNotes} />}
        </>
      )}

      {error && (
        <p className="settings-error" role="alert">
          {t(error)}
        </p>
      )}

      <div className="dialog__actions">
        {ev &&
          (recurring ? (
            <>
              <button type="button" className="btn btn--danger btn--small" onClick={() => remove('once')}>
                {t('event.deleteOnce')}
              </button>
              <button type="button" className="btn btn--danger btn--small" onClick={() => remove('all')}>
                {t('event.deleteAll')}
              </button>
            </>
          ) : (
            <button type="button" className="btn btn--danger btn--small" onClick={() => remove('all')}>
              {t('event.delete')}
            </button>
          ))}
        <span className="dialog__spacer" />
        <button type="button" className="btn" onClick={onClose}>
          {t('confirm.cancel')}
        </button>
        <button type="submit" className="btn btn--primary">
          {target.mode === 'new' ? t('event.add') : t('event.save')}
        </button>
      </div>
    </form>
  );
}
