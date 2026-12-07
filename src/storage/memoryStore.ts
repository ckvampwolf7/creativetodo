import { applyTx, emptyDb } from '../domain/db';
import type { Db, Millis, Tx } from '../domain/types';
import type { ChangeEntry, Store } from './Store';
import { changesOf } from './Store';

/** 테스트용 메모리 저장소 */
export class MemoryStore implements Store {
  readonly kind = 'memory' as const;
  private db: Db;
  changes: ChangeEntry[] = [];
  failNext = false;

  constructor(initial?: Db) {
    this.db = initial ?? emptyDb('Asia/Seoul');
  }

  async load(): Promise<Db> {
    return structuredClone(this.db);
  }

  async commit(tx: Tx): Promise<void> {
    if (this.failNext) {
      this.failNext = false;
      throw new Error('simulated failure');
    }
    this.db = applyTx(this.db, structuredClone(tx));
    this.changes.push(...changesOf(tx));
  }

  async replaceAll(db: Db, txId: string, at: Millis): Promise<void> {
    this.db = structuredClone(db);
    this.changes.push({ txId, at, entity: 'all', id: '*', op: 'replaceAll' });
  }

  async pendingChangeCount(): Promise<number> {
    return this.changes.length;
  }
}
