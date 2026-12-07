import { openDB, type IDBPDatabase, type IDBPTransaction } from 'idb';
import { DATA_SCHEMA_VERSION } from '../config/app';
import { emptyDb } from '../domain/db';
import { migrateRecords } from '../domain/migrate';
import type { Db, Millis, Settings, Tx } from '../domain/types';
import { ENTITY_NAMES } from '../domain/types';
import type { Replica, Replicas } from '../sync/model';
import type { OutboxEntry, Store, SyncData, SyncMeta, SyncPatch } from './Store';
import { changesOf } from './Store';

const DB_NAME = 'creativetodo';
type IdbTx = IDBPTransaction<unknown, string[], 'readwrite'>;
const IDB_VERSION = 3;
const STORES = [...ENTITY_NAMES, 'tombstones', 'meta', 'changes', 'syncReplicas', 'syncOutbox'] as const;

/** 웹: IndexedDB */
export class IdbStore implements Store {
  readonly kind = 'indexeddb' as const;
  private dbp: Promise<IDBPDatabase> | null = null;

  constructor(private name = DB_NAME) {}

  private open(): Promise<IDBPDatabase> {
    if (!this.dbp) {
      this.dbp = openDB(this.name, IDB_VERSION, {
        upgrade(db, oldVersion) {
          if (oldVersion < 1) {
            for (const e of ['tasks', 'projects', 'areas', 'sections']) db.createObjectStore(e, { keyPath: 'id' });
            db.createObjectStore('tombstones', { keyPath: 'id' });
            db.createObjectStore('meta');
            db.createObjectStore('changes', { keyPath: 'seq', autoIncrement: true });
          }
          if (oldVersion < 2) {
            db.createObjectStore('timeBlocks', { keyPath: 'id' });
            db.createObjectStore('events', { keyPath: 'id' });
          }
          if (oldVersion < 3) {
            db.createObjectStore('syncReplicas', { keyPath: 'k' });
            db.createObjectStore('syncOutbox', { keyPath: 'seq' });
          }
          // IndexedDB 구조가 바뀌면 여기에 `if (oldVersion < 4) {...}` 를 추가한다.
        },
        blocking: () => {
          // 다른 탭이 새 버전을 열려고 하면 연결을 닫아 업그레이드를 막지 않는다.
          // 이 탭은 이전 코드이므로 새로고침해 새 버전으로 다시 연다.
          void this.dbp?.then((db) => db.close());
          this.dbp = null;
          if (typeof window !== 'undefined') window.location.reload();
        },
        blocked() {
          console.warn('IndexedDB upgrade is waiting for another tab to close');
        },
      });
    }
    return this.dbp;
  }

  async load(): Promise<Db> {
    const idb = await this.open();
    const tx = idb.transaction([...STORES], 'readonly');
    const out = emptyDb();
    const raw: Record<string, unknown[]> = {};
    for (const e of ENTITY_NAMES) raw[e] = await tx.objectStore(e).getAll();
    raw.tombstones = await tx.objectStore('tombstones').getAll();
    const settings = (await tx.objectStore('meta').get('settings')) as Settings | undefined;
    const version = ((await tx.objectStore('meta').get('schemaVersion')) as number | undefined) ?? DATA_SCHEMA_VERSION;
    await tx.done;
    const data = version < DATA_SCHEMA_VERSION ? migrateRecords({ ...raw, settings }, version) : { ...raw, settings };
    for (const e of ENTITY_NAMES) for (const r of (data[e] as { id: string }[]) ?? []) (out[e] as Record<string, unknown>)[r.id] = r;
    for (const t of (data.tombstones as { id: string }[]) ?? []) (out.tombstones as Record<string, unknown>)[t.id] = t;
    if (data.settings) out.settings = data.settings as Settings;
    if (version < DATA_SCHEMA_VERSION) await this.replaceAll(out, 'migration', Date.now());
    return out;
  }

