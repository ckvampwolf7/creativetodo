/** 재배치 미리보기·적용 (명세 5장). 취소는 원본을 유지하고, 적용은 한 트랜잭션으로 저장하며 실행 취소할 수 있다. */
import { useState } from 'react';
import { addDays } from '../domain/dates';
import { applyPlan, isPlanStale, planReschedule, summarize, type Interval, type OtherDayChoice, type Plan } from '../domain/reschedule';
import type { Db, ISODate, Millis } from '../domain/types';
import { untimedEntries, effectiveDeadline } from '../domain/views';
import { clock, formatHM, fromZoned, parseHM, toZoned } from '../domain/zoned';
import { t, type MessageKey } from '../i18n';
import { useApp } from '../state/AppState';
import { Dialog } from './Dialog';
import { fullDate, monthDay, relDate } from './format';

export function ReschedulePreview({ date, onClose }: { date: ISODate | null; onClose: () => void }) {
  return (
    <Dialog open={!!date} onClose={onClose} title={date ? t('rs.title', { date: fullDate(date) }) : ''} className="dialog--wide">
      {date && <Preview key={date} date={date} onClose={onClose} />}
    </Dialog>
  );
}

interface Options {
  extra: Record<string, number>;
  /** ‘HH:MM’ */
  inProgressEnd: string | null;
}

function compute(db: Db, date: ISODate, opts: Options, now: Millis): Plan {
  const tz = db.settings.timeZone;
  return planReschedule(db, {
    date,
    now,
    extra: Object.entries(opts.extra).map(([taskId, durationMin]) => ({ taskId, durationMin })),
    inProgressEnd: opts.inProgressEnd ? fromZoned(toZoned(now, tz).date, parseHM(opts.inProgressEnd), tz) : null,
  });
}

type PickState = { date: ISODate; start: string };

