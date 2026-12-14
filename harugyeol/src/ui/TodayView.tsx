/** 오늘: 오늘의 플래너 첫 화면 (할 일 · 템플릿 · 집중 타이머 · 이번 주 · 오늘의 진행) */
import { tr } from '../i18n';
import { useMemo, useState } from 'react';
import { addDays, fmtLongDate, fromYMD, startOfWeek, todayYMD, toYMD, wd } from '../dates';
import { dayProgress } from '../stats';
import { addTasks, focusRemaining, pauseFocus, resumeFocus, startFocus, templateToTask, updateSettings, useData } from '../store';
import type { Settings, Task } from '../types';
import { Icon, toast } from './common';
import { useNow } from './hooks';
import { QuickAdd } from './QuickAdd';
import { sortTasks } from './sort';
import { TaskItem } from './TaskItem';

type Filter = 'open' | 'done' | 'all';
const FILTERS: [Filter, string, string][] = [
  ['open', '남은 일', 'To do'],
  ['done', '완료', 'Done'],
  ['all', '전체', 'All'],
];
const mmss = (s: number) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;

export function TodayView({ onOpen, onNav, inputRef }: { onOpen: (id: string) => void; onNav: (v: string) => void; inputRef: React.RefObject<HTMLInputElement | null> }) {
  const data = useData();
  const today = todayYMD();
  const [filter, setFilter] = useState<Filter>('open');
  const mode = data.settings.sortMode;

  // 오늘 날짜의 할 일 + 지난 날짜인데 아직 못 한 일 + 오늘 끝낸 일
  const todays = useMemo(() => {
    const doneToday = (t: Task) => t.done && !!t.doneAt && toYMD(new Date(t.doneAt)) === today;
    return data.tasks.filter((t) => t.date === today || (!t.done && !!t.date && t.date < today) || doneToday(t));
  }, [data.tasks, today]);
  const shown = useMemo(() => {
    const list = todays.filter((t) => (filter === 'open' ? !t.done : filter === 'done' ? t.done : true));
    return filter === 'done' ? list.sort((a, b) => (b.doneAt ?? 0) - (a.doneAt ?? 0)) : sortTasks(list, mode).sort((a, b) => Number(a.done) - Number(b.done));
  }, [todays, filter, mode]);

  const prog = dayProgress(data.tasks, today);
  const remaining = todays.filter((t) => !t.done).length;
  const doneN = todays.filter((t) => t.done).length;
  const d = fromYMD(today);

  return (
    <div className="view today-view wide">
      <section className="hero">
        <div>
          <p className="hero-date">
            <Icon name="sun" size={15} /> {fmtLongDate(d, true)}
          </p>
          <h1>{tr('오늘의 플래너', "Today's planner")}</h1>
          <div className="hero-chips">
            <span>{tr('남은 일', 'To do')} {remaining}</span>
            <span>{tr('완료', 'Done')} {doneN}</span>
          </div>
        </div>
        <HeroArt />
      </section>

      <div className="today-grid">
        <div className="col">
          <section className="card">
            <div className="card-head">
              <h3>
                {tr('오늘 할 일', "Today's tasks")} <small className="count">{todays.length}</small>
              </h3>
            </div>
            <QuickAdd defaultDate={today} inputRef={inputRef} placeholder={tr('예: "금요일 오후 3시 전화하기"', 'e.g. "Call mom Friday 3pm"')} />
            <div className="list-tools">
              <div className="tabs">
                {FILTERS.map(([id, ko, en]) => (
                  <button key={id} className={filter === id ? 'on' : ''} onClick={() => setFilter(id)}>
                    {tr(ko, en)}
                  </button>
                ))}
              </div>
              <SortSelect mode={mode} />
            </div>
            <div className="task-list flat">
              {shown.length === 0 && (
                <div className="empty">
                  <Icon name="list" size={22} />
                  <div>{filter === 'done' ? tr('오늘 끝낸 일이 아직 없어요.', 'Nothing finished yet today.') : todays.length ? tr('오늘 할 일을 모두 끝냈어요! 🎉', 'All done for today! 🎉') : tr('오늘 할 일이 없어요. 위에 한 줄 적어 볼까요?', 'Nothing planned today. Add one above?')}</div>
                </div>
              )}
              {shown.map((t) => (
                <TaskItem key={t.id} task={t} onOpen={onOpen} onFocusNav={() => onNav('focus')} showDate={t.date !== today} />
              ))}
            </div>
          </section>

          <section className="card">
            <div className="card-head">
              <h3>{tr('할 일 템플릿', 'Task templates')}</h3>
              <button className="icon-btn ghost" onClick={() => onNav('settings')} title={tr('템플릿 관리 (설정)', 'Manage templates (Settings)')} aria-label={tr('템플릿 관리', 'Manage templates')}>
                <Icon name="widget" size={16} />
              </button>
            </div>
            {data.templates.length === 0 ? (
              <p className="muted small">{tr('템플릿이 없어요. 할 일을 열고 ‘템플릿으로 저장’을 누르면 여기에 생겨요.', 'No templates yet. Open a task and choose “Save as template”.')}</p>
            ) : (
              <div className="tpl-grid">
                {data.templates.slice(0, 6).map((tp, i) => {
                  const color = data.categories.find((c) => c.id === tp.categoryId)?.color ?? ['#e0b040', '#6b6fbf', '#d9667a'][i % 3];
                  return (
                    <button
                      key={tp.id}
                      className="tpl-tile"
                      style={{ '--c': color } as React.CSSProperties}
                      onClick={() => {
                        addTasks([templateToTask(tp, today)]);
                        toast(tr(`‘${tp.name}’을 오늘 할 일에 넣었어요`, `Added “${tp.name}” to today`), { kind: 'ok' });
                      }}
                      title={tr('눌러서 오늘 할 일에 넣기', 'Click to add to today')}
                    >
                      <span className="tpl-ico">{tp.symbol || '📋'}</span>
                      <b>{tp.name}</b>
                      <small>{tr(`하위 할 일 ${tp.subtasks.length}개`, `${tp.subtasks.length} subtasks`)}</small>
                    </button>
                  );
                })}
              </div>
            )}
          </section>
        </div>

        <div className="col side">
          <FocusCard onNav={onNav} />
          <WeekCard onNav={onNav} />
          <section className="card">
            <div className="card-head">
              <h3>{tr('오늘의 진행', "Today's progress")}</h3>
              <button className="icon-btn ghost" onClick={() => onNav('insights')} aria-label={tr('진행 상황 보기', 'View progress')}>
                <Icon name="chart" size={16} />
              </button>
            </div>
            <div className="big-pct">
              {prog.total ? Math.round((prog.done / prog.total) * 100) : 0}
              <small>%</small>
            </div>
            <div className="w-bar">
              <i style={{ width: `${prog.total ? (prog.done / prog.total) * 100 : 0}%` }} />
            </div>
            <p className="muted small">
              {tr(`${prog.total}개 중 ${prog.done}개 완료`, `${prog.done} of ${prog.total} done`)}
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}

export function SortSelect({ mode }: { mode: Settings['sortMode'] }) {
  return (
    <label className="sort-sel">
      <Icon name="list" size={14} />
      <select value={mode} onChange={(e) => updateSettings({ sortMode: e.target.value as Settings['sortMode'] })} aria-label={tr('정렬', 'Sort')}>
        <option value="manual">{tr('직접 정렬', 'Manual')}</option>
        <option value="time">{tr('날짜·시간순', 'By date & time')}</option>
        <option value="flag">{tr('중요 먼저', 'Important first')}</option>
        <option value="created">{tr('최근 추가순', 'Recently added')}</option>
      </select>
    </label>
  );
}

function FocusCard({ onNav }: { onNav: (v: string) => void }) {
  const data = useData();
  const f = data.focus;
  const now = useNow(500);
  const rem = f ? focusRemaining(f, now) : data.settings.focusMinutes * 60;
  const total = f ? f.plannedSec : data.settings.focusMinutes * 60;
  const p = f ? 1 - rem / total : 0;
  const R = 52;
  const C = 2 * Math.PI * R;
  return (
    <section className="card focus-card">
      <div className="card-head">
        <h3>
          <Icon name="timer" size={16} /> {tr('집중 타이머', 'Focus timer')}
        </h3>
        <button className="icon-btn ghost" onClick={() => onNav('focus')} aria-label={tr('집중 타이머 설정', 'Focus timer settings')}>
          <Icon name="gear" size={16} />
        </button>
      </div>
      <div className="fc-ring">
        <svg viewBox="0 0 120 120">
          <circle cx="60" cy="60" r={R} className="fc-ticks" />
          <circle cx="60" cy="60" r={R} className="fc-bg" />
          <circle cx="60" cy="60" r={R} className="fc-fg" strokeDasharray={C} strokeDashoffset={C * (1 - p)} />
        </svg>
        <div className="fc-center">
          <b>{mmss(rem)}</b>
          <small>{f ? (f.endAt ? f.title : tr('잠시 멈춤', 'Paused')) : tr('집중 시간', 'Focus time')}</small>
        </div>
      </div>
      {!f ? (
        <button className="btn fc-btn" onClick={() => startFocus(data.settings.focusMinutes)}>
          <Icon name="play" size={14} /> {tr('집중 시작', 'Start focus')}
        </button>
      ) : f.endAt ? (
        <button className="btn fc-btn" onClick={pauseFocus}>
          <Icon name="pause" size={14} /> {tr('멈춤', 'Pause')}
        </button>
      ) : (
        <button className="btn fc-btn" onClick={resumeFocus}>
          <Icon name="play" size={14} /> {tr('이어서 하기', 'Resume')}
        </button>
      )}
    </section>
  );
}

function WeekCard({ onNav }: { onNav: (v: string) => void }) {
  const data = useData();
  const today = todayYMD();
  const start = startOfWeek(today, data.settings.weekStart);
  const days = Array.from({ length: 7 }, (_, i) => addDays(start, i));
  return (
    <section className="card">
      <div className="card-head">
        <h3>{tr('이번 주', 'This week')}</h3>
        <button className="icon-btn ghost" onClick={() => onNav('calendar')} aria-label={tr('캘린더 열기', 'Open calendar')}>
          <Icon name="cal" size={16} />
        </button>
      </div>
      <div className="week-strip">
        {days.map((d) => {
          const has = data.tasks.some((t) => t.date === d && !t.done);
          return (
            <button key={d} className={'wk-day' + (d === today ? ' on' : '')} onClick={() => onNav('calendar')} title={d}>
              <small>{wd(fromYMD(d).getDay())}</small>
              <b>{fromYMD(d).getDate()}</b>
              <i className={has ? 'dot' : ''} />
            </button>
          );
        })}
      </div>
    </section>
  );
}

/** 체크리스트 메모장 그림 */
function HeroArt() {
  return (
    <svg className="hero-art" viewBox="0 0 160 110" aria-hidden>
      <g transform="rotate(-8 90 55)">
        <rect x="58" y="8" width="78" height="92" rx="8" fill="#fff" stroke="var(--deep)" strokeWidth="2.5" />
        {[0, 1, 2, 3, 4].map((i) => (
          <circle key={i} cx={70 + i * 14} cy="8" r="4" fill="none" stroke="var(--deep)" strokeWidth="2.5" />
        ))}
        {[0, 1, 2].map((i) => (
          <g key={i}>
            <rect x="70" y={28 + i * 20} width="10" height="10" rx="2" fill="none" stroke="var(--deep)" strokeWidth="2" />
            <path d={`M72 ${33 + i * 20}l3 3 5-6`} fill="none" stroke="var(--accent)" strokeWidth="2.4" strokeLinecap="round" />
            <path d={`M86 ${33 + i * 20}h36`} stroke="var(--deep)" strokeWidth="2" strokeLinecap="round" opacity="0.5" />
          </g>
        ))}
        <rect x="112" y="4" width="14" height="22" rx="2" fill="#f2c94c" stroke="var(--deep)" strokeWidth="2" />
      </g>
      <rect x="18" y="62" width="48" height="36" rx="5" fill="#fff6d8" stroke="var(--deep)" strokeWidth="2.5" transform="rotate(-6 42 80)" />
      <path d="M32 80l7 7 13-15" fill="none" stroke="var(--deep)" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M128 98l20-48" stroke="var(--deep)" strokeWidth="5" strokeLinecap="round" />
      <path d="M128 98l20-48" stroke="var(--accent-2)" strokeWidth="2.5" strokeLinecap="round" />
    </svg>
  );
}
