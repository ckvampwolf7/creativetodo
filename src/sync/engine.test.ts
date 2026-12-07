import { describe, expect, it } from 'vitest';
import { applyTx, emptyDb, isEmptyTx } from '../domain/db';
import * as R from '../domain/rules';
import type { Db, Millis, Tx } from '../domain/types';
import { MemoryStore } from '../storage/memoryStore';
import type { SyncPatch } from '../storage/Store';
import type { PullResult, SyncApi, SyncUser } from './apiTypes';
import { SyncError } from './apiTypes';
import { SyncEngine } from './engine';
import type { Op } from './model';

/** 서버 흉내: 계정별 기록, 본인 기록만 읽고 쓴다 (RLS 와 같은 규칙) */
class FakeBackend {
  users = new Map<string, { id: string; password: string }>();
  logs = new Map<string, { seq: number; tx_id: string; device_id: string; ops: Op[] }[]>();
  calls = 0;
  addUser(email: string, password: string) {
    const id = `u-${this.users.size + 1}`;
    this.users.set(email, { id, password });
    return id;
  }
  client(): SyncApi & { user: SyncUser | null } {
    const be = this;
    const c = {
      user: null as SyncUser | null,
      async currentUser() {
        return c.user;
      },
      async checkUser() {
        if (!c.user) return 'signedOut' as const;
        return [...be.users.values()].some((u) => u.id === c.user!.id) ? ('ok' as const) : ('deleted' as const);
      },
      async signIn(email: string, password: string) {
        be.calls++;
        const u = be.users.get(email);
        if (!u || u.password !== password) throw new SyncError('invalid_credentials');
        c.user = { id: u.id, email };
        return c.user;
      },
      async signUp() {
        return null;
      },
      async verifySignup(): Promise<SyncUser> {
        throw new SyncError('bad_code');
      },
      async sendReset() {},
      async verifyReset(): Promise<SyncUser> {
        throw new SyncError('bad_code');
      },
      async signOut() {
        c.user = null;
      },
      async deleteAccount() {
        const uid = c.user!.id;
        for (const [k, v] of be.users) if (v.id === uid) be.users.delete(k);
        be.logs.delete(uid);
        c.user = null;
      },
      async push(device: string, txs: { tx_id: string; ops: Op[] }[]) {
        be.calls++;
        if (!c.user || ![...be.users.values()].some((u) => u.id === c.user!.id)) throw new SyncError('auth');
        const log = be.logs.get(c.user.id) ?? [];
        be.logs.set(c.user.id, log);
        for (const t of txs) if (!log.some((r) => r.tx_id === t.tx_id)) log.push({ seq: log.length + 1, tx_id: t.tx_id, device_id: device, ops: structuredClone(t.ops) });
        return { head: log.length, now: Date.now() };
      },
      async pull(since: number, limit: number): Promise<PullResult> {
        be.calls++;
        if (!c.user || ![...be.users.values()].some((u) => u.id === c.user!.id)) throw new SyncError('auth');
        const log = be.logs.get(c.user.id) ?? [];
        return { now: Date.now(), head: log.length, txs: structuredClone(log.filter((r) => r.seq > since).slice(0, limit)) };
      },
      subscribe() {
        return () => undefined;
      },
    };
    return c;
  }
}

/** AppState 와 같은 방식으로 화면 상태와 저장 대기열을 흉내 낸다 */
class Device {
  db: Db;
  store: MemoryStore;
  engine: SyncEngine;
  api: ReturnType<FakeBackend['client']>;
  apiLoaded = false;
  private chain: Promise<void> = Promise.resolve();

