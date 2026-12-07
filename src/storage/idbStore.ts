import { openDB, type IDBPDatabase } from 'idb';
import { DATA_SCHEMA_VERSION } from '../config/app';
import { emptyDb } from '../domain/db';
import { migrateRecords } from '../domain/migrate';
import type { Db, Millis, Settings, Tx } from '../domain/types';
import { ENTITY_NAMES } from '../domain/types';
import type { Store } from './Store';
import { changesOf } from './Store';

const DB_NAME = 'creativetodo';
const IDB_VERSION = 2;
const STORES = [...ENTITY_NAMES, 'tombstones', 'meta', 'changes'] as const;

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
          // IndexedDB 구조가 바뀌면 여기에 `if (oldVersion < 3) {...}` 를 추가한다.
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

  async commit(t: Tx): Promise<void> {
    const idb = await this.open();
    const tx = idb.transaction([...STORES], 'readwrite');
    const ops: Promise<unknown>[] = [];
    for (const p of t.puts) {
      ops.push(tx.objectStore(p.entity).put(p.record));
      ops.push(tx.objectStore('tombstones').delete(p.record.id));
    }
    for (const r of t.removes) ops.push(tx.objectStore(r.entity).delete(r.id));
    for (const tb of t.tombstones) ops.push(tx.objectStore('tombstones').put(tb));
    if (t.settings) ops.push(tx.objectStore('meta').put(t.settings, 'settings'));
    ops.push(tx.objectStore('meta').put(DATA_SCHEMA_VERSION, 'schemaVersion'));
    for (const c of changesOf(t)) ops.push(tx.objectStore('changes').add(c));
    await Promise.all([...ops, tx.done]);
  }

  async replaceAll(db: Db, txId: string, at: Millis): Promise<void> {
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
    ops.push(tx.objectStore('changes').add({ txId, at, entity: 'all', id: '*', op: 'replaceAll' }));
    await Promise.all([...ops, tx.done]);
  }

  async pendingChangeCount(): Promise<number> {
    const idb = await this.open();
    return idb.count('changes');
  }
}
