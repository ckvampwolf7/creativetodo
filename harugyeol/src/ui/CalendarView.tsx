import { tr } from '../i18n';
import { useEffect, useMemo, useRef, useState } from 'react';
import { addDays, addMonths, fmtDate, fmtMonthDay, fmtMonthYear, fmtTime, fromYMD, startOfWeek, todayYMD, toYMD, wd } from '../dates';
import { occurrencesBetween } from '../repeat';
import { updateTask, useData } from '../store';
import type { Task, YMD } from '../types';
import { Icon, isTyping, toast } from './common';
import { QuickAdd } from './QuickAdd';
import { sortTasks } from './sort';
import { Checkbox, TaskItem } from './TaskItem';

type Mode = 'week' | '3day' | 'month';
interface Item { task: Task; date: YMD; virtual: boolean }

function useItems(start: YMD, end: YMD): Map<YMD, Item[]> {
  const data = useData();
  return useMemo(() => {
    const m = new Map<YMD, Item[]>();
    const push = (it: Item) => {
      const l = m.get(it.date) ?? [];
      l.push(it);
      m.set(it.date, l);
    };
    for (const t of data.tasks) {
      if (!t.date) continue;
      if (t.date >= start && t.date <= end) push({ task: t, date: t.date, virtual: false });
      if (t.repeat && !t.done) for (const d of occurrencesBetween(t.repeat, t.date, start, end, 60)) if (d !== t.date) push({ task: t, date: d, virtual: true });
    }
    for (const [k, l] of m) m.set(k, l.sort((a, b) => Number(a.task.done) - Number(b.task.done) || (a.task.time ?? '99').localeCompare(b.task.time ?? '99') || a.task.order - b.task.order));
    return m;
  }, [data.tasks, start, end]);
}

