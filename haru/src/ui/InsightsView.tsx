import { useMemo } from 'react';
import { addDays, fmtDate, fmtTime, fromYMD, startOfWeek, todayYMD, toYMD, WD_KO } from '../dates';
import { badges, completionsByDay, dayProgress, habitStats, lastNDays, streaks } from '../stats';
import { useData } from '../store';

export function InsightsView({ onOpen }: { onOpen: (id: string) => void }) {
  const data = useData();
  const today = todayYMD();
  const s = useMemo(() => {
    const byDay = completionsByDay(data.tasks);
    const st = streaks(byDay, today);
    const last14 = lastNDays(byDay, today, 14);
    const ws = startOfWeek(today, data.settings.weekStart);
    const thisWeek = Array.from({ length: 7 }, (_, i) => addDays(ws, i)).reduce((a, d) => a + (byDay.get(d) ?? 0), 0);
    const lastWeek = Array.from({ length: 7 }, (_, i) => addDays(ws, i - 7)).reduce((a, d) => a + (byDay.get(d) ?? 0), 0);
    const weekDays = Array.from({ length: 7 }, (_, i) => {
      const d = addDays(ws, i);
      return { d, ...dayProgress(data.tasks, d) };
    });
    // 최근 16주 활동 잔디
    const heatStart = startOfWeek(addDays(today, -7 * 15), 1);
    const heat = Array.from({ length: 16 * 7 }, (_, i) => {
      const d = addDays(heatStart, i);
      return { d, n: d > today ? -1 : byDay.get(d) ?? 0 };
    });
    const upcoming = data.tasks.filter((t) => !t.done && t.date && t.date > today).sort((a, b) => (a.date! + (a.time ?? '')).localeCompare(b.date! + (b.time ?? ''))).slice(0, 8);
    const history = data.tasks.filter((t) => t.done).sort((a, b) => (b.doneAt ?? 0) - (a.doneAt ?? 0)).slice(0, 15);
    const total = data.tasks.filter((t) => t.done).length;
    const byCat = data.categories.map((c) => ({ c, n: data.tasks.filter((t) => t.done && t.categoryId === c.id).length })).filter((x) => x.n > 0);
    return { st, last14, thisWeek, lastWeek, weekDays, heat, upcoming, history, total, byCat, habits: habitStats(data.tasks, today), badges: badges(data.tasks, data.sessions, st.best), todayP: dayProgress(data.tasks, today) };
  }, [data, today]);

  const max14 = Math.max(3, ...s.last14.map((d) => d.count));
  const diff = s.thisWeek - s.lastWeek;
  const catMax = Math.max(1, ...s.byCat.map((x) => x.n));

  return (
    <div className="view insights">
      <header className="view-head">
        <div>
          <h1>기록과 통계</h1>
          <p className="sub">지금까지 {s.total}개를 끝냈어요.</p>
        </div>
      </header>

      <div className="stat-grid">
        <div className="card stat"><small>오늘</small><b>{s.todayP.done}<span>/{s.todayP.total}</span></b></div>
        <div className="card stat"><small>이번 주 완료</small><b>{s.thisWeek}</b><em className={diff >= 0 ? 'up' : 'down'}>{diff >= 0 ? '▲' : '▼'} 지난주보다 {Math.abs(diff)}</em></div>
        <div className="card stat"><small>연속 기록</small><b>🔥 {s.st.current}일</b><em>최고 {s.st.best}일</em></div>
        <div className="card stat"><small>배지</small><b>{s.badges.filter((b) => b.earned).length}<span>/{s.badges.length}</span></b></div>
      </div>

      <div className="two-col">
        <div className="card">
          <h3>이번 주 하루하루</h3>
          <div className="week-prog">
            {s.weekDays.map((w) => {
              const p = w.total ? w.done / w.total : 0;
              return (
                <div key={w.d} className={'wp' + (w.d === today ? ' today' : '')}>
                  <div className="mini-ring" style={{ '--p': Math.round(p * 100) } as React.CSSProperties}><span>{w.done}</span></div>
                  <small className={weekendClass(w.d)}>{WD_KO[fromYMD(w.d).getDay()]}</small>
                </div>
              );
            })}
          </div>
        </div>
        <div className="card">
          <h3>완료 추세 (14일)</h3>
          <div className="bars">
            {s.last14.map((d) => (
              <div key={d.date} className={'bar-col' + (d.date === today ? ' today' : '')} title={`${fmtDate(d.date)} · ${d.count}개`}>
                <span className="bar-n">{d.count || ''}</span>
                <div className="bar" style={{ height: `${(d.count / max14) * 100}%` }} />
                <small className={weekendClass(d.date)}>{fromYMD(d.date).getDate()}</small>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="card">
        <h3>활동 (16주)</h3>
        <div className="heat">
          {s.heat.map((h) => (
            <i key={h.d} className={'h' + (h.n < 0 ? ' future' : h.n === 0 ? '' : h.n < 2 ? ' l1' : h.n < 4 ? ' l2' : h.n < 7 ? ' l3' : ' l4')} title={`${h.d} · ${Math.max(0, h.n)}개`} />
          ))}
        </div>
      </div>

      <div className="card">
        <h3>습관 · 반복 루틴</h3>
        {s.habits.length === 0 && <p className="muted">‘매일 물 마시기’, ‘매주 월 수 금 운동’처럼 반복 할 일을 만들면 여기서 연속 기록을 볼 수 있어요.</p>}
        <div className="habits">
          {s.habits.map((h) => (
            <div key={h.seriesId} className="habit">
              <div className="habit-head">
                <b>{h.symbol} {h.title}</b>
                <small className="muted">{h.repeatText}</small>
              </div>
              <div className="habit-grid">
                {h.grid.map((g) => (
                  <i key={g.date} className={g.state} title={`${g.date} · ${{ done: '완료', missed: '놓침', due: '오늘', none: '' }[g.state]}`} />
                ))}
              </div>
              <div className="habit-nums">
                <span>🔥 {h.streak}</span>
                <span>{Math.round(h.rate * 100)}%</span>
                <span>총 {h.doneCount}회</span>
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="two-col">
        <div className="card">
          <h3>다가오는 계획</h3>
          {s.upcoming.length === 0 && <p className="muted">예정된 할 일이 없어요.</p>}
          <ul className="history">
            {s.upcoming.map((t) => (
              <li key={t.id} onClick={() => onOpen(t.id)} className="click">
                <span>{t.symbol ?? '•'}</span>
                <span className="grow">{t.title}</span>
                <span className="muted small">{fmtDate(t.date!)}{t.time ? ' ' + fmtTime(t.time) : ''}</span>
              </li>
            ))}
          </ul>
        </div>
        <div className="card">
          <h3>완료 기록</h3>
          {s.history.length === 0 && <p className="muted">아직 완료한 할 일이 없어요.</p>}
          <ul className="history">
            {s.history.map((t) => (
              <li key={t.id} onClick={() => onOpen(t.id)} className="click">
                <span>✅</span>
                <span className="grow">{t.title}</span>
                <span className="muted small">{fmtDate(toYMD(new Date(t.doneAt!)))}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>

      {s.byCat.length > 0 && (
        <div className="card">
          <h3>카테고리별 완료</h3>
          {s.byCat.map(({ c, n }) => (
            <div key={c.id} className="hbar">
              <span>{c.emoji} {c.name}</span>
              <div><i style={{ width: `${(n / catMax) * 100}%`, background: c.color }} /></div>
              <b>{n}</b>
            </div>
          ))}
        </div>
      )}

      <div className="card">
        <h3>배지</h3>
        <div className="badges">
          {s.badges.map((b) => (
            <div key={b.id} className={'badge' + (b.earned ? ' earned' : '')} title={b.desc}>
              <span className="be">{b.emoji}</span>
              <b>{b.name}</b>
              <small>{b.desc}</small>
              {!b.earned && <div className="bprog"><i style={{ width: `${b.progress * 100}%` }} /></div>}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/** 토요일은 파랑(sat), 일요일은 빨강(sun): 캘린더와 같은 색 */
function weekendClass(d: string): string {
  const g = fromYMD(d).getDay();
  return g === 0 ? 'sun' : g === 6 ? 'sat' : '';
}
