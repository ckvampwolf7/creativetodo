import { locale, tr } from '../i18n';
import { useMemo, useState } from 'react';
import { addDays, fmtDuration, todayYMD, toYMD, fromYMD, wd } from '../dates';
import { endFocus, extendFocus, focusRemaining, pauseFocus, resumeFocus, startFocus, updateSettings, updateTask, useData } from '../store';
import { completeTask } from './actions';
import { Icon } from './common';
import { useNow } from './hooks';

const PRESETS = [5, 15, 25, 45, 60, 90];
const mmss = (s: number) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;

export function FocusView() {
  const data = useData();
  const f = data.focus;
  const now = useNow(250);
  const today = todayYMD();
  const [taskId, setTaskId] = useState<string>('');
  const [mins, setMins] = useState(data.settings.focusMinutes);
  const candidates = useMemo(
    () => data.tasks.filter((t) => !t.done).sort((a, b) => Number(b.date === today) - Number(a.date === today) || (a.date ?? '9').localeCompare(b.date ?? '9')).slice(0, 60),
    [data.tasks, today],
  );
  const task = f?.taskId ? data.tasks.find((t) => t.id === f.taskId) : null;

  const week = Array.from({ length: 7 }, (_, i) => {
    const d = addDays(today, i - 6);
    const sec = data.sessions.filter((s) => toYMD(new Date(s.startedAt)) === d).reduce((a, s) => a + s.actualSec, 0);
    return { d, sec };
  });
  const maxSec = Math.max(1500, ...week.map((w) => w.sec));
  const todaySec = week[6].sec;
  const totalSec = data.sessions.reduce((a, s) => a + s.actualSec, 0);

  return (
    <div className="view focus-view">
      <header className="view-head">
        <div>
          <h1>{tr('집중 타이머', 'Focus timer')}</h1>
          <p className="sub">{tr('할 일 하나만 골라서, 그것만 해요.', 'Pick one task and do just that.')}</p>
        </div>
      </header>

      {f ? (
        <div className="focus-active">
          {(() => {
            const rem = focusRemaining(f, now);
            const p = 1 - rem / f.plannedSec;
            const R = 120;
            const C = 2 * Math.PI * R;
            return (
              <div className={'ring-wrap' + (f.endAt ? ' running' : ' paused')}>
                <svg viewBox="0 0 280 280" className="ring">
                  <circle cx="140" cy="140" r={R} className="ring-bg" />
                  <circle cx="140" cy="140" r={R} className="ring-fg" strokeDasharray={C} strokeDashoffset={C * (1 - p)} />
                </svg>
                <div className="ring-center">
                  <div className="ring-time">{mmss(rem)}</div>
                  <div className="ring-task">{task?.symbol} {f.title}</div>
                  <div className="ring-state">{f.endAt ? tr(`${new Date(f.endAt).toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit' })}에 끝나요`, `Ends at ${new Date(f.endAt).toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit' })}`) : tr('잠시 멈춤', 'Paused')}</div>
                </div>
              </div>
            );
          })()}
          <div className="focus-controls">
            {f.endAt ? (
              <button className="btn big" onClick={pauseFocus}><Icon name="pause" /> {tr('멈춤', 'Pause')}</button>
            ) : (
              <button className="btn big primary" onClick={resumeFocus}><Icon name="play" /> {tr('다시 시작', 'Resume')}</button>
            )}
            <button className="btn big" onClick={() => extendFocus(5)}>{tr('+5분', '+5 min')}</button>
            <button className="btn big" onClick={() => endFocus(true)}><Icon name="check" /> {tr('지금 끝내기', 'Finish now')}</button>
            <button className="btn big ghost" onClick={() => endFocus(false)}><Icon name="stop" /> {tr('그만두기', 'Give up')}</button>
          </div>
          {task && (
            <div className="focus-task card">
              <div className="row between">
                <b>{task.symbol} {task.title}</b>
                {!task.done && <button className="btn sm primary" onClick={(e) => completeTask(task.id, e.currentTarget)}>{tr('할 일 완료', 'Complete task')}</button>}
              </div>
              {task.subtasks.length > 0 && (
                <ul className="focus-subs">
                  {task.subtasks.map((s) => (
                    <li key={s.id} className={s.done ? 'done' : ''}>
                      <button className={'check sm' + (s.done ? ' done' : '')} onClick={() => updateTask(task.id, { subtasks: task.subtasks.map((x) => (x.id === s.id ? { ...x, done: !x.done } : x)) })} aria-label={tr('하위 완료', 'Subtask done')}>
                        <Icon name="check" size={11} />
                      </button>
                      {s.title}
                    </li>
                  ))}
                </ul>
              )}
              {task.notes && <p className="muted pre">{task.notes}</p>}
            </div>
          )}
        </div>
      ) : (
        <div className="focus-setup card">
          <label className="field">
            <span>{tr('무엇에 집중할까요?', 'What will you focus on?')}</span>
            <select value={taskId} onChange={(e) => setTaskId(e.target.value)}>
              <option value="">{tr('(할 일 없이 집중만)', '(Just focus, no task)')}</option>
              {candidates.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.symbol ? t.symbol + ' ' : ''}{t.title}{t.date === today ? tr(' · 오늘', ' · today') : ''}
                </option>
              ))}
            </select>
          </label>
          <div className="field">
            <span>{tr('얼마나?', 'How long?')}</span>
            <div className="presets">
              {PRESETS.map((p) => (
                <button key={p} className={'preset' + (mins === p ? ' on' : '')} onClick={() => setMins(p)}>{tr(`${p}분`, `${p} min`)}</button>
              ))}
              <label className="every">
                <input type="number" min={1} max={480} value={mins} onChange={(e) => setMins(Math.max(1, Math.min(480, Number(e.target.value) || 1)))} aria-label={tr('집중 시간(분)', 'Focus minutes')} />
                <span>{tr('분', 'min')}</span>
              </label>
            </div>
          </div>
          <button
            className="btn big primary"
            onClick={() => {
              updateSettings({ focusMinutes: mins });
              startFocus(mins, data.tasks.find((t) => t.id === taskId) ?? null);
            }}
          >
            <Icon name="play" /> {tr(`${mins}분 집중 시작`, `Start ${mins}-min focus`)}
          </button>
        </div>
      )}

      <div className="focus-stats">
        <div className="card stat"><small>{tr('오늘', 'Today')}</small><b>{fmtDuration(todaySec)}</b></div>
        <div className="card stat"><small>{tr('지난 7일', 'Last 7 days')}</small><b>{fmtDuration(week.reduce((a, w) => a + w.sec, 0))}</b></div>
        <div className="card stat"><small>{tr('전체', 'All time')}</small><b>{fmtDuration(totalSec)}</b></div>
      </div>
      <div className="card">
        <h3>{tr('최근 7일 집중', 'Focus, last 7 days')}</h3>
        <div className="bars">
          {week.map((w) => (
            <div key={w.d} className="bar-col" title={fmtDuration(w.sec)}>
              <div className="bar" style={{ height: `${(w.sec / maxSec) * 100}%` }} />
              <small>{wd(fromYMD(w.d).getDay())}</small>
            </div>
          ))}
        </div>
      </div>
      <div className="card">
        <h3>{tr('집중 기록', 'Focus history')}</h3>
        {data.sessions.length === 0 && <p className="muted">{tr('아직 기록이 없어요. 첫 집중을 시작해 볼까요?', 'No sessions yet. Start your first focus?')}</p>}
        <ul className="history">
          {data.sessions.slice(0, 30).map((s) => (
            <li key={s.id}>
              <span>{s.completed ? '✅' : '⏹️'}</span>
              <span className="grow">{s.title}</span>
              <span className="muted">{fmtDuration(s.actualSec)}</span>
              <span className="muted small">{new Date(s.startedAt).toLocaleString(locale(), { month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