export function CalendarView({ onOpen, onNav }: { onOpen: (id: string) => void; onNav: (v: string) => void }) {
  const data = useData();
  const today = todayYMD();
  const [mode, setMode] = useState<Mode>(() => (localStorage.getItem('harugyeol.calMode') as Mode) || 'month');
  const [sel, setSel] = useState<YMD>(today);
  const [dropDay, setDropDay] = useState<YMD | null>(null);
  const addRef = useRef<HTMLInputElement>(null);
  const ws = data.settings.weekStart;

  useEffect(() => {
    localStorage.setItem('harugyeol.calMode', mode);
  }, [mode]);

  const range = useMemo(() => {
    if (mode === 'month') {
      const first = toYMD(new Date(fromYMD(sel).getFullYear(), fromYMD(sel).getMonth(), 1));
      const s = startOfWeek(first, ws);
      return { start: s, end: addDays(s, 41) };
    }
    if (mode === 'week') {
      const s = startOfWeek(sel, ws);
      return { start: s, end: addDays(s, 6) };
    }
    return { start: sel, end: addDays(sel, 2) };
  }, [mode, sel, ws]);
  const items = useItems(range.start, range.end);

  const step = (dir: 1 | -1) => setSel(mode === 'month' ? addMonths(sel, dir) : addDays(sel, dir * (mode === 'week' ? 7 : 3)));

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (isTyping(e) || e.ctrlKey || e.metaKey || e.altKey || document.querySelector('.modal')) return;
      const map: Record<string, () => void> = {
        ArrowLeft: () => setSel(addDays(sel, -1)),
        ArrowRight: () => setSel(addDays(sel, 1)),
        ArrowUp: () => setSel(addDays(sel, mode === '3day' ? -3 : -7)),
        ArrowDown: () => setSel(addDays(sel, mode === '3day' ? 3 : 7)),
        PageUp: () => step(-1),
        PageDown: () => step(1),
        '[': () => step(-1),
        ']': () => step(1),
        t: () => setSel(today),
        '1': () => setMode('week'),
        '2': () => setMode('3day'),
        '3': () => setMode('month'),
        Enter: () => addRef.current?.focus(),
      };
      const f = map[e.key];
      if (f) {
        e.preventDefault();
        f();
      }
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  });

  const onDrop = (day: YMD) => (e: React.DragEvent) => {
    e.preventDefault();
    setDropDay(null);
    const id = e.dataTransfer.getData('text/task-id');
    const t = data.tasks.find((x) => x.id === id);
    if (t && t.date !== day) {
      updateTask(id, { date: day });
      toast(`‘${t.title}’ → ${fmtDate(day)}`, { kind: 'ok' });
    }
  };
  const dropProps = (day: YMD) => ({
    onDragOver: (e: React.DragEvent) => {
      e.preventDefault();
      setDropDay(day);
    },
    onDragLeave: () => setDropDay((d) => (d === day ? null : d)),
    onDrop: onDrop(day),
  });

  const selD = fromYMD(sel);
  const title = mode === 'month' ? fmtMonthYear(selD.getFullYear(), selD.getMonth()) : `${fmtMonthDay(fromYMD(range.start))} – ${fmtMonthDay(fromYMD(range.end))}`;
  const dayItems = items.get(sel) ?? [];
  const wdOrder = Array.from({ length: 7 }, (_, i) => (ws + i) % 7);

  return (
    <div className="view cal-view">
      <header className="view-head">
        <div>
          <h1>{title}</h1>
          <p className="sub">{tr('←→↑↓ 날짜 이동 · [ ] 이전/다음 · T 오늘 · 1·2·3 보기 전환 · 끌어서 날짜 바꾸기', '←→↑↓ move · [ ] prev/next · T today · 1·2·3 switch view · drag to reschedule')}</p>
        </div>
        <div className="row">
          <div className="seg" role="tablist" aria-label={tr('캘린더 보기', 'Calendar view')}>
            {(['week', '3day', 'month'] as Mode[]).map((m) => (
              <button key={m} className={mode === m ? 'on' : ''} onClick={() => setMode(m)} role="tab" aria-selected={mode === m}>
                {tr({ week: '주간 목록', '3day': '3일', month: '월' }[m], { week: 'Week list', '3day': '3 days', month: 'Month' }[m])}
              </button>
            ))}
          </div>
          <button className="icon-btn" onClick={() => step(-1)} aria-label={tr('이전', 'Previous')}><Icon name="chevL" /></button>
          <button className="btn sm" onClick={() => setSel(today)}>{tr('오늘', 'Today')}</button>
          <button className="icon-btn" onClick={() => step(1)} aria-label={tr('다음', 'Next')}><Icon name="chevR" /></button>
        </div>
      </header>

      {mode === 'month' && (
        <div className="month">
          {wdOrder.map((w) => (
            <div key={w} className={'mh' + (w === 0 ? ' sun' : w === 6 ? ' sat' : '')}>{wd(w)}</div>
          ))}
          {Array.from({ length: 42 }, (_, i) => {
            const d = addDays(range.start, i);
            const its = items.get(d) ?? [];
            const dd = fromYMD(d);
            const other = dd.getMonth() !== selD.getMonth();
            return (
              <div
                key={d}
                className={'mcell' + (other ? ' other' : '') + (d === today ? ' today' : '') + (d === sel ? ' sel' : '') + (dropDay === d ? ' drop' : '') + (dd.getDay() === 0 ? ' sun' : '')}
                onClick={() => setSel(d)}
                onDoubleClick={() => (setSel(d), setTimeout(() => addRef.current?.focus()))}
                {...dropProps(d)}
              >
                <span className="dnum">{dd.getDate()}</span>
                <div className="mchips">
                  {its.slice(0, 3).map((it) => (
                    <Chip key={it.task.id + it.date} it={it} onOpen={onOpen} />
                  ))}
                  {its.length > 3 && <span className="more">+{its.length - 3}</span>}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {mode === 'week' && (
        <div className="weeklist">
          {Array.from({ length: 7 }, (_, i) => {
            const d = addDays(range.start, i);
            const its = items.get(d) ?? [];
            const dd = fromYMD(d);
            const open = its.filter((x) => !x.task.done).length;
            return (
              <div key={d} className={'wrow' + (d === today ? ' today' : '') + (d === sel ? ' sel' : '') + (dropDay === d ? ' drop' : '')} onClick={() => setSel(d)} {...dropProps(d)}>
                <div className="wday">
                  <b className={dd.getDay() === 0 ? 'sun' : dd.getDay() === 6 ? 'sat' : ''}>{wd(dd.getDay())}</b>
                  <span>{dd.getDate()}</span>
                  <div className="density" title={tr(`${its.length}개`, `${its.length} tasks`)}>
                    {Array.from({ length: Math.min(its.length, 8) }, (_, k) => (
                      <i key={k} className={k < its.length - open ? 'done' : ''} />
                    ))}
                  </div>
                </div>
                <div className="witems">
                  {its.length === 0 && <span className="muted small">—</span>}
                  {its.map((it) => (
                    <Chip key={it.task.id + it.date} it={it} onOpen={onOpen} wide />
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {mode === '3day' && (
        <div className="threeday">
          {Array.from({ length: 3 }, (_, i) => {
            const d = addDays(range.start, i);
            const its = items.get(d) ?? [];
            const dd = fromYMD(d);
            return (
              <div key={d} className={'dcol' + (d === today ? ' today' : '') + (d === sel ? ' sel' : '') + (dropDay === d ? ' drop' : '')} onClick={() => setSel(d)} {...dropProps(d)}>
                <div className="dcol-head">
                  <b>{fmtDate(d, today)}</b>
                  <span>{dd.getMonth() + 1}/{dd.getDate()} {wd(dd.getDay())}</span>
                </div>
                <div className="dcol-body">
                  {its.filter((x) => !x.task.time).map((it) => <Chip key={it.task.id + it.date} it={it} onOpen={onOpen} wide />)}
                  {its.some((x) => x.task.time) && <div className="dcol-sep">{tr('시간 순', 'By time')}</div>}
                  {its.filter((x) => x.task.time).map((it) => <Chip key={it.task.id + it.date} it={it} onOpen={onOpen} wide showTime />)}
                  {its.length === 0 && <div className="empty small">{tr('비어 있어요', 'Empty')}</div>}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <section className="day-panel">
        <h2>
          {fmtDate(sel, today)} <small>{tr(`${dayItems.filter((i) => !i.task.done).length}개 남음`, `${dayItems.filter((i) => !i.task.done).length} left`)}</small>
        </h2>
        <QuickAdd defaultDate={sel} inputRef={addRef} placeholder={tr(`${fmtDate(sel, today)}에 할 일 추가 (Enter)`, `Add a task for ${fmtDate(sel, today)} (Enter)`)} />
        <div className="task-list">
          {sortTasks(dayItems.filter((i) => !i.virtual).map((i) => i.task), 'time').map((t) => (
            <TaskItem key={t.id} task={t} onOpen={onOpen} showDate={false} onFocusNav={() => onNav('focus')} />
          ))}
          {dayItems.filter((i) => i.virtual).map((i) => (
            <div key={i.task.id + i.date} className="task virtual" onClick={() => onOpen(i.task.id)}>
              <span className="check ghost"><Icon name="repeat" size={12} /></span>
              <div className="task-main">
                <div className="task-title">{i.task.symbol && <span className="sym">{i.task.symbol}</span>}<span className="t">{i.task.title}</span></div>
                <div className="task-meta"><span>{tr('반복 예정', 'Repeats')}{i.task.time ? ' · ' + fmtTime(i.task.time) : ''}</span></div>
              </div>
            </div>
          ))}
          {dayItems.length === 0 && <div className="empty">{tr('이 날은 비어 있어요', 'Nothing on this day')}</div>}
        </div>
      </section>
    </div>
  );
}

function Chip({ it, onOpen, wide, showTime }: { it: Item; onOpen: (id: string) => void; wide?: boolean; showTime?: boolean }) {
  const data = useData();
  const t = it.task;
  const color = t.color ?? data.categories.find((c) => c.id === t.categoryId)?.color ?? 'var(--accent)';
  return (
    <div
      className={'chipt' + (t.done ? ' done' : '') + (it.virtual ? ' virtual' : '') + (wide ? ' wide' : '')}
      style={{ '--c': color } as React.CSSProperties}
      draggable={!it.virtual}
      onDragStart={(e) => e.dataTransfer.setData('text/task-id', t.id)}
      onClick={(e) => {
        e.stopPropagation();
        onOpen(t.id);
      }}
      title={t.title}
    >
      {wide && !it.virtual && <span onClick={(e) => e.stopPropagation()}><Checkbox task={t} size="sm" /></span>}
      {it.virtual && <Icon name="repeat" size={11} />}
      {(showTime || !wide) && t.time && <span className="ctime">{t.time}</span>}
      {wide && !showTime && t.time && <span className="ctime">{fmtTime(t.time)}</span>}
      {t.symbol && <span>{t.symbol}</span>}
      <span className="ct">{t.title}</span>
      {t.flagged && <Icon name="flag" size={11} className="mark-flag" />}
    </div>
  );
}
