/**
 * 동기화 엔진 (명세 6.2). 화면(React)과 분리된 클래스다.
 * - 기기에 먼저 저장하고 보낸다. 실패하면 남겨 두고 다시 보낸다.
 * - 다른 기기의 변경은 Realtime 알림(없으면 8초 간격 확인)으로 받는다. 앱을 열거나 돌아올 때, 네트워크가 돌아올 때도 확인한다.
 * - 웹에서 여러 탭을 열면 한 탭만 서버와 통신한다. 다른 탭도 자기 변경은 대기열에 직접 쌓는다.
 */
import { emptyDb } from '../domain/db';
import { newId } from '../domain/ids';
import type { Db, Millis, Tx } from '../domain/types';
import type { OutboxEntry, Store, SyncMeta, SyncPatch } from '../storage/Store';
import { Hlc } from './clock';
import type { SyncApi, SyncErrorCode, SyncUser } from './apiTypes';
import { SyncError } from './apiTypes';
import { applyOps, applyRemote, dbFromReplicas, liveCounts, mergeLocal, opsForTx, repairTx, type Op, type Replicas } from './model';

export type SyncPhase = 'off' | 'idle' | 'syncing' | 'offline' | 'error' | 'signedOut';

export interface SyncStatus {
  phase: SyncPhase;
  email: string | null;
  lastSyncAt: Millis | null;
  pending: number;
  error: SyncErrorCode | null;
  /** 이 탭이 서버와 통신하는지 (웹 여러 탭) */
  leader: boolean;
}

/** 엔진이 화면 상태를 바꿀 때 쓰는 통로. 화면 반영은 동기적으로, 저장은 순서대로 한다. */
export interface SyncHost {
  getDb(): Db;
  /** 화면에 바로 반영하고 기기 변경과 같은 순서로 저장한다 */
  commitExternal(tx: Tx | null, patch: SyncPatch): Promise<void>;
  replaceAll(db: Db, patch: SyncPatch): Promise<void>;
  /** 보통 변경으로 실행 (정리 규칙) */
  runLocal(make: (db: Db, now: Millis) => Tx | null): void;
  notify(message: 'accountDeleted' | 'signedOut'): void;
}

export interface EnablePlan {
  user: SyncUser;
  local: ReturnType<typeof liveCounts>;
  remote: ReturnType<typeof liveCounts>;
  /** 두 쪽 모두 데이터가 있거나, 다른 계정이 남긴 데이터라 사용자가 골라야 한다 */
  needChoice: boolean;
  /** 남겨 둔 데이터가 다른 계정의 것 */
  otherAccount: boolean;
  reps: Replicas;
  head: number;
}

const PULL_PAGE = 500;
const PUSH_PAGE = 50;
const SNAPSHOT_CHUNK = 500;
const POLL_MS = 8_000;
const SLOW_POLL_MS = 60_000;
const PUSH_DEBOUNCE_MS = 400;

function randomId(n = 10): string {
  const abc = 'abcdefghijklmnopqrstuvwxyz0123456789';
  const bytes = crypto.getRandomValues(new Uint8Array(n));
  return Array.from(bytes, (b) => abc[b % abc.length]).join('');
}

export function newMeta(): SyncMeta {
  return { deviceId: randomId(), userId: null, email: null, cursor: 0, offset: 0, lastSyncAt: null, keptAccountId: null };
}

export class SyncEngine {
  meta: SyncMeta = newMeta();
  private reps: Replicas = {};
  private hlc = new Hlc('x');
  private api: SyncApi | null = null;
  private status: SyncStatus = { phase: 'off', email: null, lastSyncAt: null, pending: 0, error: null, leader: false };
  private listeners = new Set<(s: SyncStatus) => void>();
  private running = false;
  private again = false;
  private live = false;
  private unsubscribe: (() => void) | null = null;
  private timers: ReturnType<typeof setInterval>[] = [];
  private pushTimer: ReturnType<typeof setTimeout> | null = null;
  private retryMs = 0;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private seqCounter = Math.floor(Math.random() * 1000);
  private leader = false;
  private releaseLock: (() => void) | null = null;
  private detach: (() => void) | null = null;
  private starting: Promise<void> | null = null;
  private host!: SyncHost;

  private current: Promise<void> | null = null;

  constructor(
    private store: Store,
    private makeApi: () => Promise<SyncApi>,
    /** 테스트: 탭 잠금·주기 확인·화면 이벤트를 쓰지 않는다 */
    private opts: { browser?: boolean } = { browser: true },
  ) {}

  attach(host: SyncHost) {
    this.host = host;
  }

  // ───────── 상태 ─────────

  get enabled(): boolean {
    return !!this.meta.userId;
  }

  getStatus(): SyncStatus {
    return this.status;
  }