  /** 동기화 변경을 같은 트랜잭션에 넣는다. reset 은 다른 쓰기보다 먼저 요청해야 한다. */
  private syncOps(tx: IdbTx, p: SyncPatch | undefined, ops: Promise<unknown>[]) {
    if (!p) return;
    if (p.reset) {
      ops.push(tx.objectStore('syncReplicas').clear());
      ops.push(tx.objectStore('syncOutbox').clear());
      ops.push(tx.objectStore('changes').clear());
    }
    if (p.meta) ops.push(tx.objectStore('meta').put(p.meta, 'sync'));
    for (const r of p.replicas ?? []) ops.push(tx.objectStore('syncReplicas').put(r));
    for (const seq of p.outboxRemove ?? []) ops.push(tx.objectStore('syncOutbox').delete(seq));
    for (const o of p.outboxAdd ?? []) ops.push(tx.objectStore('syncOutbox').put(o));
  }

  async commit(t: Tx | null, sync?: SyncPatch): Promise<void> {
    const idb = await this.open();
    const tx = idb.transaction([...STORES], 'readwrite');
    const ops: Promise<unknown>[] = [];
    this.syncOps(tx, sync?.reset ? { reset: true } : undefined, ops);
    if (t) {
      for (const p of t.puts) {
        ops.push(tx.objectStore(p.entity).put(p.record));
        ops.push(tx.objectStore('tombstones').delete(p.record.id));
      }
      for (const r of t.removes) ops.push(tx.objectStore(r.entity).delete(r.id));
      for (const tb of t.tombstones) ops.push(tx.objectStore('tombstones').put(tb));
      if (t.settings) ops.push(tx.objectStore('meta').put(t.settings, 'settings'));
      ops.push(tx.objectStore('meta').put(DATA_SCHEMA_VERSION, 'schemaVersion'));
      if (!sync) for (const c of changesOf(t)) ops.push(tx.objectStore('changes').add(c));
    }
    this.syncOps(tx, sync ? { ...sync, reset: false } : undefined, ops);
    await Promise.all([...ops, tx.done]);
  }

  async replaceAll(db: Db, txId: string, at: Millis, sync?: SyncPatch): Promise<void> {
    const idb = await this.open();
    const tx = idb.transaction([...STORES], 'readwrite');
    const ops: Promise<unknown>[] = [];
    for (const e of ENTITY_NAMES) {
      ops.push(tx.objectStore(e).clear());
      for (const r of Object.values(db[e])) ops.push(tx.objectStore(e).put(r));
    }
    ops.push(tx.objectStore('tombstones').clear());
    for (const t of Object.values(db.tombstones)) ops.push(tx.objectStore('tombstones').put(t));
    ops.push(tx.objectStore('meta').put(db.settings, 'settings'));
    ops.push(tx.objectStore('meta').put(DATA_SCHEMA_VERSION, 'schemaVersion'));
    if (sync) this.syncOps(tx, sync, ops);
    else ops.push(tx.objectStore('changes').add({ txId, at, entity: 'all', id: '*', op: 'replaceAll' }));
    await Promise.all([...ops, tx.done]);
  }

  async pendingChangeCount(): Promise<number> {
    const idb = await this.open();
    return (await idb.count('changes')) + (await idb.count('syncOutbox'));
  }

  async loadSync(): Promise<SyncData> {
    const idb = await this.open();
    const tx = idb.transaction(['meta', 'syncReplicas', 'syncOutbox'], 'readonly');
    const meta = ((await tx.objectStore('meta').get('sync')) as SyncMeta | undefined) ?? null;
    const list = (await tx.objectStore('syncReplicas').getAll()) as Replica[];
    const outbox = (await tx.objectStore('syncOutbox').getAll()) as OutboxEntry[];
    await tx.done;
    const replicas: Replicas = {};
    for (const r of list) replicas[r.k] = r;
    return { meta, replicas, outbox };
  }

  async loadOutbox(): Promise<OutboxEntry[]> {
    const idb = await this.open();
    return (await idb.getAll('syncOutbox')) as OutboxEntry[];
  }
}
