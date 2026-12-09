import { addDays, diffDays, toYMD } from './dates';
import { describeRepeat, occurrencesBetween } from './repeat';
import type { FocusSession, Task, YMD } from './types';

export function completionsByDay(tasks: Task[]): Map<YMD, number> {
  const m = new Map<YMD, number>();
  for (const t of tasks) if (t.done && t.doneAt) {
    const k = toYMD(new Date(t.doneAt));
    m.set(k, (m.get(k) ?? 0) + 1);
  }
  return m;
}

/** 하루에 하나라도 끝낸 날이 이어진 일수. 오늘 아직 없으면 어제까지로 센다 */
export function streaks(byDay: Map<YMD, number>, today: YMD): { current: number; best: number } {
  let current = 0;
  let d = byDay.get(today) ? today : addDays(today, -1);
  while (byDay.get(d)) {
    current++;
    d = addDays(d, -1);
  }
  const days = [...byDay.keys()].sort();
  let best = 0;
  let run = 0;
  let prev: YMD | null = null;
  for (const k of days) {
    run = prev && diffDays(prev, k) === 1 ? run + 1 : 1;
    best = Math.max(best, run);
    prev = k;
  }
  return { current, best: Math.max(best, current) };
}

export function lastNDays(byDay: Map<YMD, number>, today: YMD, n: number) {
  return Array.from({ length: n }, (_, i) => {
    const d = addDays(today, i - n + 1);
    return { date: d, count: byDay.get(d) ?? 0 };
  });
}

/** 특정 날짜의 진행률: 그 날짜 할 일 + 그날 끝낸 일 */
export function dayProgress(tasks: Task[], day: YMD) {
  const relevant = tasks.filter((t) => (t.date === day) || (t.done && t.doneAt && toYMD(new Date(t.doneAt)) === day));
  const done = relevant.filter((t) => t.done).length;
  return { done, total: relevant.length };
}

export interface HabitStat {
  seriesId: string;
  title: string;
  symbol?: string | null;
  color?: string | null;
  repeatText: string;
  doneCount: number;
  streak: number;
  rate: number;
  grid: { date: YMD; state: 'done' | 'missed' | 'due' | 'none' }[];
}

/** 반복 할 일(같은 seriesId)을 습관처럼 묶어 본다 */
export function habitStats(tasks: Task[], today: YMD, days = 21): HabitStat[] {
  const groups = new Map<string, Task[]>();
  for (const t of tasks) if (t.seriesId && t.date) {
    const g = groups.get(t.seriesId) ?? [];
    g.push(t);
    groups.set(t.seriesId, g);
  }
  const out: HabitStat[] = [];
  for (const [seriesId, list] of groups) {
    const open = list.find((t) => !t.done && t.repeat);
    const rep = open?.repeat ?? list.find((t) => t.repeat)?.repeat;
    if (!rep) continue;
    list.sort((a, b) => a.date!.localeCompare(b.date!));
    const first = list[0].date!;
    const start = addDays(today, -days + 1);
    const occ = new Set(occurrencesBetween(rep, first, start, today, 400));
    const doneDates = new Set(list.filter((t) => t.done).map((t) => t.date!));
    const grid = Array.from({ length: days }, (_, i) => {
      const d = addDays(start, i);
      const state: HabitStat['grid'][number]['state'] = doneDates.has(d) ? 'done' : occ.has(d) ? (d === today ? 'due' : d >= first ? 'missed' : 'none') : 'none';
      return { date: d, state };
    });
    // 연속: 오늘(예정)을 빼고 거꾸로 세다가 놓친 날이 나오면 멈춘다
    let streak = 0;
    for (let i = grid.length - 1; i >= 0; i--) {
      const g = grid[i];
      if (g.state === 'done') streak++;
      else if (g.state === 'missed') break;
    }
    const scheduled = grid.filter((g) => g.state === 'done' || g.state === 'missed').length;
    const done = grid.filter((g) => g.state === 'done').length;
    const ref = open ?? list[list.length - 1];
    out.push({
      seriesId,
      title: ref.title,
      symbol: ref.symbol,
      color: ref.color,
      repeatText: describeRepeat(rep),
      doneCount: list.filter((t) => t.done).length,
      streak,
      rate: scheduled ? done / scheduled : 0,
      grid,
    });
  }
  return out.sort((a, b) => b.streak - a.streak || b.doneCount - a.doneCount);
}

export interface Badge { id: string; emoji: string; name: string; desc: string; earned: boolean; progress: number }

export function badges(tasks: Task[], sessions: FocusSession[], best: number): Badge[] {
  const done = tasks.filter((t) => t.done).length;
  const focusMin = sessions.reduce((a, s) => a + s.actualSec, 0) / 60;
  const habits = new Set(tasks.filter((t) => t.done && t.seriesId).map((t) => t.seriesId)).size;
  const b = (id: string, emoji: string, name: string, desc: string, value: number, goal: number): Badge => ({ id, emoji, name, desc, earned: value >= goal, progress: Math.min(1, value / goal) });
  return [
    b('first', '🌱', '첫 걸음', '할 일 1개 완료', done, 1),
    b('ten', '🌿', '꾸준한 시작', '할 일 10개 완료', done, 10),
    b('fifty', '🌳', '실천가', '할 일 50개 완료', done, 50),
    b('hundred', '🏆', '백 번의 완료', '할 일 100개 완료', done, 100),
    b('fiveh', '👑', '계획의 달인', '할 일 500개 완료', done, 500),
    b('s3', '🔥', '3일 연속', '3일 연속 완료', best, 3),
    b('s7', '⚡', '일주일 연속', '7일 연속 완료', best, 7),
    b('s30', '🌟', '한 달 연속', '30일 연속 완료', best, 30),
    b('f1', '🎯', '첫 집중', '집중 25분', focusMin, 25),
    b('f10', '🧘', '몰입 10시간', '집중 합계 10시간', focusMin, 600),
    b('h1', '🔁', '습관 만들기', '반복 할 일 완료', habits, 1),
    b('h3', '🗓️', '루틴 세 개', '서로 다른 반복 할 일 3개 완료', habits, 3),
  ];
}
