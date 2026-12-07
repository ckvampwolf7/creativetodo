/// <reference types="node" />
/**
 * 실서버 동기화 시험 (명세 7장 S1–S7). 평소 `npm test` 에서는 건너뛴다.
 * 실행: LIVE_SYNC=1 npx vitest run src/sync/live.test.ts
 * 계정은 supabase/tests/test-accounts.local.json (커밋하지 않는 파일) 에서 읽는다.
 * 마지막에 앱의 계정 삭제 기능으로 두 계정을 모두 지운다.
 */
import { existsSync, readFileSync } from 'node:fs';
import { afterAll, describe, expect, it } from 'vitest';
import { applyTx, emptyDb, invertTx, isEmptyTx } from '../domain/db';
import * as R from '../domain/rules';
import { todayEntries } from '../domain/views';
import { fromZoned } from '../domain/zoned';
import type { Db, Millis, Tx } from '../domain/types';
import { MemoryStore } from '../storage/memoryStore';
import { createSyncApi } from './api';
import type { AuthStorage, SyncApi } from './apiTypes';
import { SyncEngine } from './engine';

const FILE = 'supabase/tests/test-accounts.local.json';
const live = process.env.LIVE_SYNC === '1' && existsSync(FILE);
const accounts: { email: string; password: string }[] = live ? JSON.parse(readFileSync(FILE, 'utf8')).accounts : [];
const TZ = 'Asia/Seoul';

function memoryAuth(): AuthStorage {
  const m = new Map<string, string>();
  return {
    getItem: async (k) => m.get(k) ?? null,
    setItem: async (k, v) => void m.set(k, v),
    removeItem: async (k) => void m.delete(k),
  };
}

/** 기기 하나: 저장소·엔진·자기 로그인 세션 (AppState 와 같은 순서로 저장) */
class Device {
  db: Db;
  store: MemoryStore;
  engine: SyncEngine;
  api!: SyncApi;
  last?: { before: Db; after: Db; tx: Tx };
  private chain: Promise<void> = Promise.resolve();
  private unsub?: () => void;
  /** 인터넷이 끊긴 기기: Realtime 알림도 동기화도 하지 않는다 */
  offline = false;

  constructor(readonly name: string, db: Db = emptyDb(TZ)) {
    this.db = db;
    this.store = new MemoryStore(db);
    this.engine = new SyncEngine(
      this.store,
      async () => {
        this.api ??= await createSyncApi(memoryAuth());
        return this.api;
      },
      { browser: false },
    );
    this.engine.attach({
      getDb: () => this.db,
      commitExternal: (tx, patch) => {
        if (tx && !isEmptyTx(tx)) this.db = applyTx(this.db, tx);
        return this.save(() => this.store.commit(tx, patch));
      },
      replaceAll: (next, patch) => {
        this.db = next;
        return this.save(() => this.store.replaceAll(next, 'r', 0, patch));
      },
      runLocal: (make) => void this.run(make),
      notify: () => undefined,
    });
  }

  private save(fn: () => Promise<void>) {
    this.chain = this.chain.then(fn);
    return this.chain;
  }

  run(make: (db: Db, now: Millis) => Tx | { tx: Tx } | null | undefined) {
    const before = this.db;
    const r = make(before, Date.now());
    if (!r) return null;
    const tx = 'tx' in r ? r.tx : r;
    if (isEmptyTx(tx)) return null;
    this.db = applyTx(before, tx);
    this.last = { before, after: this.db, tx };
    void this.save(() => this.store.commit(tx, this.engine.capture(before, this.db, tx)));
    return tx;
  }

  undo() {
    const { before, tx } = this.last!;
    return this.run((d, now) => invertTx(before, d, tx, now));
  }

  async boot() {
    await this.engine.load();
    await this.engine.activate();
  }

  async enable(i: number, mode?: 'merge' | 'replace') {
    const api = await this.engine.getApi();
    const user = await api.signIn(accounts[i].email, accounts[i].password);
    const plan = await this.engine.prepareEnable(user);
    await this.engine.finishEnable(plan, mode ?? (plan.local.total === 0 && plan.remote.total > 0 ? 'replace' : 'merge'));
    await this.sync();
    return plan;
  }

  async sync() {
    if (this.offline) return;
    await this.chain;
    await this.engine.syncNow();
    await this.chain;
  }

  /** Realtime 알림이 오면 받는다 (앱과 같은 동작) */
  listen(userId: string) {
    this.unsub = this.api.subscribe(userId, () => void (!this.offline && this.sync()), () => undefined);
  }

  close() {
    this.unsub?.();
  }

  task(title: string) {
    return Object.values(this.db.tasks).find((t) => t.title === title);
  }

  titles() {
    return Object.values(this.db.tasks)
      .filter((t) => !t.deletedAt)
      .map((t) => t.title)
      .sort();
  }
}

