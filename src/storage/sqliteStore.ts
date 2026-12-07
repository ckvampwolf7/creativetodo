import { CapacitorSQLite, SQLiteConnection, type SQLiteDBConnection, type capSQLiteSet } from '@capacitor-community/sqlite';
import { DATA_SCHEMA_VERSION } from '../config/app';
import { emptyDb } from '../domain/db';
import { migrateRecords } from '../domain/migrate';
import type { Db, EntityName, Millis, Settings, Tx } from '../domain/types';
import { ENTITY_NAMES } from '../domain/types';
import type { Store } from './Store';
import { changesOf } from './Store';

const DB_NAME = 'creativetodo';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS records (
  entity TEXT NOT NULL,
  id TEXT NOT NULL,
  data TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (entity, id)
);
CREATE TABLE IF NOT EXISTS tombstones (id TEXT PRIMARY KEY NOT NULL, data TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS changes (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  tx_id TEXT NOT NULL,
  at INTEGER NOT NULL,
  entity TEXT NOT NULL,
  record_id TEXT NOT NULL,
  op TEXT NOT NULL
);
`;

/** Android: SQLite (@capacitor-community/sqlite) */
export class SqliteStore implements Store {
  readonly kind = 'sqlite' as const;
  private conn: Promise<SQLiteDBConnection> | null = null;

  private open(): Promise<SQLiteDBConnection> {
    if (!this.conn) {
      this.conn = (async () => {
        const sqlite = new SQLiteConnection(CapacitorSQLite);
        await sqlite.checkConnectionsConsistency().catch(() => undefined);
        const exists = (await sqlite.isConnection(DB_NAME, false)).result;
        const db = exists
          ? await sqlite.retrieveConnection(DB_NAME, false)
          : await sqlite.createConnection(DB_NAME, false, 'no-encryption', 1, false);
        await db.open();
        await db.execute(SCHEMA, false);
        return db;
      })();
    }
    return this.conn;
  }

  async load(): Promise<Db> {
    const db = await this.open();
    const out = emptyDb();
    const raw: Record<string, unknown[]> = { tasks: [], projects: [], areas: [], sections: [], tombstones: [] };
    const rows = (await db.query('SELECT entity, data FROM records')).values ?? [];
    for (const row of rows) {
      const list = raw[row.entity as EntityName];
      if (list) list.push(JSON.parse(row.data));
    }
    const tombs = (await db.query('SELECT data FROM tombstones')).values ?? [];
    raw.tombstones = tombs.map((r) => JSON.parse(r.data));
    const meta = (await db.query('SELECT key, value FROM meta')).values ?? [];
    const metaMap = new Map(meta.map((m) => [m.key as string, JSON.parse(m.value)]));
    const settings = metaMap.get('settings') as Settings | undefined;
    const version = (metaMap.get('schemaVersion') as number | undefined) ?? DATA_SCHEMA_VERSION;
    const data = version < DATA_SCHEMA_VERSION ? migrateRecords({ ...raw, settings }, version) : { ...raw, settings };
    for (const e of ENTITY_NAMES) for (const r of (data[e] as { id: string }[]) ?? []) (out[e] as Record<string, unknown>)[r.id] = r;
    for (const t of (data.tombstones as { id: string }[]) ?? []) (out.tombstones as Record<string, unknown>)[t.id] = t;
    if (data.settings) out.settings = data.settings as Settings;
    if (version < DATA_SCHEMA_VERSION) await this.replaceAll(out, 'migration', Date.now());
    return out;
  }

  private metaStmt(key: string, value: unknown): capSQLiteSet {
    return { statement: 'INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)', values: [key, JSON.stringify(value)] };
  }

  async commit(t: Tx): Promise<void> {
    const db = await this.open();
    const set: capSQLiteSet[] = [];
    for (const p of t.puts) {
      set.push({
        statement: 'INSERT OR REPLACE INTO records (entity, id, data, updated_at) VALUES (?, ?, ?, ?)',
        values: [p.entity, p.record.id, JSON.stringify(p.record), p.record.updatedAt],
      });
      set.push({ statement: 'DELETE FROM tombstones WHERE id = ?', values: [p.record.id] });
    }
    for (const r of t.removes) set.push({ statement: 'DELETE FROM records WHERE entity = ? AND id = ?', values: [r.entity, r.id] });
    for (const tb of t.tombstones) set.push({ statement: 'INSERT OR REPLACE INTO tombstones (id, data) VALUES (?, ?)', values: [tb.id, JSON.stringify(tb)] });
    if (t.settings) set.push(this.metaStmt('settings', t.settings));
    set.push(this.metaStmt('schemaVersion', DATA_SCHEMA_VERSION));
    for (const c of changesOf(t)) {
      set.push({ statement: 'INSERT INTO changes (tx_id, at, entity, record_id, op) VALUES (?, ?, ?, ?, ?)', values: [c.txId, c.at, c.entity, c.id, c.op] });
    }
    // transaction=true: 전부 저장되거나 하나도 저장되지 않는다.
    await db.executeSet(set, true);
  }

  async replaceAll(d: Db, txId: string, at: Millis): Promise<void> {
    const db = await this.open();
    const set: capSQLiteSet[] = [{ statement: 'DELETE FROM records', values: [] }, { statement: 'DELETE FROM tombstones', values: [] }];
    for (const e of ENTITY_NAMES) {
      for (const r of Object.values(d[e])) {
        set.push({ statement: 'INSERT INTO records (entity, id, data, updated_at) VALUES (?, ?, ?, ?)', values: [e, r.id, JSON.stringify(r), r.updatedAt] });
      }
    }
    for (const tb of Object.values(d.tombstones)) set.push({ statement: 'INSERT INTO tombstones (id, data) VALUES (?, ?)', values: [tb.id, JSON.stringify(tb)] });
    set.push(this.metaStmt('settings', d.settings));
    set.push(this.metaStmt('schemaVersion', DATA_SCHEMA_VERSION));
    set.push({ statement: 'INSERT INTO changes (tx_id, at, entity, record_id, op) VALUES (?, ?, ?, ?, ?)', values: [txId, at, 'all', '*', 'replaceAll'] });
    await db.executeSet(set, true);
  }

  async pendingChangeCount(): Promise<number> {
    const db = await this.open();
    const r = await db.query('SELECT COUNT(*) AS n FROM changes');
    return Number(r.values?.[0]?.n ?? 0);
  }
}
