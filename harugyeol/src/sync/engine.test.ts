import { describe, expect, it } from 'vitest';
import type { Data, Settings, Task } from '../types';
import { applyRows, countRecords, emptyMeta, SyncEngine, type Remote, type Row } from './engine';

const DEFAULTS: Settings = {
  theme: 'aqua',
  dark: 'system',
  ringtone: 'chime',
  defaultAlert: 'notify',
  autoReminder: true,
  defaultReminderTime: '09:00',
  weekStart: 1,
  focusMinutes: 25,
  sortMode: 'manual',
};

const task = (id: string, title: string, extra: Partial<Task> = {}): Task => ({
  id,
  title,
  notes: '',
  done: false,
  createdAt: 1,
  updatedAt: 1,
  alertStyle: 'notify',
  flagged: false,
  pinned: false,
  countdown: false,
  subtasks: [],
  attachments: [],
  order: 0,
  ...extra,
});

const data = (tasks: Task[] = []): Data => ({
  version: 1,
  tasks,
  categories: [{ id: 'c1', name: '업무', color: '#000', emoji: '💼' }],
  templates: [],
  sessions: [],
  focus: null,
  settings: { ...DEFAULTS },
});

/** 실제 서버(harugyeol_push)와 같은 규칙: 더 늦거나 같은 시각의 변경만 받고, 받을 때마다 순번을 새로 매긴다 */
class FakeServer implements Remote {
  rows = new Map<string, Row>();
  seq = 0;
  async push(rows: Row[]) {
    for (const r of rows) {
      const k = `${r.kind}:${r.id}`;
      const cur = this.rows.get(k);
      if (cur && r.updated_at < cur.updated_at) continue;
      this.rows.set(k, { ...r, data: r.deleted ? null : JSON.parse(JSON.stringify(r.data)), seq: ++this.seq });
    }
  }
  async pull(since: number, limit: number) {
    return [...this.rows.values()].filter((r) => (r.seq ?? 0) > since).sort((a, b) => a.seq! - b.seq!).slice(0, limit);
  }
}

/** 기기 하나: 자기 데이터와 동기화 엔진을 가진다. 시계는 직접 돌린다 */
function device(start: Data, clock: { t: number }) {
  let d = start;
  const dev = {
    get data() {
      return d;
    },
    engine: null as unknown as SyncEngine,
    edit(fn: (x: Data) => Data) {
      d = fn(d);
      dev.engine.noteLocal(d);
    },
  };
  dev.engine = new SyncEngine(
    {
      get: () => d,
      applyRemote: (fn) => {
        d = fn(d);
      },
    },
    emptyMeta('u1'),
    () => {},
    DEFAULTS,
    () => clock.t,
  );
  return dev;
}