  subscribe(fn: (s: SyncStatus) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private set(patch: Partial<SyncStatus>) {
    this.status = { ...this.status, ...patch, email: this.meta.email, lastSyncAt: this.meta.lastSyncAt, leader: this.leader };
    for (const fn of this.listeners) fn(this.status);
  }

  private async refreshPending() {
    this.set({ pending: await this.store.pendingChangeCount() });
  }

  // ───────── 시작 ─────────

  /** 저장된 동기화 상태를 읽는다 (네트워크 없음). 화면을 그리기 전에 불러 첫 변경부터 대기열에 넣는다. */
  async load(): Promise<void> {
    const data = await this.store.loadSync();
    if (data.meta) this.meta = data.meta;
    else {
      this.meta = newMeta();
      await this.store.commit(null, { meta: this.meta });
    }
    this.reps = data.replicas;
    this.hlc = new Hlc(`${this.meta.deviceId}.${randomId(3)}`, this.meta.offset);
    await this.refreshPending();
    this.set({ phase: this.enabled ? 'idle' : 'off' });
  }

  /** 켜져 있으면 서버와 통신을 시작한다. 꺼져 있으면 서버 코드를 불러오지 않는다 (S9). */
  async activate(): Promise<void> {
    if (this.enabled) await this.start();
  }

  /** 다른 탭이 저장한 내용을 다시 읽는다 */
  async reload(): Promise<void> {
    const data = await this.store.loadSync();
    const wasEnabled = this.enabled;
    if (data.meta) this.meta = data.meta;
    this.reps = data.replicas;
    if (wasEnabled !== this.enabled) {
      if (this.enabled) await this.start();
      else this.stop('off');
    }
    await this.refreshPending();
  }

  private async ensureApi(): Promise<SyncApi> {
    if (!this.api) this.api = await this.makeApi();
    return this.api;
  }

  private start(): Promise<void> {
    if (!this.starting) {
      this.starting = this.doStart().finally(() => {
        this.starting = null;
      });
    }
    return this.starting;
  }

  private async doStart() {
    if (this.detach) return;
    await this.ensureApi();
    if (this.detach) return;
    if (!this.opts.browser) {
      this.detach = () => undefined;
      this.leader = true;
      return;
    }
    const onWake = () => {
      if (document.visibilityState === 'visible') this.kick();
    };
    const onOnline = () => this.kick();
    document.addEventListener('visibilitychange', onWake);
    window.addEventListener('focus', onWake);
    window.addEventListener('online', onOnline);
    this.detach = () => {
      document.removeEventListener('visibilitychange', onWake);
      window.removeEventListener('focus', onWake);
      window.removeEventListener('online', onOnline);
    };
    this.timers.push(
      setInterval(() => {
        if (document.visibilityState !== 'visible') return;
        if (!this.live) this.kick();
      }, POLL_MS),
      setInterval(() => this.kick(), SLOW_POLL_MS),
    );
    await this.acquireLeadership();
  }

  /** 웹 여러 탭: 잠금을 가진 탭 하나만 서버와 통신한다 */
  private async acquireLeadership() {
    const locks = (navigator as Navigator & { locks?: LockManager }).locks;
    const become = () => {
      this.leader = true;
      this.set({});
      if (this.meta.userId) this.subscribeRealtime(this.meta.userId);
      this.kick();
    };
    if (!locks) {
      become();
      return;
    }
    void locks.request('creativetodo-sync', () => {
      if (!this.enabled) return undefined;
      become();
      return new Promise<void>((resolve) => {
        this.releaseLock = () => {
          this.leader = false;
          resolve();
        };
      });
    });
  }

  private subscribeRealtime(userId: string) {
    this.unsubscribe?.();
    this.unsubscribe = this.api!.subscribe(
      userId,
      () => this.kick(),
      (live) => {
        this.live = live;
      },
    );
  }

  private stop(phase: SyncPhase) {
    this.unsubscribe?.();
    this.unsubscribe = null;
    this.live = false;
    for (const t of this.timers) clearInterval(t);
    this.timers = [];
    if (this.pushTimer) clearTimeout(this.pushTimer);
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.pushTimer = this.retryTimer = null;
    this.detach?.();
    this.detach = null;
    this.releaseLock?.();
    this.releaseLock = null;
    this.leader = false;
    this.set({ phase, error: null });
  }

  // ───────── 기기 변경 ─────────

  /**
   * 기기에서 저장할 트랜잭션을 동기화 변경으로 바꾼다 (화면 반영과 같은 순간에 호출).
   * 동기화가 꺼져 있으면 undefined.
   */
  capture(before: Db, after: Db, tx: Tx): SyncPatch | undefined {
    if (!this.enabled) return undefined;
    const ops = opsForTx(before, after, tx, this.reps, this.hlc.now());
    if (ops.length === 0) return {};
    const { reps, touched } = applyOps(this.reps, ops);
    this.reps = reps;
    const entry: OutboxEntry = { seq: this.nextSeq(), txId: tx.id, ops };
    return { replicas: [...touched].map((k) => reps[k]), outboxAdd: [entry] };
  }

  private nextSeq(): number {
    this.seqCounter = (this.seqCounter + 1) % 1000;
    return Date.now() * 1000 + this.seqCounter;
  }

  /** 기기 변경을 저장한 뒤 호출: 잠시 모아서 보낸다 */
  afterLocalCommit() {
    if (!this.enabled) return;
    void this.refreshPending();
    if (!this.leader) return;
    if (this.pushTimer) clearTimeout(this.pushTimer);
    this.pushTimer = setTimeout(() => {
      this.pushTimer = null;
      this.kick();
    }, PUSH_DEBOUNCE_MS);
  }

  // ───────── 주고받기 ─────────

  /** 지금 동기화 */
  kick() {
    if (!this.enabled || !this.leader) return;
    if (this.running) {
      this.again = true;
      return;
    }
    this.current = this.cycle();
  }

  /** 지금 동기화하고 끝날 때까지 기다린다 */
  async syncNow(): Promise<void> {
    this.kick();
    while (this.current) {
      const c = this.current;
      await c;
      if (this.current === c) this.current = null;
    }
  }

  private async cycle() {
    this.running = true;
    this.set({ phase: 'syncing' });
    try {
      do {
        this.again = false;
        await this.push();
        await this.pull();
        await this.push();
      } while (this.again && this.enabled);
      if (!this.enabled) return;
      this.retryMs = 0;
      this.meta = { ...this.meta, lastSyncAt: Date.now() };
      await this.host.commitExternal(null, { meta: this.meta });
      await this.refreshPending();
      this.set({ phase: 'idle', error: null });
    } catch (e) {
      await this.onError(e);
    } finally {
      this.running = false;
    }
  }

  private async onError(e: unknown) {
    const code = e instanceof SyncError ? e.code : 'other';
    if (code !== 'network' && code !== 'auth') console.warn('sync failed', e);
    if (code === 'auth') {
      const state = await this.api!.checkUser().catch(() => 'offline' as const);
      if (state === 'deleted') {
        await this.signOutLocal(true, this.meta.userId);
        this.host.notify('accountDeleted');
        return;
      }
      if (state === 'signedOut') {
        this.stop('signedOut');
        this.host.notify('signedOut');
        return;
      }
    }
    // 작업은 막지 않고 조용히 표시한 뒤 다시 시도한다
    this.set({ phase: code === 'network' ? 'offline' : 'error', error: code });
    this.retryMs = Math.min(this.retryMs ? this.retryMs * 2 : 5_000, 120_000);
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      this.kick();
    }, this.retryMs);
  }

  private async push() {
    const api = this.api!;
    for (;;) {
      const outbox = (await this.store.loadOutbox()).sort((a, b) => a.seq - b.seq);
      if (outbox.length === 0) return;
      const page = outbox.slice(0, PUSH_PAGE);
      const t0 = Date.now();
      const res = await api.push(
        this.meta.deviceId,
        page.map((o) => ({ tx_id: o.txId, ops: o.ops })),
      );
      this.observeServerTime(res.now, t0);
      await this.host.commitExternal(null, { outboxRemove: page.map((o) => o.seq), meta: this.meta });
      if (outbox.length <= PUSH_PAGE) return;
    }
  }

  private async pull() {
    const api = this.api!;
    let pulled = false;
    for (;;) {
      const t0 = Date.now();
      const res = await api.pull(this.meta.cursor, PULL_PAGE);
      this.observeServerTime(res.now, t0);
      if (res.txs.length === 0) break;
      pulled = true;
      // 이 기기가 보낸 묶음도 그대로 받는다: 이미 반영한 변경은 무시되므로(멱등) 결과가 같고,
      // 자동 백업으로 복원한 다른 기기가 같은 기기 ID 를 가져도 그 기기의 변경을 놓치지 않는다.
      // 계산과 화면 반영을 한 번에 해서 그 사이에 기기 변경이 끼어들지 않게 한다
      const r = applyRemote(this.host.getDb(), this.reps, res.txs, Date.now());
      this.hlc.observe(r.maxClock);
      this.reps = r.reps;
      this.meta = { ...this.meta, cursor: res.txs[res.txs.length - 1].seq };
      await this.host.commitExternal(r.tx, { replicas: [...r.touched].map((k) => r.reps[k]), meta: this.meta });
      if (res.txs.length < PULL_PAGE) break;
    }
    if (pulled) this.host.runLocal((d, now) => repairTx(d, now));
  }

  private observeServerTime(serverNow: number, t0: number) {
    const mid = (t0 + Date.now()) / 2;
    const offset = Math.round(serverNow - mid);
    // 왕복 시간 오차보다 작게 흔들리면 무시한다
    if (Math.abs(offset - this.meta.offset) > 500) {
      this.meta = { ...this.meta, offset };
      this.hlc.offset = offset;
    }
  }

  // ───────── 로그인과 켜기 (명세 6.1) ─────────

  /** 로그인 화면에서 쓴다. 이때 처음으로 서버 코드를 불러온다. */
  getApi(): Promise<SyncApi> {
    return this.ensureApi();
  }

  /** 계정 데이터를 모두 받아 개수를 세고, 골라야 하는지 알려 준다 */
  async prepareEnable(user: SyncUser): Promise<EnablePlan> {
    const api = await this.ensureApi();
    let reps: Replicas = {};
    let since = 0;
    for (;;) {
      const res = await api.pull(since, 1000);
      if (res.txs.length === 0) break;
      reps = applyOps(
        reps,
        res.txs.flatMap((t) => t.ops),
      ).reps;
      since = res.txs[res.txs.length - 1].seq;
      if (res.txs.length < 1000) break;
    }
    const db = this.host.getDb();
    const local = liveCounts(db);
    const remote = liveCounts(dbFromReplicas(reps, db, Date.now()));
    const otherAccount = !!this.meta.keptAccountId && this.meta.keptAccountId !== user.id;
    const localHas = local.total > 0;
    const remoteHas = remote.total > 0;
    // 받은 마지막 순번부터 이어 받는다 (그 사이 새 묶음은 다음 동기화에서 받는다)
    return { user, local, remote, reps, head: since, otherAccount, needChoice: localHas && (remoteHas || otherAccount) };
  }

  /** 켜기: 합치기(기본) 또는 계정 데이터로 바꾸기. 백업은 화면에서 먼저 저장한다. */
  async finishEnable(plan: EnablePlan, mode: 'merge' | 'replace'): Promise<void> {
    const now = Date.now();
    this.meta = {
      ...this.meta,
      userId: plan.user.id,
      email: plan.user.email,
      cursor: plan.head,
      lastSyncAt: null,
      keptAccountId: null,
    };
    this.hlc = new Hlc(`${this.meta.deviceId}.${randomId(3)}`, this.meta.offset);
    const db = this.host.getDb();
    if (mode === 'replace') {
      this.reps = plan.reps;
      const next = dbFromReplicas(plan.reps, db, now);
      await this.host.replaceAll(next, { reset: true, meta: this.meta, replicas: Object.values(plan.reps) });
    } else {
      const m = mergeLocal(db, plan.reps, this.meta.deviceId, now);
      this.reps = m.reps;
      const outboxAdd: OutboxEntry[] = [];
      for (let i = 0; i < m.ops.length; i += SNAPSHOT_CHUNK) {
        outboxAdd.push({ seq: this.nextSeq(), txId: `merge-${newId()}`, ops: m.ops.slice(i, i + SNAPSHOT_CHUNK) as Op[] });
      }
      await this.host.commitExternal(m.tx, { reset: true, meta: this.meta, replicas: Object.values(m.reps), outboxAdd });
    }
    this.host.runLocal((d, at) => repairTx(d, at));
    this.set({ phase: 'idle', error: null });
    await this.start();
    this.kick();
  }

  /**
   * 로그아웃 (명세 6.1). keep=true 면 기기 데이터를 남긴다. 다른 계정으로 로그인하면 자동으로 합치지 않고 다시 묻는다.
   */
  async signOut(keep: boolean): Promise<void> {
    await this.signOutLocal(keep, this.meta.userId);
  }

  private async signOutLocal(keep: boolean, keptAccountId: string | null) {
    this.stop('off');
    this.meta = { ...this.meta, userId: null, email: null, cursor: 0, lastSyncAt: null, keptAccountId: keep ? keptAccountId : null };
    this.reps = {};
    if (keep) await this.host.commitExternal(null, { reset: true, meta: this.meta });
    else await this.host.replaceAll(emptyDb(this.host.getDb().settings.timeZone), { reset: true, meta: this.meta });
    await this.api?.signOut();
    await this.refreshPending();
    this.set({ phase: 'off' });
  }

  /** 계정 삭제: 서버 계정과 데이터를 지우고 이 기기는 데이터를 남긴 채 로그아웃한다 */
  async deleteAccount(): Promise<void> {
    const api = await this.ensureApi();
    await api.deleteAccount();
    await this.signOutLocal(true, this.meta.userId);
  }

  /** 세션이 끊긴 뒤 같은 계정으로 다시 로그인 */
  async resume(user: SyncUser): Promise<'ok' | 'otherAccount'> {
    if (user.id !== this.meta.userId) return 'otherAccount';
    this.set({ phase: 'idle', error: null });
    await this.start();
    this.kick();
    return 'ok';
  }
}
