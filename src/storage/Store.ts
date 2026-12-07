import type { Db, EntityName, Millis, Tx } from '../domain/types';
import type { Op, Replica, Replicas } from '../sync/model';

/** 변경 내역 한 건 (동기화 단계에서 서버로 보낼 대기열) */
export interface ChangeEntry {
  seq?: number;
  txId: string;
  at: Millis;
  entity: EntityName | 'settings' | 'all';
  id: string;
  op: 'put' | 'remove' | 'replaceAll';
}

/** 동기화 상태 (명세 6). 기기에만 저장하며 백업 파일에는 넣지 않는다. */
export interface SyncMeta {
  /** 이 기기 설치본의 고유값 */
  deviceId: string;
  /** 로그인한 계정. null 이면 동기화가 꺼져 있다 */
  userId: string | null;
  email: string | null;
  /** 서버 기록에서 받은 마지막 순번 */
  cursor: number;
  /** 서버 시각 − 기기 시각 (ms) */
  offset: number;
  lastSyncAt: Millis | null;
  /** 로그아웃하며 기기에 데이터를 남긴 계정. 다른 계정으로 로그인하면 자동으로 합치지 않고 다시 묻는다 */
  keptAccountId: string | null;
}

/** 서버로 보낼 변경 묶음 하나 (보낼 때까지 남는다) */
export interface OutboxEntry {
  seq: number;
  txId: string;
  ops: Op[];
}

export interface SyncData {
  meta: SyncMeta | null;
  replicas: Replicas;
  outbox: OutboxEntry[];
}

/** 기기 데이터와 같은 저장 트랜잭션에 함께 넣는 동기화 변경 */
export interface SyncPatch {
  /** 먼저 머리 집합·보낼 묶음·이전 변경 내역을 모두 비운다 (로그인·로그아웃) */
  reset?: boolean;
  meta?: SyncMeta;
  replicas?: Replica[];
  outboxAdd?: OutboxEntry[];
  /** 서버가 받은 묶음 (seq) */
  outboxRemove?: number[];
}

/** 웹(IndexedDB)과 Android(SQLite)가 함께 쓰는 저장 인터페이스 */
export interface Store {
  readonly kind: 'indexeddb' | 'sqlite' | 'memory';
  /** 저장된 데이터. 처음이면 빈 Db */
  load(): Promise<Db>;
  /**
   * 한 트랜잭션으로 저장한다. 일부만 저장되는 일은 없다.
   * sync 가 있으면 동기화 상태도 같은 트랜잭션에 저장한다 (기기 데이터와 보낼 묶음이 어긋나지 않도록).
   */
  commit(tx: Tx | null, sync?: SyncPatch): Promise<void>;
  /** 전체 교체 (백업 복원, 계정 데이터로 바꾸기, 기기 데이터 지우기) */
  replaceAll(db: Db, txId: string, at: Millis, sync?: SyncPatch): Promise<void>;
  /** 아직 서버에 보내지 않은 변경 수 */
  pendingChangeCount(): Promise<number>;
  loadSync(): Promise<SyncData>;
  /** 보낼 묶음만 (다른 탭이 쌓은 것 포함) */
  loadOutbox(): Promise<OutboxEntry[]>;
}

export function changesOf(tx: Tx): ChangeEntry[] {
  const out: ChangeEntry[] = [];
  for (const p of tx.puts) out.push({ txId: tx.id, at: tx.at, entity: p.entity, id: p.record.id, op: 'put' });
  for (const r of tx.removes) out.push({ txId: tx.id, at: tx.at, entity: r.entity, id: r.id, op: 'remove' });
  if (tx.settings) out.push({ txId: tx.id, at: tx.at, entity: 'settings', id: 'settings', op: 'put' });
  return out;
}