describe('하루결 동기화', () => {
  it('한 기기에서 만든 할 일이 다른 기기로 간다', async () => {
    const clock = { t: 1000 };
    const server = new FakeServer();
    const a = device(data(), clock);
    const b = device(data(), clock);
    a.edit((d) => ({ ...d, tasks: [task('t1', '우유 사기')] }));
    await a.engine.sync(server);
    await b.engine.sync(server);
    expect(b.data.tasks.map((t) => t.title)).toEqual(['우유 사기']);
    expect(b.engine.pending).toBe(0);
  });

  it('완료·삭제도 전해지고, 같은 항목은 더 늦게 바꾼 쪽이 이긴다', async () => {
    const clock = { t: 1000 };
    const server = new FakeServer();
    const a = device(data(), clock);
    const b = device(data(), clock);
    a.edit((d) => ({ ...d, tasks: [task('t1', '보고서'), task('t2', '운동')] }));
    await a.engine.sync(server);
    await b.engine.sync(server);

    clock.t = 2000;
    a.edit((d) => ({ ...d, tasks: d.tasks.map((t) => (t.id === 't1' ? { ...t, title: 'A 가 고침' } : t)) }));
    clock.t = 3000;
    b.edit((d) => ({ ...d, tasks: d.tasks.map((t) => (t.id === 't1' ? { ...t, title: 'B 가 고침', done: true } : t)).filter((t) => t.id !== 't2') }));
    // 늦게 바꾼 B 가 먼저 올리고, A 는 나중에 올려도 진다
    await b.engine.sync(server);
    await a.engine.sync(server);
    await b.engine.sync(server);
    for (const dev of [a, b]) {
      expect(dev.data.tasks.map((t) => [t.id, t.title, t.done])).toEqual([['t1', 'B 가 고침', true]]);
    }
  });

  it('카테고리·설정·진행 중 집중도 맞춰진다', async () => {
    const clock = { t: 1000 };
    const server = new FakeServer();
    const a = device(data(), clock);
    const b = device(data(), clock);
    await a.engine.sync(server);
    await b.engine.sync(server);
    clock.t = 2000;
    a.edit((d) => ({
      ...d,
      categories: [...d.categories, { id: 'c2', name: '여행', color: '#123', emoji: '✈️' }],
      settings: { ...d.settings, theme: 'baja' },
      focus: { title: '집중', plannedSec: 1500, startedAt: 1, endAt: 99, remainingSec: 1500 },
    }));
    await a.engine.sync(server);
    await b.engine.sync(server);
    expect(b.data.categories.map((c) => c.name)).toEqual(['업무', '여행']);
    expect(b.data.settings.theme).toBe('baja');
    expect(b.data.focus?.title).toBe('집중');

    clock.t = 3000;
    b.edit((d) => ({ ...d, focus: null }));
    await b.engine.sync(server);
    await a.engine.sync(server);
    expect(a.data.focus).toBeNull();
  });

  it('인터넷이 없을 때 바꾼 것은 남아 있다가 다음에 올라간다', async () => {
    const clock = { t: 1000 };
    const server = new FakeServer();
    const a = device(data(), clock);
    const down: Remote = {
      pull: () => Promise.reject(new Error('Failed to fetch')),
      push: () => Promise.reject(new Error('Failed to fetch')),
    };
    a.edit((d) => ({ ...d, tasks: [task('t1', '오프라인에서 적음')] }));
    await expect(a.engine.sync(down)).rejects.toThrow();
    expect(a.engine.pending).toBeGreaterThan(0);
    await a.engine.sync(server);
    expect(a.engine.pending).toBe(0);
    expect(server.rows.get('task:t1')?.data).toMatchObject({ title: '오프라인에서 적음' });
  });

  it('새 기기에서 서버 데이터로 바꾸면 이 기기의 기본 할 일은 사라진다', async () => {
    const clock = { t: 1000 };
    const server = new FakeServer();
    const a = device(data([task('t1', '진짜 할 일')]), clock);
    a.engine.markAllDirty();
    await a.engine.sync(server);
    const b = device(data([task('seed', '환영 인사')]), clock);
    expect(countRecords(b.data)).toBe(1);
    await b.engine.replaceFromServer(server);
    expect(b.data.tasks.map((t) => t.title)).toEqual(['진짜 할 일']);
    expect(b.engine.pending).toBe(0);
  });

  it('합치기를 고르면 두 기기의 할 일이 모두 남는다', async () => {
    const clock = { t: 1000 };
    const server = new FakeServer();
    const a = device(data([task('t1', 'A 것')]), clock);
    a.engine.markAllDirty();
    await a.engine.sync(server);
    clock.t = 2000;
    const b = device(data([task('t2', 'B 것')]), clock);
    b.engine.markAllDirty();
    await b.engine.sync(server);
    await a.engine.sync(server);
    for (const dev of [a, b]) expect(dev.data.tasks.map((t) => t.title).sort()).toEqual(['A 것', 'B 것']);
  });

  it('큰 첨부가 섞여도 나눠서 보낸다', async () => {
    const clock = { t: 1000 };
    const server = new FakeServer();
    const sizes: number[] = [];
    const counting: Remote = {
      pull: (s, l) => server.pull(s, l),
      push: async (rows) => {
        sizes.push(rows.length);
        await server.push(rows);
      },
    };
    const big = 'x'.repeat(900_000);
    const a = device(data([1, 2, 3].map((i) => task('b' + i, '사진 ' + i, { attachments: [{ id: 'a', name: 'p.jpg', type: 'image/jpeg', dataUrl: big }] }))), clock);
    a.engine.markAllDirty();
    await a.engine.sync(counting);
    expect(sizes.length).toBeGreaterThan(1);
    expect(server.rows.size).toBe(5); // 할 일 3 + 카테고리 + 설정
  });

  it('applyRows: 집중 기록은 최신순으로 정렬된다', () => {
    const d = applyRows(
      data(),
      [
        { kind: 'session', id: 's1', data: { id: 's1', title: 'a', startedAt: 1, plannedSec: 60, actualSec: 60, completed: true }, deleted: false, updated_at: 1 },
        { kind: 'session', id: 's2', data: { id: 's2', title: 'b', startedAt: 5, plannedSec: 60, actualSec: 60, completed: true }, deleted: false, updated_at: 1 },
      ],
      DEFAULTS,
    );
    expect(d.sessions.map((s) => s.id)).toEqual(['s2', 's1']);
  });
});
