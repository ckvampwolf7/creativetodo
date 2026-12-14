import { tr } from '../i18n';
import { useMemo } from 'react';
import { addDays, fmtDate, fmtTime, fromYMD, startOfWeek, todayYMD, toYMD, wd } from '../dates';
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
          <h1>{tr('진행 상황', 'Progress')}</h1>
          <p className="sub">{tr(`지금까지 ${s.total}개를 끝냈어요.`, `You've finished ${s.total} tasks so far.`)}</p>
        </div>
      </header>

      <div className="stat-grid">
        <div className="card stat"><small>{tr('오늘', 'Today')}</small><b>{s.todayP.done}<span>/{s.todayP.total}</span></b></div>
        <div className="card stat"><small>{tr('이번 주 완료', 'Done this week')}</small><b>{s.thisWeek}</b><em className={diff >= 0 ? 'up' : 'down'}>{diff >= 0 ? '▲' : '▼'} {tr(`지난주보다 ${Math.abs(diff)}`, `${Math.abs(diff)} vs last week`)}</em></div>
        <div className="card stat"><small>{tr('연속 기록', 'Streak')}</small><b>🔥 {tr(`${s.st.current}일`, `${s.st.current}d`)}</b><em>{tr(`최고 ${s.st.best}일`, `Best ${s.st.best}d`)}</em></div>
        <div className="card stat"><small>{tr('배지', 'Badges')}</small><b>{s.badges.filter((b) => b.earned).length}<span>/{s.badges.length}</span></b></div>
      </div>

      <div className="two-col">
        <div className="card">
          <h3>{tr('이번 주 하루하루', 'This week by day')}</h3>
          <div className="week-prog">
            {s.weekDays.map((w) => {
              const p = w.total ? w.done / w.total : 0;
              return (
                <div key={w.d} className={'wp' + (w.d === today ? ' today' : '')}>
                  <div className="mini-ring" style={{ '--p': Math.round(p * 100) } as React.CSSProperties}><span>{w.done}</span></div>
                  <small>{wd(fromYMD(w.d).getDay())}</small>
                </div>
              );
            })}
          </div>
        </div>
        <div className="card">
          <h3>{tr('완료 추세 (14일)', 'Completion trend (14 days)')}</h3>
          <div className="bars">
            {s.last14.map((d) => (
              <div key={d.date} className={'bar-col' + (d.date === today ? ' today' : '')} title={`${fmtDate(d.date)} · ${tr(`${d.count}개`, `${d.count} done`)}`}>
                <span className="bar-n">{d.count || ''}</span>
                <div className="bar" style={{ height: `${(d.count / max14) * 100}%` }} />
                <small>{fromYMD(d.date).getDate()}</small>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="card">
        <h3>{tr('활동 (16주)', 'Activity (16 weeks)')}</h3>
        <div className="heat">
          {s.heat.map((h) => (
            <i key={h.d} className={'h' + (h.n < 0 ? ' future' : h.n === 0 ? '' : h.n < 2 ? ' l1' : h.n < 4 ? ' l2' : h.n < 7 ? ' l3' : ' l4')} title={`${h.d} · ${tr(`${Math.max(0, h.n)}개`, `${Math.max(0, h.n)} done`)}`} />
          ))}
        </div>
      </div>

      <div className="card">
        <h3>{tr('습관 · 반복 루틴', 'Habits & routines')}</h3>
        {s.habits.length === 0 && <p className="muted">{tr('‘매일 물 마시기’, ‘매주 월 수 금 운동’처럼 반복 할 일을 만들면 여기서 연속 기록을 볼 수 있어요.', 'Create repeating tasks like “Drink water daily” or “Gym every Mon Wed Fri” to see streaks here.')}</p>}
        <div className="habits">
          {s.habits.map((h) => (
            <div key={h.seriesId} className="habit">
              <div className="habit-head">
                <b>{h.symbol} {h.title}</b>
                <small className="muted">{h.repeatText}</small>
              </div>
              <div className="habit-grid">
                {h.grid.map((g) => (
                  <i key={g.date} className={g.state} title={`${g.date} · ${tr({ done: '완료', missed: '놓침', due: '오늘', none: '' }[g.state], { done: 'done', missed: 'missed', due: 'today', none: '' }[g.state])}`} />
                ))}
              </div>
              <div className="habit-nums">
                <span>🔥 {h.streak}</span>
                <span>{Math.round(h.rate * 100)}%</span>
                <span>{tr(`총 ${h.doneCount}회`, `${h.doneCount} total`)}</span>
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="two-col">
        <div className="card">
          <h3>{tr('다가오는 계획', 'Coming up')}</h3>
          {s.upcoming.length === 0 && <p className="muted">{tr('예정된 할 일이 없어요.', 'Nothing scheduled.')}</p>}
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
          <h3>{tr('완료 기록', 'Completed')}</h3>
          {s.history.length === 0 && <p className="muted">{tr('아직 완료한 할 일이 없어요.', 'No completed tasks yet.')}</p>}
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
          <h3>{tr('카테고리별 완료', 'Completed by category')}</h3>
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
        <h3>{tr('배지', 'Badges')}</h3>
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
