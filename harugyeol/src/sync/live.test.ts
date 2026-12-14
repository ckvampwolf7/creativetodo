/// <reference types="node" />
/**
 * 실서버 동기화 시험. 평소 `npm test` 에서는 건너뛴다.
 * 실행: LIVE_SYNC=1 npx vitest run src/sync/live.test.ts
 * 계정은 supabase/tests/test-accounts.local.json (커밋하지 않는 파일) 에서 읽는다:
 *   첫 계정 = 같은 사람이 쓰는 두 기기, 둘째 계정 = 남의 데이터를 볼 수 없는지 확인용.
 * 시험이 끝나면 두 계정을 지운다 (계정을 지우면 하루결 데이터도 같이 지워진다).
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { existsSync, readFileSync } from 'node:fs';
import { afterAll, describe, expect, it } from 'vitest';
import type { Data, Settings, Task } from '../types';
import { emptyMeta, SyncEngine, type Remote } from './engine';
import { countServerRecords, makeRemote } from './remote';

const FILE = 'supabase/tests/test-accounts.local.json';
const live = process.env.LIVE_SYNC === '1' && existsSync(FILE);
const accounts: { email: string; password: string }[] = live ? JSON.parse(readFileSync(FILE, 'utf8')).accounts : [];
const URL = 'https://xgspdamwrpsywpyngbqe.supabase.co';
const KEY = 'sb_publishable_kwZ-sNjjN6BgswWYZLTACg_JP15GCdf';

const DEFAULTS: Settings = { theme: 'aqua', dark: 'system', ringtone: 'chime', defaultAlert: 'notify', autoReminder: true, defaultReminderTime: '09:00', weekStart: 1, focusMinutes: 25, sortMode: 'manual' };
const task = (id: string, title: string, extra: Partial<Task> = {}): Task => ({
  id, title, notes: '', done: false, createdAt: 1, updatedAt: 1, alertStyle: 'notify', flagged: false, pinned: false, countdown: false, subtasks: [], attachments: [], order: 0, ...extra,
});
const data = (tasks: Task[]): Data => ({
  version: 1, tasks, categories: [{ id: 'c-work', name: '업무', color: '#5b8def', emoji: '💼' }], templates: [], sessions: [], focus: null, settings: { ...DEFAULTS },
});

/** 기기 하나: 자기 데이터·로그인 세션·동기화 엔진 */
class Device {
  d: Data;
  c: SupabaseClient;
  remote: Remote;
  engine!: SyncEngine;
  userId = '';
  constructor(start: Data) {
    this.d = start;
    this.c = createClient(URL, KEY, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
    this.remote = makeRemote(this.c);
  }
  async signIn(a: { email: string; password: string }) {
    const { data: r, error } = await this.c.auth.signInWithPassword(a);
    if (error) throw error;
    this.userId = r.user.id;
    this.engine = new SyncEngine({ get: () => this.d, applyRemote: (fn) => void (this.d = fn(this.d)) }, emptyMeta(this.userId), () => {}, DEFAULTS);
  }
  edit(fn: (d: Data) => Data) {
    this.d = fn(this.d);
    this.engine.noteLocal(this.d);
  }
  titles() {
    return this.d.tasks.map((t) => t.title).sort();
  }
}

/** 실시간 알림 받기를 시작한다: ready = 구독됨, got = 알림이 옴 (Realtime 이 실제로 동작하는지 확인) */
function watchChanges(dev: Device, ms = 20000) {
  let onReady = () => {};
  const ready = new Promise<void>((r) => (onReady = r));
  const got = new Promise<void>((resolve, reject) => {
    const ch = dev.c
      .channel('harugyeol-live-' + Math.random().toString(36).slice(2))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'harugyeol_records', filter: `user_id=eq.${dev.userId}` }, () => {
        clearTimeout(t);
        dev.c.removeChannel(ch);
        resolve();
      })
      .subscribe((status) => status === 'SUBSCRIBED' && onReady());
    const t = setTimeout(() => {
      dev.c.removeChannel(ch);
      reject(new Error('실시간 알림이 오지 않음'));
    }, ms);
  });
  return { ready, got };
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe.skipIf(!live)('하루결 실서버 동기화', { timeout: 30000 }, () => {
  const pc = new Device(data([task('t-report', '보고서 쓰기'), task('t-gym', '운동')]));
  const phone = new Device(data([task('seed', '하루에 오신 걸 환영해요')]));
  const other = new Device(data([]));

  afterAll(async () => {
    await Promise.all([pc, phone, other].map((d) => d.c.removeAllChannels()));
  });

  it('L1 PC: 로그인하고 처음 올리기', async () => {
    await pc.signIn(accounts[0]);
    expect(await countServerRecords(pc.c)).toBe(0);
    pc.engine.markAllDirty();
    await pc.engine.sync(pc.remote);
    expect(pc.engine.pending).toBe(0);
    expect(await countServerRecords(pc.c)).toBe(2);
  });

  it('L2 휴대폰: 같은 계정으로 로그인해 계정 데이터로 바꾸기', async () => {
    await phone.signIn(accounts[0]);
    expect(phone.userId).toBe(pc.userId);
    await phone.engine.replaceFromServer(phone.remote);
    await phone.engine.push(phone.remote);
    expect(phone.titles()).toEqual(['보고서 쓰기', '운동']);
    expect(phone.d.categories.map((c) => c.name)).toEqual(['업무']);
  });

  it('L3 PC 에서 추가하면 휴대폰에 실시간 알림이 오고 받아진다', async () => {
    const { ready, got } = watchChanges(phone);
    await ready;
    await sleep(500);
    pc.edit((d) => ({ ...d, tasks: [task('t-milk', '우유 사기', { date: '2026-12-15', time: '18:00' }), ...d.tasks] }));
    await pc.engine.push(pc.remote);
    await got;
    await phone.engine.pull(phone.remote);
    expect(phone.titles()).toEqual(['보고서 쓰기', '우유 사기', '운동']);
    expect(phone.d.tasks.find((t) => t.id === 't-milk')).toMatchObject({ date: '2026-12-15', time: '18:00' });
  });

  it('L4 완료·삭제·설정 변경이 전해진다', async () => {
    phone.edit((d) => ({
      ...d,
      tasks: d.tasks.map((t) => (t.id === 't-milk' ? { ...t, done: true, doneAt: Date.now() } : t)).filter((t) => t.id !== 't-gym'),
      settings: { ...d.settings, theme: 'baja' },
    }));
    await phone.engine.sync(phone.remote);
    await pc.engine.sync(pc.remote);
    expect(pc.titles()).toEqual(['보고서 쓰기', '우유 사기']);
    expect(pc.d.tasks.find((t) => t.id === 't-milk')?.done).toBe(true);
    expect(pc.d.settings.theme).toBe('baja');
  });

  it('L5 같은 할 일을 두 기기에서 고치면 나중에 고친 쪽이 남는다 (먼저 올려도)', async () => {
    pc.edit((d) => ({ ...d, tasks: d.tasks.map((t) => (t.id === 't-report' ? { ...t, title: 'PC 가 고침' } : t)) }));
    await sleep(20);
    phone.edit((d) => ({ ...d, tasks: d.tasks.map((t) => (t.id === 't-report' ? { ...t, title: '휴대폰이 나중에 고침' } : t)) }));
    await phone.engine.sync(phone.remote);
    await pc.engine.sync(pc.remote); // 더 이른 변경: 서버가 받지 않는다
    await phone.engine.sync(phone.remote);
    for (const dev of [pc, phone]) expect(dev.d.tasks.find((t) => t.id === 't-report')?.title).toBe('휴대폰이 나중에 고침');
  });

  it('L6 인터넷 없이 적은 것도 나중에 올라가 합쳐진다', async () => {
    phone.edit((d) => ({ ...d, tasks: [task('t-offline', '지하철에서 적음'), ...d.tasks] }));
    pc.edit((d) => ({ ...d, tasks: [task('t-desk', '책상에서 적음'), ...d.tasks] }));
    await pc.engine.sync(pc.remote);
    expect(phone.engine.pending).toBeGreaterThan(0);
    await phone.engine.sync(phone.remote); // 다시 연결됨
    await pc.engine.sync(pc.remote);
    const want = ['우유 사기', '지하철에서 적음', '책상에서 적음', '휴대폰이 나중에 고침'];
    expect(pc.titles()).toEqual(want);
    expect(phone.titles()).toEqual(want);
  });

  it('L7 다른 계정은 이 데이터를 볼 수도, 덮어쓸 수도 없다', async () => {
    await other.signIn(accounts[1]);
    expect(other.userId).not.toBe(pc.userId);
    expect(await countServerRecords(other.c)).toBe(0);
    expect(await other.remote.pull(0, 1000)).toEqual([]);
    await other.remote.push([{ kind: 'task', id: 't-report', data: task('t-report', '남이 덮어씀'), deleted: false, updated_at: Date.now() + 10_000_000 }]);
    await pc.engine.pull(pc.remote);
    expect(pc.d.tasks.find((t) => t.id === 't-report')?.title).toBe('휴대폰이 나중에 고침');
    // 남의 것은 자기 계정 안에만 생긴다
    expect((await other.remote.pull(0, 1000)).map((r) => r.id)).toEqual(['t-report']);
  });

  it('L8 로그인하지 않으면 읽을 수도 올릴 수도 없다', async () => {
    const anon = createClient(URL, KEY, { auth: { persistSession: false } });
    const { data: rows } = await anon.from('harugyeol_records').select('id');
    expect(rows ?? []).toEqual([]);
    const { error } = await anon.rpc('harugyeol_push', { p_rows: [] });
    expect(error).not.toBeNull();
  });
});
