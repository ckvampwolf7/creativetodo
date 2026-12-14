import { tr } from '../i18n';
import { useMemo, useState } from 'react';
import { addDays, fmtDate, fmtLongDate, todayYMD, fromYMD } from '../dates';
import { completionsByDay, dayProgress, streaks } from '../stats';
import { reorder, updateSettings, useData } from '../store';
import type { Settings, Task } from '../types';
import { Icon } from './common';
import { QuickAdd } from './QuickAdd';
import { sortTasks } from './sort';
import { TaskItem } from './TaskItem';

interface Section { id: string; title: string; tasks: Task[]; tone?: 'warn' | 'muted' }

export function ListView({ onOpen, onNav, inputRef, category }: { onOpen: (id: string) => void; onNav: (v: string) => void; inputRef: React.RefObject<HTMLInputElement | null>; category?: string | null }) {
  const data = useData();
  // 카테고리 고르기는 주소(#list/카테고리id)로 한다: 옆 막대와 같은 상태를 쓴다
  const cat = category && data.categories.some((c) => c.id === category) ? category : null;
  const setCat = (id: string | null) => onNav(id ? 'list/' + encodeURIComponent(id) : 'list');
  const [q, setQ] = useState('');
  const [closed, setClosed] = useState<Record<string, boolean>>({ done: true });
  const [dragId, setDragId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);
  const today = todayYMD();
  const mode = data.settings.sortMode;

  const sections = useMemo<Section[]>(() => {
    const ql = q.trim().toLowerCase();
    const match = (t: Task) => (!cat || t.categoryId === cat) && (!ql || t.title.toLowerCase().includes(ql) || t.notes.toLowerCase().includes(ql) || t.subtasks.some((s) => s.title.toLowerCase().includes(ql)));
    const open = data.tasks.filter((t) => !t.done && match(t));
    const s = (f: (t: Task) => boolean) => sortTasks(open.filter((t) => !t.pinned && f(t)), mode);
    const tom = addDays(today, 1);
    const week = addDays(today, 7);
    const done = data.tasks.filter((t) => t.done && match(t)).sort((a, b) => (b.doneAt ?? 0) - (a.doneAt ?? 0)).slice(0, 50);
    return [
      { id: 'pinned', title: tr('📌 고정됨', '📌 Pinned'), tasks: sortTasks(open.filter((t) => t.pinned), mode) },
      { id: 'overdue', title: tr('지난 할 일', 'Overdue'), tasks: s((t) => !!t.date && t.date < today), tone: 'warn' as const },
      { id: 'today', title: `${tr('오늘', 'Today')} · ${fmtLongDate(fromYMD(today))}`, tasks: s((t) => t.date === today) },
      { id: 'tomorrow', title: tr('내일', 'Tomorrow'), tasks: s((t) => t.date === tom) },
      { id: 'week', title: tr('다음 7일', 'Next 7 days'), tasks: s((t) => !!t.date && t.date > tom && t.date <= week) },
      { id: 'later', title: tr('나중에', 'Later'), tasks: s((t) => !!t.date && t.date > week) },
      { id: 'nodate', title: tr('날짜 없음', 'No date'), tasks: s((t) => !t.date) },
      { id: 'done', title: tr('완료', 'Done'), tasks: done, tone: 'muted' as const },
    ].filter((x) => x.tasks.length > 0 || x.id === 'today');
  }, [data.tasks, cat, q, mode, today]);

  const prog = dayProgress(data.tasks, today);
  const streak = streaks(completionsByDay(data.tasks), today).current;
  const pct = prog.total ? Math.round((prog.done / prog.total) * 100) : 0;

  const dropOn = (sec: Section, targetId: string) => {
    if (!dragId || dragId === targetId) return;
    const ids = sec.tasks.map((t) => t.id);
    if (!ids.includes(dragId)) return;
    const without = ids.filter((i) => i !== dragId);
    without.splice(without.indexOf(targetId), 0, dragId);
    reorder(without);
  };

  return (
    <div className="view list-view">
      <header className="view-head">
        <div>
          <h1>{cat ? data.categories.find((c) => c.id === cat)?.name : tr('전체 할 일', 'All tasks')}</h1>
          <p className="sub">
            {tr('오늘', 'Today')} {prog.done}/{prog.total} {tr('완료', 'done')} {streak > 0 && <span className="streak">🔥 {tr(`${streak}일 연속`, `${streak}-day streak`)}</span>}
          </p>
        </div>
        <div className="progress-ring" style={{ '--p': pct } as React.CSSProperties} title={tr(`오늘 진행률 ${pct}%`, `Today ${pct}% done`)}>
          <span>{pct}%</span>
        </div>
      </header>

      <QuickAdd defaultCategoryId={cat} inputRef={inputRef} />

      <div className="filters">
        <div className="chips-row" role="tablist" aria-label={tr('카테고리', 'Categories')}>
          <button className={'cat-filter' + (!cat ? ' on' : '')} onClick={() => setCat(null)} role="tab" aria-selected={!cat}>
            {tr('전체', 'All')}
          </button>
          {data.categories.map((c) => {
            const n = data.tasks.filter((t) => !t.done && t.categoryId === c.id).length;
            return (
              <button key={c.id} className={'cat-filter' + (cat === c.id ? ' on' : '')} style={{ '--c': c.color } as React.CSSProperties} onClick={() => setCat(cat === c.id ? null : c.id)} role="tab" aria-selected={cat === c.id}>
                {c.emoji} {c.name} {n > 0 && <small>{n}</small>}
              </button>
            );
          })}
          <button className="cat-filter add" onClick={() => onNav('settings')} title={tr('카테고리 관리', 'Manage categories')}>
            <Icon name="plus" size={14} />
          </button>
        </div>
        <div className="tools">
          <label className="search">
            <Icon name="search" size={15} />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={tr('검색', 'Search')} aria-label={tr('할 일 검색', 'Search tasks')} />
          </label>
          <select value={mode} onChange={(e) => updateSettings({ sortMode: e.target.value as Settings['sortMode'] })} aria-label={tr('정렬', 'Sort')}>
            <option value="manual">{tr('직접 정렬', 'Manual')}</option>
            <option value="time">{tr('시간순', 'By time')}</option>
            <option value="flag">{tr('깃발 먼저', 'Flagged first')}</option>
            <option value="created">{tr('최근 추가순', 'Recently added')}</option>
          </select>
        </div>
      </div>

      {sections.map((sec) => (
        <section key={sec.id} className={'section ' + (sec.tone ?? '')}>
          <button className="section-head" onClick={() => setClosed({ ...closed, [sec.id]: !closed[sec.id] })} aria-expanded={!closed[sec.id]}>
            <Icon name="chevD" size={14} className={closed[sec.id] ? 'rot' : ''} />
            <span>{sec.title}</span>
            <small>{sec.tasks.length}</small>
          </button>
          {!closed[sec.id] && (
            <div className="task-list">
              {sec.tasks.length === 0 && sec.id === 'today' && <div className="empty">{tr('오늘 할 일이 없어요. 위에 한 줄 적어 볼까요? ☕', 'Nothing for today. Add one above? ☕')}</div>}
              {sec.tasks.map((t) => (
                <TaskItem
                  key={t.id}
                  task={t}
                  onOpen={onOpen}
                  onFocusNav={() => onNav('focus')}
                  showDate={!['today', 'tomorrow'].includes(sec.id)}
                  drag={
                    sec.id === 'done'
                      ? undefined
                      : {
                          onDragStart: () => setDragId(t.id),
                          onDragOver: (e) => {
                            e.preventDefault();
                            setOverId(t.id);
                          },
                          onDrop: () => {
                            dropOn(sec, t.id);
                            setDragId(null);
                            setOverId(null);
                          },
                          over: overId === t.id && dragId !== t.id,
                        }
                  }
                />
              ))}
            </div>
          )}
        </section>
      ))}
      <p className="hint-line">
        {tr('끌어서 순서 바꾸기', 'Drag to reorder')} · <kbd>N</kbd> {tr('새 할 일', 'new task')} · <kbd>Space</kbd> {tr('완료', 'done')} · <kbd>?</kbd> {tr('단축키', 'shortcuts')} · {fmtDate(today)}
      </p>
    </div>
  );
}