  constructor(be: FakeBackend, db: Db = emptyDb('Asia/Seoul')) {
    this.db = db;
    this.store = new MemoryStore(db);
    this.api = be.client();
    this.engine = new SyncEngine(
      this.store,
      async () => {
        this.apiLoaded = true;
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
    const patch: SyncPatch | undefined = this.engine.capture(before, this.db, tx);
    void this.save(() => this.store.commit(tx, patch));
    return tx;
  }

  async idle() {
    await this.chain;
  }

  async signInAndEnable(email: string, password: string, mode?: 'merge' | 'replace') {
    const api = await this.engine.getApi();
    const user = await api.signIn(email, password);
    const plan = await this.engine.prepareEnable(user);
    await this.engine.finishEnable(plan, mode ?? (plan.local.total === 0 && plan.remote.total > 0 ? 'replace' : 'merge'));
    await this.idle();
    await this.engine.syncNow();
    await this.idle();
    return plan;
  }

  async sync() {
    await this.idle();
    await this.engine.syncNow();
    await this.idle();
  }

  titles() {
    return Object.values(this.db.tasks)
      .filter((t) => !t.deletedAt)
      .map((t) => t.title)
      .sort();
  }
}

async function boot(d: Device) {
  await d.engine.load();
  await d.engine.activate();
}

describe('동기화 엔진', () => {
  it('S9: 로그인하지 않으면 서버 코드를 불러오지 않고 아무것도 보내지 않는다', async () => {
    const be = new FakeBackend();
    const d = new Device(be);
    await boot(d);
    d.run((db, now) => R.addTask(db, '빠른 추가', { kind: 'today', today: '2026-12-09' }, now));
    d.engine.kick();
    await d.sync();
    expect(d.apiLoaded).toBe(false);
    expect(be.calls).toBe(0);
    expect(d.engine.getStatus().phase).toBe('off');
    expect(await d.store.loadOutbox()).toHaveLength(0);
  });

  it('S1: 다른 기기에 같은 ID 로 나온다 (기기에 먼저 저장하고 보낸다)', async () => {
    const be = new FakeBackend();
    be.addUser('a@x.test', 'pw-123456');
    const pc = new Device(be);
    const phone = new Device(be);
    await boot(pc);
    await boot(phone);
    await pc.signInAndEnable('a@x.test', 'pw-123456');
    await phone.signInAndEnable('a@x.test', 'pw-123456');
    const tx = pc.run((db, now) => R.addTask(db, '견적 요청', { kind: 'inbox' }, now))!;
    await pc.idle();
    expect(await pc.store.pendingChangeCount()).toBe(1);
    await pc.sync();
    expect(await pc.store.pendingChangeCount()).toBe(0);
    await phone.sync();
    const id = tx.puts[0].record.id;
    expect(phone.db.tasks[id]?.title).toBe('견적 요청');
    expect(pc.engine.getStatus().lastSyncAt).not.toBeNull();
  });

  it('보내기에 실패하면 남겨 두고 다음에 다시 보낸다', async () => {
    const be = new FakeBackend();
    be.addUser('a@x.test', 'pw-123456');
    const pc = new Device(be);
    await boot(pc);
    await pc.signInAndEnable('a@x.test', 'pw-123456');
    const push = pc.api.push;
    pc.api.push = async () => {
      throw new SyncError('network');
    };
    pc.run((db, now) => R.addTask(db, 'x', { kind: 'inbox' }, now));
    await pc.sync();
    expect(pc.engine.getStatus().phase).toBe('offline');
    expect(await pc.store.pendingChangeCount()).toBe(1);
    pc.api.push = push;
    await pc.sync();
    expect(await pc.store.pendingChangeCount()).toBe(0);
    expect(be.logs.get('u-1')!.at(-1)!.ops.some((o) => o.g === 'title')).toBe(true);
  });

  it('S4: 작업 3개 기기가 2개 계정과 합치면 양쪽 5개', async () => {
    const be = new FakeBackend();
    be.addUser('a@x.test', 'pw-123456');
    const other = new Device(be);
    await boot(other);
    await other.signInAndEnable('a@x.test', 'pw-123456');
    for (const n of ['b1', 'b2']) other.run((db, now) => R.addTask(db, n, { kind: 'inbox' }, now));
    await other.sync();

    const dev = new Device(be);
    await boot(dev);
    for (const n of ['a1', 'a2', 'a3']) dev.run((db, now) => R.addTask(db, n, { kind: 'inbox' }, now));
    await dev.idle();
    const plan = await dev.signInAndEnable('a@x.test', 'pw-123456', 'merge');
    expect(plan.needChoice).toBe(true);
    expect(plan.local.tasks).toBe(3);
    expect(plan.remote.tasks).toBe(2);
    await other.sync();
    expect(dev.titles()).toEqual(['a1', 'a2', 'a3', 'b1', 'b2']);
    expect(other.titles()).toEqual(['a1', 'a2', 'a3', 'b1', 'b2']);
    // 다시 열어도 같다 (저장소에 함께 저장됨)
    expect(Object.keys((await dev.store.load()).tasks)).toHaveLength(5);
  });

  it('계정 데이터로 바꾸기', async () => {
    const be = new FakeBackend();
    be.addUser('a@x.test', 'pw-123456');
    const other = new Device(be);
    await boot(other);
    await other.signInAndEnable('a@x.test', 'pw-123456');
    other.run((db, now) => R.addTask(db, '계정', { kind: 'inbox' }, now));
    await other.sync();
    const dev = new Device(be);
    await boot(dev);
    dev.run((db, now) => R.addTask(db, '기기', { kind: 'inbox' }, now));
    await dev.signInAndEnable('a@x.test', 'pw-123456', 'replace');
    await other.sync();
    expect(dev.titles()).toEqual(['계정']);
    expect(other.titles()).toEqual(['계정']);
  });

  it('S7: 로그아웃 → 다른 계정 → 계정 삭제. 데이터가 섞이지 않는다', async () => {
    const be = new FakeBackend();
    be.addUser('a@x.test', 'pw-123456');
    be.addUser('b@x.test', 'pw-123456');
    const dev = new Device(be);
    await boot(dev);
    await dev.signInAndEnable('a@x.test', 'pw-123456');
    dev.run((db, now) => R.addTask(db, 'A 의 작업', { kind: 'inbox' }, now));
    await dev.sync();

    // 로그아웃: 데이터를 지운다
    await dev.engine.signOut(false);
    await dev.idle();
    expect(dev.titles()).toEqual([]);
    expect(dev.engine.enabled).toBe(false);

    // B 로 로그인: A 의 데이터는 보이지 않는다
    await dev.signInAndEnable('b@x.test', 'pw-123456');
    expect(dev.titles()).toEqual([]);
    dev.run((db, now) => R.addTask(db, 'B 의 작업', { kind: 'inbox' }, now));
    await dev.sync();
    expect(be.logs.get('u-1')!.flatMap((r) => r.ops).some((o) => JSON.stringify(o.v).includes('B 의 작업'))).toBe(false);

    // B 삭제: 서버 데이터는 사라지고 기기 데이터는 남는다
    await dev.engine.deleteAccount();
    await dev.idle();
    expect(be.logs.has('u-2')).toBe(false);
    expect(dev.titles()).toEqual(['B 의 작업']);
    expect(dev.engine.enabled).toBe(false);

    // A 로 다시 로그인: B 가 남긴 데이터라 자동으로 합치지 않고 묻는다
    const api = await dev.engine.getApi();
    const plan = await dev.engine.prepareEnable(await api.signIn('a@x.test', 'pw-123456'));
    expect(plan.otherAccount).toBe(true);
    expect(plan.needChoice).toBe(true);
    await dev.engine.finishEnable(plan, 'replace');
    await dev.sync();
    expect(dev.titles()).toEqual(['A 의 작업']);
  });

  it('로그아웃하며 데이터를 남기면 같은 계정에는 묻지 않고 합친다', async () => {
    const be = new FakeBackend();
    be.addUser('a@x.test', 'pw-123456');
    const dev = new Device(be);
    await boot(dev);
    await dev.signInAndEnable('a@x.test', 'pw-123456');
    dev.run((db, now) => R.addTask(db, '하나', { kind: 'inbox' }, now));
    await dev.sync();
    await dev.engine.signOut(true);
    await dev.idle();
    expect(dev.titles()).toEqual(['하나']);
    const api = await dev.engine.getApi();
    const plan = await dev.engine.prepareEnable(await api.signIn('a@x.test', 'pw-123456'));
    expect(plan.otherAccount).toBe(false);
    await dev.engine.finishEnable(plan, 'merge');
    await dev.sync();
    expect(dev.titles()).toEqual(['하나']);
  });

  it('다른 기기에서 계정을 지우면 이 기기는 데이터를 남기고 로그아웃된다', async () => {
    const be = new FakeBackend();
    be.addUser('a@x.test', 'pw-123456');
    const pc = new Device(be);
    const phone = new Device(be);
    await boot(pc);
    await boot(phone);
    await pc.signInAndEnable('a@x.test', 'pw-123456');
    await phone.signInAndEnable('a@x.test', 'pw-123456');
    pc.run((db, now) => R.addTask(db, '남는다', { kind: 'inbox' }, now));
    await pc.sync();
    await phone.sync();
    await pc.engine.deleteAccount();
    phone.run((db, now) => R.addTask(db, '오프라인 추가', { kind: 'inbox' }, now));
    await phone.sync();
    expect(phone.engine.enabled).toBe(false);
    expect(phone.titles()).toEqual(['남는다', '오프라인 추가']);
  });

  it('다시 열면 저장된 동기화 상태로 이어서 받는다', async () => {
    const be = new FakeBackend();
    be.addUser('a@x.test', 'pw-123456');
    const pc = new Device(be);
    const phone = new Device(be);
    await boot(pc);
    await boot(phone);
    await pc.signInAndEnable('a@x.test', 'pw-123456');
    await phone.signInAndEnable('a@x.test', 'pw-123456');
    pc.run((db, now) => R.addTask(db, '1', { kind: 'inbox' }, now));
    await pc.sync();
    await phone.sync();
    // 폰 앱을 다시 연다: 같은 저장소에서 새 엔진
    const store = phone.store;
    const reopened = new Device(be, await store.load());
    reopened.store = store;
    reopened.api.user = phone.api.user;
    reopened.engine = new SyncEngine(store, async () => reopened.api, { browser: false });
    reopened.engine.attach({
      getDb: () => reopened.db,
      commitExternal: async (tx, patch) => {
        if (tx) reopened.db = applyTx(reopened.db, tx);
        await store.commit(tx, patch);
      },
      replaceAll: async () => undefined,
      runLocal: (make) => void reopened.run(make),
      notify: () => undefined,
    });
    await reopened.engine.load();
    await reopened.engine.activate();
    expect(reopened.engine.enabled).toBe(true);
    pc.run((db, now) => R.addTask(db, '2', { kind: 'inbox' }, now));
    await pc.sync();
    await reopened.engine.syncNow();
    expect(reopened.titles()).toEqual(['1', '2']);
    // 이미 받은 묶음을 다시 받지 않는다
    expect(store.meta!.cursor).toBe(be.logs.get('u-1')!.length);
  });
});