async function until(cond: () => boolean, ms: number): Promise<number> {
  const t0 = Date.now();
  while (!cond()) {
    if (Date.now() - t0 > ms) throw new Error(`timeout ${ms}ms`);
    await new Promise((r) => setTimeout(r, 100));
  }
  return Date.now() - t0;
}

describe.skipIf(!live)('실서버 동기화 S1–S7', () => {
  const pc = new Device('pc');
  const phone = new Device('phone');
  const devices = [pc, phone];
  afterAll(() => devices.forEach((d) => d.close()));

  it('두 기기를 계정 A 에 연결', async () => {
    await pc.boot();
    await phone.boot();
    await pc.enable(0);
    await phone.enable(0);
    expect(pc.engine.enabled && phone.engine.enabled).toBe(true);
    const uid = pc.engine.meta.userId!;
    pc.listen(uid);
    phone.listen(uid);
    // Realtime 구독이 붙을 시간
    await new Promise((r) => setTimeout(r, 3000));
  }, 30_000);

  it('S1: 10초 안에 같은 ID 로 한 건만 (양방향)', async () => {
    const a = phone.run((d, now) => R.addTask(d, '샘플 발주', { kind: 'inbox' }, now))!;
    const id = a.puts[0].record.id;
    await phone.sync();
    const ms1 = await until(() => !!pc.db.tasks[id], 10_000);
    expect(pc.titles().filter((x) => x === '샘플 발주')).toHaveLength(1);

    const b = pc.run((d, now) => R.addTask(d, 'PC 에서 추가', { kind: 'inbox' }, now))!;
    await pc.sync();
    const ms2 = await until(() => !!phone.db.tasks[b.puts[0].record.id], 10_000);
    console.log(`S1 delivery: phone→pc ${ms1}ms, pc→phone ${ms2}ms`);
  }, 30_000);

  it('S2: 오프라인 동시 수정 — 마감일과 메모가 모두 남고, 같은 메모는 충돌 사본', async () => {
    const id = pc.task('샘플 발주')!.id;
    // 둘 다 연결을 끊는다: 각자 기기에만 저장
    pc.offline = phone.offline = true;
    phone.run((d, now) => R.updateTask(d, id, { deadline: '2026-12-18' }, now));
    pc.run((d, now) => R.updateTask(d, id, { notes: 'PC 메모' }, now));
    await phone.sync();
    expect(pc.db.tasks[id].deadline).toBeNull();
    pc.offline = phone.offline = false;
    await phone.sync();
    await pc.sync();
    await phone.sync();
    for (const d of devices) {
      expect(d.db.tasks[id].deadline).toBe('2026-12-18');
      expect(d.db.tasks[id].notes).toBe('PC 메모');
    }
    pc.offline = phone.offline = true;
    phone.run((d, now) => R.updateTask(d, id, { notes: '휴대전화 글' }, now));
    await new Promise((r) => setTimeout(r, 50));
    pc.run((d, now) => R.updateTask(d, id, { notes: 'PC 글 (나중)' }, now));
    pc.offline = phone.offline = false;
    await phone.sync();
    await pc.sync();
    await phone.sync();
    for (const d of devices) {
      expect(d.db.tasks[id].notes).toBe('PC 글 (나중)');
      expect(d.db.tasks[id].conflicts?.map((c) => c.text)).toEqual(['휴대전화 글']);
    }
  }, 30_000);

  it('S3: 묶음 재배치와 실행 취소가 다른 기기에 그대로 (마감일 유지)', async () => {
    const id = pc.task('샘플 발주')!.id;
    const wed = fromZoned('2026-12-09', 600, TZ);
    pc.run((d, now) => R.setBlock(d, id, wed, wed + 60 * 60_000, now));
    await pc.sync();
    await phone.sync();
    const thu = fromZoned('2026-12-10', 600, TZ);
    pc.run((d, now) => R.setBlock(d, id, thu, thu + 60 * 60_000, now));
    await pc.sync();
    await phone.sync();
    expect(phone.db.tasks[id].doDate).toBe('2026-12-10');
    expect(phone.db.timeBlocks[id].start).toBe(thu);
    expect(phone.db.tasks[id].deadline).toBe('2026-12-18');
    pc.undo();
    await pc.sync();
    await phone.sync();
    expect(phone.db.tasks[id].doDate).toBe('2026-12-09');
    expect(phone.db.timeBlocks[id].start).toBe(wed);
    expect(phone.db.tasks[id].deadline).toBe('2026-12-18');
  }, 30_000);

  it('S5: 삭제와 제목 수정이 겹치면 양쪽 휴지통에 고친 제목으로', async () => {
    const t = pc.run((d, now) => R.addTask(d, '지울 작업', { kind: 'inbox' }, now))!;
    const id = t.puts[0].record.id;
    await pc.sync();
    await phone.sync();
    pc.offline = phone.offline = true;
    phone.run((d, now) => R.deleteTask(d, id, now));
    pc.run((d, now) => R.updateTask(d, id, { title: '고친 제목' }, now));
    pc.offline = phone.offline = false;
    await phone.sync();
    await pc.sync();
    await phone.sync();
    for (const d of devices) {
      expect(d.db.tasks[id].title).toBe('고친 제목');
      expect(d.db.tasks[id].deletedAt).not.toBeNull();
    }
  }, 30_000);

  it('S6: 꺼져 있던 기기는 이월을 저장하지 않아 다른 기기에서 옮긴 일정을 덮어쓰지 않는다', async () => {
    const mon = fromZoned('2026-12-07', 840, TZ);
    const t = pc.run((d, now) => R.addTask(d, '월요일 작업', { kind: 'inbox' }, now))!;
    const id = t.puts[0].record.id;
    pc.run((d, now) => R.setBlock(d, id, mon, mon + 60 * 60_000, now));
    await pc.sync();
    await phone.sync();
    // 휴대전화가 꺼진 동안 PC 에서 수요일 10:00 로
    phone.offline = true;
    const wed = fromZoned('2026-12-09', 600, TZ);
    pc.run((d, now) => R.setBlock(d, id, wed, wed + 60 * 60_000, now));
    await pc.sync();
    // 화요일에 휴대전화를 오프라인으로 연다: 이월로 보여 주기만 하고 저장하지 않는다
    const tue = todayEntries(phone.db, '2026-12-08').find((e) => e.task.id === id)!;
    expect(tue.carriedDays).toBe(1);
    expect(await phone.store.loadOutbox()).toHaveLength(0);
    // 연결
    phone.offline = false;
    await phone.sync();
    for (const d of devices) {
      expect(d.db.tasks[id].doDate).toBe('2026-12-09');
      expect(d.db.timeBlocks[id].start).toBe(wed);
    }
  }, 30_000);

  it('S4: 작업 3개 기기 + 작업 2개 계정 B 를 합치면 양쪽 5개', async () => {
    const other = new Device('tablet');
    devices.push(other);
    await other.boot();
    await other.enable(1);
    for (const n of ['b1', 'b2']) other.run((d, now) => R.addTask(d, n, { kind: 'inbox' }, now));
    await other.sync();

    const fresh = new Device('laptop');
    devices.push(fresh);
    await fresh.boot();
    for (const n of ['a1', 'a2', 'a3']) fresh.run((d, now) => R.addTask(d, n, { kind: 'inbox' }, now));
    const plan = await fresh.enable(1, 'merge');
    expect(plan.needChoice).toBe(true);
    expect([plan.local.tasks, plan.remote.tasks]).toEqual([3, 2]);
    await other.sync();
    expect(fresh.titles()).toEqual(['a1', 'a2', 'a3', 'b1', 'b2']);
    expect(other.titles()).toEqual(['a1', 'a2', 'a3', 'b1', 'b2']);
  }, 60_000);

  it('S7: 로그아웃 → 다른 계정 → 계정 삭제. 섞이지 않고 서버에 남지 않는다', async () => {
    const aTitles = pc.titles();
    // PC: A 에서 로그아웃(데이터 지움) 후 B 로 로그인
    await pc.engine.signOut(false);
    expect(pc.titles()).toEqual([]);
    await pc.enable(1);
    expect(pc.titles()).toEqual(['a1', 'a2', 'a3', 'b1', 'b2']);
    expect(pc.titles().some((x) => aTitles.includes(x) && !x.match(/^[ab]\d$/))).toBe(false);

    // B 삭제 (앱의 계정 삭제 기능 → 서버 함수)
    await pc.engine.deleteAccount();
    expect(pc.engine.enabled).toBe(false);
    expect(pc.titles()).toEqual(['a1', 'a2', 'a3', 'b1', 'b2']);
    // B 에 연결돼 있던 다른 기기는 다음 동기화에서 로그아웃되고 데이터는 남는다
    const tablet = devices[2];
    await tablet.sync();
    expect(tablet.engine.enabled).toBe(false);
    expect(tablet.titles()).toHaveLength(5);

    // 휴대전화는 여전히 A: B 의 항목이 섞이지 않았다
    await phone.sync();
    expect(phone.titles().some((x) => /^[ab]\d$/.test(x))).toBe(false);
    expect(phone.titles()).toEqual(aTitles);

    // 정리: A 도 앱의 계정 삭제로 지운다
    await phone.engine.deleteAccount();
    expect(phone.engine.enabled).toBe(false);
    expect(phone.titles()).toEqual(aTitles);
  }, 60_000);
});