function Preview({ date, onClose }: { date: ISODate; onClose: () => void }) {
  const { db, run, today } = useApp();
  const tz = db.settings.timeZone;
  const [opts, setOpts] = useState<Options>({ extra: {}, inProgressEnd: null });
  const [plan, setPlan] = useState<Plan>(() => compute(db, date, opts, Date.now()));
  const [choices, setChoices] = useState<Record<string, 'move' | 'unschedule' | 'pick'>>({});
  const [picks, setPicks] = useState<Record<string, PickState>>({});
  const [stale, setStale] = useState(false);
  const [showSame, setShowSame] = useState(false);
  const [pickError, setPickError] = useState<string | null>(null);
  const [extraMin, setExtraMin] = useState<Record<string, number>>({});

  const recompute = (next: Options) => {
    setOpts(next);
    setPlan(compute(db, date, next, Date.now()));
  };

  const hm = (ms: Millis) => clock(ms, tz);
  const range = (iv: Interval) => `${hm(iv.start)}–${hm(iv.end)}`;
  const title = (id: string) => db.tasks[id]?.title || t('task.untitled');
  const deadline = (id: string) => {
    const task = db.tasks[id];
    return task ? effectiveDeadline(db, task) : null;
  };
  const deadlineTag = (id: string) => {
    const dl = deadline(id);
    return dl ? <span className={`tag ${dl <= date ? 'tag--due' : ''}`}>{t('rs.deadline', { date: relDate(dl, today) })}</span> : null;
  };

  if (plan.error === 'pastDate') {
    return (
      <>
        <p className="dialog__msg">{t('rs.pastDate')}</p>
        <div className="dialog__actions">
          <span className="dialog__spacer" />
          <button type="button" className="btn" onClick={onClose}>
            {t('detail.close')}
          </button>
        </div>
      </>
    );
  }

  const sum = summarize(plan);
  const moved = plan.placed.filter((p) => p.changed);
  const same = plan.placed.filter((p) => !p.changed);
  const summaryParts = [
    sum.moved > 0 && t('rs.moved', { n: sum.moved }),
    ...sum.toDays.map((d) => t('rs.toDay', { n: d.count, date: relDate(d.date, today) })),
    sum.unplaced > 0 && t('rs.unplacedN', { n: sum.unplaced }),
  ].filter(Boolean) as string[];
  const nothing = summaryParts.length === 0 && !plan.inProgressOverdue;

  // 시간 미정 작업 중 고를 수 있는 것 (이미 블록이 있는 작업은 위에서 처리한다)
  const untimed = untimedEntries(db, date, today).filter((e) => !e.task.completedAt);

  const choiceOf = (id: string): OtherDayChoice | null => {
    const c = choices[id] ?? 'move';
    if (c === 'move') return { kind: 'move' };
    if (c === 'unschedule') return { kind: 'unschedule' };
    const p = picks[id];
    const len = plan.otherDay.find((o) => o.taskId === id)?.to ?? plan.unplaced.find((u) => u.taskId === id)?.from;
    if (!p || !len) return null;
    const start = fromZoned(p.date, parseHM(p.start), tz);
    return { kind: 'pick', start, end: start + (len.end - len.start) };
  };

  const apply = () => {
    const now = Date.now();
    // 미리보기 중 다른 곳에서 일정이 바뀌었거나 제안한 시각이 지났으면 적용하지 않고 다시 계산한다 (R7)
    if (isPlanStale(db, plan, now)) {
      setPlan(compute(db, date, opts, now));
      setStale(true);
      return;
    }
    const final: Record<string, OtherDayChoice> = {};
    for (const id of [...plan.otherDay.map((o) => o.taskId), ...plan.unplaced.map((u) => u.taskId)]) {
      const c = choices[id];
      if (!c) continue;
      const v = choiceOf(id);
      if (!v) {
        setPickError(id);
        return;
      }
      if (v.kind === 'pick' && toZoned(v.end - 1, tz).date !== toZoned(v.start, tz).date) {
        setPickError(id);
        return;
      }
      final[id] = v;
    }
    run((d, at) => applyPlan(d, plan, final, at), { toast: t('toast.rescheduled') });
    onClose();
  };

  const pickFields = (id: string, fallbackDate: ISODate, iv: Interval | null) => {
    const p = picks[id] ?? { date: fallbackDate, start: iv ? formatHM(toZoned(iv.start, tz).minutes) : db.settings.dayStart };
    const dl = deadline(id);
    return (
      <span className="rs-pick">
        <input
          type="date"
          aria-label={t('event.date')}
          min={today}
          value={p.date}
          onChange={(e) => e.target.value && setPicks({ ...picks, [id]: { ...p, date: e.target.value } })}
        />
        <input type="time" aria-label={t('event.start')} step={300} value={p.start} onChange={(e) => setPicks({ ...picks, [id]: { ...p, start: e.target.value } })} />
        {dl && p.date > dl && <span className="rs-warn">{t('rs.pickAfterDeadline', { date: monthDay(dl) })}</span>}
        {pickError === id && <span className="rs-warn">{t('rs.pickBad')}</span>}
      </span>
    );
  };

  const choiceRow = (id: string, allowMove: boolean, fallbackDate: ISODate, iv: Interval | null) => {
    const cur = choices[id] ?? (allowMove ? 'move' : 'unschedule');
    const opts: ('move' | 'unschedule' | 'pick')[] = allowMove ? ['move', 'unschedule', 'pick'] : ['unschedule', 'pick'];
    return (
      <>
        <fieldset className="segmented segmented--small" aria-label={title(id)}>
          {opts.map((k) => (
            <label key={k} className={`segmented__opt ${cur === k ? 'is-on' : ''}`}>
              <input
                type="radio"
                name={`c-${id}`}
                checked={cur === k}
                onChange={() => {
                  setChoices({ ...choices, [id]: k });
                  if (k === 'pick' && !picks[id]) setPicks({ ...picks, [id]: { date: fallbackDate, start: iv ? formatHM(toZoned(iv.start, tz).minutes) : db.settings.dayStart } });
                }}
              />
              {t(`rs.choice.${k}` as MessageKey)}
            </label>
          ))}
        </fieldset>
        {cur === 'pick' && pickFields(id, fallbackDate, iv)}
        {cur === 'unschedule' && <span className="form__hint">{t('rs.unplacedNote')}</span>}
      </>
    );
  };

  return (
    <div className="rs">
      {stale && (
        <p className="rs-stale" role="alert">
          {t('rs.stale')}
        </p>
      )}

      <p className="rs-summary" aria-live="polite">
        {nothing ? t('rs.nothing') : summaryParts.join(' · ')}
      </p>
      {sum.dueUnplaced.length > 0 && (
        <p className="rs-due" role="alert">
          {t('rs.dueWarn', { titles: sum.dueUnplaced.map(title).join(', ') })}
        </p>
      )}
      <p className="form__hint">{t('rs.base', { time: hm(plan.base), window: range(plan.window) })}</p>

      {plan.inProgressOverdue && (
        <label className="field field--inline rs-inprogress">
          <span className="field__label">{t('rs.inProgressEnd', { title: title(plan.inProgressOverdue.taskId) })}</span>
          <input
            type="time"
            step={300}
            value={opts.inProgressEnd ?? formatHM(toZoned(plan.inProgressOverdue.assumedEnd, tz).minutes)}
            onChange={(e) => e.target.value && recompute({ ...opts, inProgressEnd: e.target.value })}
          />
        </label>
      )}

      {moved.length > 0 && (
        <section className="rs-group">
          <h3 className="rs-group__title">{t('rs.sectionMoved')}</h3>
          <ul className="rs-list">
            {moved.map((p) => (
              <li key={p.taskId} className="rs-item">
                <span className="rs-item__title">{title(p.taskId)}</span>
                <span className="rs-item__times">
                  {p.from ? <s>{range(p.from)}</s> : <span className="tag">{t('time.none')}</span>} → <strong>{range(p.to)}</strong>
                </span>
                {deadlineTag(p.taskId)}
              </li>
            ))}
          </ul>
        </section>
      )}

      {plan.otherDay.length > 0 && (
        <section className="rs-group">
          <h3 className="rs-group__title">{t('rs.sectionOther')}</h3>
          <ul className="rs-list">
            {plan.otherDay.map((o) => (
              <li key={o.taskId} className="rs-item rs-item--choice">
                <span className="rs-item__title">{title(o.taskId)}</span>
                <span className="rs-item__times">
                  {o.from ? <s>{range(o.from)}</s> : <span className="tag">{t('time.none')}</span>} →{' '}
                  <strong>
                    {relDate(o.date, today)} {range(o.to)}
                  </strong>
                </span>
                {deadlineTag(o.taskId)}
                <div className="rs-item__choice">{choiceRow(o.taskId, true, o.date, o.to)}</div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {plan.unplaced.length > 0 && (
        <section className="rs-group">
          <h3 className="rs-group__title">{t('rs.sectionUnplaced')}</h3>
          <ul className="rs-list">
            {plan.unplaced.map((u) => {
              const dl = deadline(u.taskId);
              const limit = dl && dl < addDays(date, 14) ? dl : addDays(date, 14);
              return (
                <li key={u.taskId} className="rs-item rs-item--choice">
                  <span className="rs-item__title">{title(u.taskId)}</span>
                  <span className="rs-item__times">{u.from ? <s>{range(u.from)}</s> : t('time.none')}</span>
                  {deadlineTag(u.taskId)}
                  <span className="rs-item__reason">{u.reason === 'noRoom' ? t('rs.reason.noRoom', { limit: relDate(limit, today) }) : t('rs.reason.deadlineReached')}</span>
                  <div className="rs-item__choice">{choiceRow(u.taskId, false, date, u.from)}</div>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {same.length > 0 && (
        <section className="rs-group">
          <button type="button" className="btn btn--ghost btn--small" aria-expanded={showSame} onClick={() => setShowSame(!showSame)}>
            {t('rs.sectionSame', { n: same.length })}
          </button>
          {showSame && (
            <ul className="rs-list rs-list--quiet">
              {same.map((p) => (
                <li key={p.taskId} className="rs-item">
                  <span className="rs-item__title">{title(p.taskId)}</span>
                  <span className="rs-item__times">{range(p.to)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {plan.fixed.length > 0 && (
        <section className="rs-group">
          <h3 className="rs-group__title">{t('rs.sectionFixed')}</h3>
          {plan.fixedConflicts.length > 0 && <p className="rs-warn">{t('rs.fixedConflict')}</p>}
          <ul className="rs-list rs-list--quiet">
            {plan.fixed.map((f) => (
              <li key={`${f.kind}-${f.id}-${f.start}`} className="rs-item">
                <span className="rs-item__title">{f.kind === 'event' ? db.events[f.id]?.title : title(f.id)}</span>
                <span className="rs-item__times">{range(f)}</span>
                <span className="tag">{t(`rs.kind.${f.kind}` as MessageKey)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {untimed.length > 0 && (
        <section className="rs-group">
          <h3 className="rs-group__title">{t('rs.sectionExtra')}</h3>
          <p className="form__hint">{t('rs.extraHint')}</p>
          <ul className="rs-list">
            {untimed.map((e) => {
              const on = e.task.id in opts.extra;
              const min = extraMin[e.task.id] ?? e.task.durationMin ?? 30;
              return (
                <li key={e.task.id} className="rs-item rs-extra">
                  <label className="check-field">
                    <input
                      type="checkbox"
                      checked={on}
                      onChange={(ev) => {
                        const extra = { ...opts.extra };
                        if (ev.target.checked) extra[e.task.id] = min;
                        else delete extra[e.task.id];
                        recompute({ ...opts, extra });
                      }}
                    />
                    {e.task.title || t('task.untitled')}
                    {e.carriedDays > 0 && <span className="tag tag--warn">{t('task.carried', { n: e.carriedDays })}</span>}
                  </label>
                  <label className="rs-extra__min">
                    <input
                      type="number"
                      inputMode="numeric"
                      min={5}
                      max={600}
                      step={5}
                      value={min}
                      aria-label={`${e.task.title} ${t('rs.minutes')}`}
                      onChange={(ev) => {
                        const v = Math.max(5, Math.min(600, Number(ev.target.value) || 0));
                        setExtraMin({ ...extraMin, [e.task.id]: v });
                        if (on) recompute({ ...opts, extra: { ...opts.extra, [e.task.id]: v } });
                      }}
                    />
                    {t('rs.minutes')}
                  </label>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <div className="dialog__actions">
        <span className="dialog__spacer" />
        <button type="button" className="btn" onClick={onClose}>
          {t('rs.cancel')}
        </button>
        <button type="button" className="btn btn--primary" disabled={nothing} onClick={apply}>
          {t('rs.apply')}
        </button>
      </div>
    </div>
  );
}
