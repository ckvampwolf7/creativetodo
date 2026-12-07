/** 작업 상세의 ‘시간’: 시간 블록 지정·이동·잠금·진행 중 표시 (명세 4장 '날짜와 시간', '진행 중, 이월, 완료') */
import { useState } from 'react';
import { clearBlock, setBlock, setBlockLocked, setInProgress } from '../domain/rules';
import { activeBlock, blockDate, isInProgress } from '../domain/schedule';
import type { Task } from '../domain/types';
import { clock, formatHM, fromZoned, MINUTE, parseHM, toZoned } from '../domain/zoned';
import { t } from '../i18n';
import { useApp } from '../state/AppState';
import { durationText, fullDate } from './format';
import { IconLock } from './icons';

export function TaskTime({ task }: { task: Task }) {
  const { db, run, today } = useApp();
  const tz = db.settings.timeZone;
  const block = activeBlock(db, task, today);
  const stored = db.timeBlocks[task.id];
  const carried = !!stored && !block;
  const done = !!task.completedAt;
  const date = block ? blockDate(db, block) : task.doDate && task.doDate >= today ? task.doDate : today;
  const len = block ? Math.round((block.end - block.start) / MINUTE) : task.durationMin || 60;
  const initial = block ? toZoned(block.start, tz).minutes : parseHM(db.settings.dayStart);
  const [start, setStart] = useState(formatHM(initial));
  const [prevInitial, setPrevInitial] = useState(initial);
  const [bad, setBad] = useState(false);
  if (prevInitial !== initial) {
    // 재배치·다른 탭에서 블록이 바뀌면 입력값도 맞춘다
    setPrevInitial(initial);
    setStart(formatHM(initial));
  }

  if (done) {
    if (!block) return null;
    return (
      <div className="time-box">
        <span className="field__label">{t('time.doneRange')}</span>
        <span className="time-box__range">
          {fullDate(date)} {clock(block.start, tz)}–{clock(block.end, tz)}
        </span>
      </div>
    );
  }

  const save = (minutes: number) => {
    const s = fromZoned(date, minutes, tz);
    const tx = run((d, at) => setBlock(d, task.id, s, s + len * MINUTE, at), { toast: block ? undefined : t('toast.timeSet') });
    setBad(!tx && !(block && block.start === s));
  };

  const shift = (min: number) => {
    if (!block) return;
    const s = block.start + min * MINUTE;
    const tx = run((d, at) => setBlock(d, task.id, s, block.end + min * MINUTE, at));
    setBad(!tx);
  };

  const doing = isInProgress(db, task, today);

  return (
    <div className="time-box">
      <div className="time-box__head">
        <span className="field__label">{t('time.section')}</span>
        <span className="time-box__range">
          {block ? `${fullDate(date)} ${clock(block.start, tz)}–${clock(block.end, tz)} · ${durationText(len)}` : t('time.none')}
        </span>
      </div>
      {carried && <p className="form__hint">{t('time.carriedNote')}</p>}
      <div className="time-box__row">
        <label className="field field--inline">
          <span className="field__label">{block ? t('time.start') : `${fullDate(date)} ${t('time.start')}`}</span>
          <input type="time" step={300} value={start} onChange={(e) => setStart(e.target.value)} />
        </label>
        <button type="button" className="btn btn--small btn--primary" onClick={() => save(parseHM(start))}>
          {block ? t('time.save') : t('time.set')}
        </button>
        {block && (
          <>
            <button type="button" className="btn btn--small" onClick={() => shift(-15)}>
              {t('time.earlier')}
            </button>
            <button type="button" className="btn btn--small" onClick={() => shift(15)}>
              {t('time.later')}
            </button>
          </>
        )}
      </div>
      {bad && (
        <p className="settings-error" role="alert">
          {t('time.badRange')}
        </p>
      )}
      {block && (
        <div className="time-box__row">
          <label className="check-field" title={t('time.lockHint')}>
            <input type="checkbox" checked={block.locked} onChange={(e) => run((d, at) => setBlockLocked(d, task.id, e.target.checked, at))} />
            <IconLock width={16} height={16} /> {t('time.lock')}
            <span className="check-field__hint">{t('time.lockHint')}</span>
          </label>
        </div>
      )}
      {block && (
        <div className="time-box__row">
          <button
            type="button"
            className={`btn btn--small ${doing ? 'is-on' : ''}`}
            aria-pressed={doing}
            onClick={() => run((d, at) => setInProgress(d, task.id, !doing, at, today), { toast: doing ? undefined : t('toast.started') })}
          >
            {doing ? t('time.stop.progress') : t('time.start.progress')}
          </button>
          <button type="button" className="btn btn--small btn--ghost" onClick={() => run((d, at) => clearBlock(d, task.id, at), { toast: t('toast.timeCleared') })}>
            {t('time.clear')}
          </button>
        </div>
      )}
      {block && !doing && <p className="form__hint">{t('time.progressHint')}</p>}
    </div>
  );
}
