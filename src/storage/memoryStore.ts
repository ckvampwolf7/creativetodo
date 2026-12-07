import { applyTx, emptyDb } from '../domain/db';
import type { Db, Millis, Tx } from '../domain/types';
import type { Replicas } from '../sync/model';
import type { ChangeEntry, OutboxEntry, Store, SyncData, SyncMeta, SyncPatch } from './Store';
import { changesOf } from './Store';

/** 테스트용 메모리 저장소 */
export class MemoryStore implements Store {
  readonly kind = 'memory' as const;
  private db: Db;
  changes: ChangeEntry[] = [];
  meta: SyncMeta | null = null;
  replicas: Replicas = {};
  outbox: OutboxEntry[] = [];
  failNext = false;

  constructor(initial?: Db) {
    this.db = initial ?? emptyDb('Asia/Seoul');
  }

  async load(): Promise<Db> {
    return structuredClone(this.db);
  }

  private applySync(p: SyncPatch | undefined) {
    if (!p) return;
    if (p.reset) {
      this.replicas = {};
      this.outbox = [];
      this.changes = [];
    }
    if (p.meta) this.meta = structuredClone(p.meta);
    for (const r of p.replicas ?? []) this.replicas[r.k] = structuredClone(r);
    if (p.outboxRemove?.length) this.outbox = this.outbox.filter((o) => !p.outboxRemove!.includes(o.seq));
    for (const o of p.outboxAdd ?? []) this.outbox.push(structuredClone(o));
  }

  async commit(tx: Tx | null, sync?: SyncPatch): Promise<void> {
    if (this.failNext) {
      this.failNext = false;
      throw new Error('simulated failure');
    }
    if (tx) {
      this.db = applyTx(this.db, structuredClone(tx));
      if (!sync) this.changes.push(...changesOf(tx));
    }
    this.applySync(sync);
  }

  async replaceAll(db: Db, txId: string, at: Millis, sync?: SyncPatch): Promise<void> {
    this.db = structuredClone(db);
    if (!sync) this.changes.push({ txId, at, entity: 'all', id: '*', op: 'replaceAll' });
    this.applySync(sync);
  }

  async pendingChangeCount(): Promise<number> {
    return this.changes.length + this.outbox.length;
  }

  async loadSync(): Promise<SyncData> {
    return structuredClone({ meta: this.meta, replicas: this.replicas, outbox: this.outbox });
  }

  async loadOutbox(): Promise<OutboxEntry[]> {
    return structuredClone(this.outbox);
  }
}
