import { describe, expect, it } from 'vitest';
import { habitStats, streaks } from './stats';
import type { Task } from './types';

describe('streaks', () => {
  it('오늘 없으면 어제부터 센다', () => {
    const m = new Map([['2026-12-06', 1], ['2026-12-07', 2], ['2026-12-08', 1], ['2026-12-01', 1]]);
    expect(streaks(m, '2026-12-09')).toEqual({ current: 3, best: 3 });
  });
});

describe('habitStats', () => {
  const base = { notes: '', createdAt: 0, updatedAt: 0, alertStyle: 'notify' as const, flagged: false, pinned: false, countdown: false, subtasks: [], attachments: [], order: 0, title: '운동', seriesId: 's1' };
  it('놓친 날에서 연속이 끊긴다', () => {
    const rep = { unit: 'day' as const, every: 1 };
    const tasks: Task[] = [
      { ...base, id: 'a', date: '2026-12-05', done: true, repeat: rep },
      { ...base, id: 'b', date: '2026-12-07', done: true, repeat: rep },
      { ...base, id: 'c', date: '2026-12-08', done: true, repeat: rep },
      { ...base, id: 'd', date: '2026-12-09', done: false, repeat: rep },
    ];
    const [h] = habitStats(tasks, '2026-12-09', 7);
    expect(h.streak).toBe(2);
    expect(h.grid.at(-1)!.state).toBe('due');
    expect(h.grid.find((g) => g.date === '2026-12-06')!.state).toBe('missed');
  });
});
