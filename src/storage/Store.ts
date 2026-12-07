import type { Db, EntityName, Millis, Tx } from '../domain/types';

/** 변경 내역 한 건 (동기화 단계에서 서버로 보낼 대기열) */
export interface ChangeEntry {
  seq?: number;
  txId: string;
  at: Millis;
  entity: EntityName | 'settings' | 'all';
  id: string;
  op: 'put' | 'remove' | 'replaceAll';
}

/** 웹(IndexedDB)과 Android(SQLite)가 함께 쓰는 저장 인터페이스 */
export interface Store {
  readonly kind: 'indexeddb' | 'sqlite' | 'memory';
  /** 저장된 데이터. 처음이면 빈 Db */
  load(): Promise<Db>;
  /** 한 트랜잭션으로 저장한다. 일부만 저장되는 일은 없다. */
  commit(tx: Tx): Promise<void>;
  /** 전체 교체 (백업 복원) */
  replaceAll(db: Db, txId: string, at: Millis): Promise<void>;
  pendingChangeCount(): Promise<number>;
}

export function changesOf(tx: Tx): ChangeEntry[] {
  const out: ChangeEntry[] = [];
  for (const p of tx.puts) out.push({ txId: tx.id, at: tx.at, entity: p.entity, id: p.record.id, op: 'put' });
  for (const r of tx.removes) out.push({ txId: tx.id, at: tx.at, entity: r.entity, id: r.id, op: 'remove' });
  if (tx.settings) out.push({ txId: tx.id, at: tx.at, entity: 'settings', id: 'settings', op: 'put' });
  return out;
}
