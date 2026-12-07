import { deviceTimeZone } from './dates';
import { newId } from './ids';
import type { AnyRecord, Db, EntityMap, EntityName, Millis, Put, Remove, Settings, Tombstone, Tx } from './types';
import { ENTITY_NAMES } from './types';

export function defaultSettings(now: Millis = 0, timeZone = deviceTimeZone()): Settings {
  return {
    timeZone,
    dayStart: '09:00',
    dayEnd: '18:00',
    workDays: [1, 2, 3, 4, 5],
    updatedAt: now,
    rev: 0,
  };
}

export function emptyDb(timeZone?: string): Db {
  return { tasks: {}, projects: {}, areas: {}, sections: {}, timeBlocks: {}, events: {}, tombstones: {}, settings: defaultSettings(0, timeZone) };
}

/** 변경 시각과 버전을 올린 사본 */
export function touch<T extends AnyRecord>(record: T, now: Millis, patch: Partial<T> = {}): T {
  return { ...record, ...patch, updatedAt: now, rev: record.rev + 1 };
}

/** 트랜잭션 작성을 돕는 빌더. 같은 레코드를 여러 번 바꿔도 하나의 put 으로 합친다. */
export class TxBuilder {
  readonly id = newId();
  private puts = new Map<string, Put>();
  private removes = new Map<string, Remove>();
  private tombs: Tombstone[] = [];
  private settingsValue: Settings | undefined;

  constructor(
    private db: Db,
    readonly now: Millis,
  ) {}

  get<K extends EntityName>(entity: K, id: string): EntityMap[K] | undefined {
    const key = `${entity}:${id}`;
    if (this.removes.has(key)) return undefined;
    const p = this.puts.get(key);
    if (p) return p.record as EntityMap[K];
    return this.db[entity][id] as EntityMap[K] | undefined;
  }

  /** 새 레코드 추가 */
  create<K extends EntityName>(entity: K, record: EntityMap[K]): EntityMap[K] {
    this.puts.set(`${entity}:${record.id}`, { entity, record } as Put);
    return record;
  }

  /** 기존 레코드 수정. 변경이 없으면 아무것도 하지 않는다. */
  update<K extends EntityName>(entity: K, id: string, patch: Partial<EntityMap[K]>): EntityMap[K] | undefined {
    const key = `${entity}:${id}`;
    const cur = this.get(entity, id);
    if (!cur) return undefined;
    const changed = Object.keys(patch).some(
      (k) => JSON.stringify((cur as unknown as Record<string, unknown>)[k]) !== JSON.stringify((patch as Record<string, unknown>)[k]),
    );
    if (!changed) return cur;
    const base = (this.db[entity][id] as EntityMap[K] | undefined) ?? cur;
    // 같은 트랜잭션 안에서는 버전을 한 번만 올린다.
    const next = { ...cur, ...patch, updatedAt: this.now, rev: base.rev + 1 } as EntityMap[K];
    this.puts.set(key, { entity, record: next } as Put);
    return next;
  }

  remove(entity: EntityName, id: string): void {
    const key = `${entity}:${id}`;
    const existed = !!this.db[entity][id];
    this.puts.delete(key);
    if (existed) {
      this.removes.set(key, { entity, id });
      this.tombs.push({ id, entity, deletedAt: this.now });
    }
  }

  setSettings(s: Settings): void {
    this.settingsValue = { ...s, updatedAt: this.now, rev: this.db.settings.rev + 1 };
  }

  build(): Tx {
    return {
      id: this.id,
      at: this.now,
      puts: [...this.puts.values()],
      removes: [...this.removes.values()],
      tombstones: this.tombs,
      settings: this.settingsValue,
    };
  }
}

export function isEmptyTx(tx: Tx): boolean {
  return tx.puts.length === 0 && tx.removes.length === 0 && tx.tombstones.length === 0 && !tx.settings;
}

/** 트랜잭션을 적용한 새 Db (원본은 바꾸지 않는다) */
export function applyTx(db: Db, tx: Tx): Db {
  const next: Db = {
    tasks: db.tasks,
    projects: db.projects,
    areas: db.areas,
    sections: db.sections,
    timeBlocks: db.timeBlocks,
    events: db.events,
    tombstones: db.tombstones,
    settings: tx.settings ?? db.settings,
  };
  const copied = new Set<string>();
  const table = (e: EntityName | 'tombstones') => {
    if (!copied.has(e)) {
      (next as unknown as Record<string, unknown>)[e] = { ...(next as unknown as Record<string, Record<string, unknown>>)[e] };
      copied.add(e);
    }
    return (next as unknown as Record<string, Record<string, unknown>>)[e];
  };
  for (const p of tx.puts) {
    table(p.entity)[p.record.id] = p.record;
    // 되살린 레코드의 흔적은 지운다.
    if (next.tombstones[p.record.id]) delete table('tombstones')[p.record.id];
  }
  for (const r of tx.removes) delete table(r.entity)[r.id];
  for (const t of tx.tombstones) table('tombstones')[t.id] = t;
  return next;
}

/**
 * 실행 취소용 역 트랜잭션. 바뀐 레코드는 이전 내용으로, 새로 만든 레코드는 삭제로 되돌린다.
 * 되돌린 것도 새 변경이므로 버전은 계속 올라간다.
 */
export function invertTx(before: Db, after: Db, tx: Tx, now: Millis): Tx {
  const b = new TxBuilder(after, now);
  for (const p of tx.puts) {
    const prev = before[p.entity][p.record.id] as AnyRecord | undefined;
    const cur = after[p.entity][p.record.id] as AnyRecord | undefined;
    if (prev) {
      const restored = { ...prev, updatedAt: now, rev: (cur?.rev ?? prev.rev) + 1 } as AnyRecord;
      b.create(p.entity, restored as never);
    } else if (cur) {
      b.remove(p.entity, p.record.id);
    }
  }
  for (const r of tx.removes) {
    const prev = before[r.entity][r.id] as AnyRecord | undefined;
    if (prev) b.create(r.entity, { ...prev, updatedAt: now, rev: prev.rev + 1 } as never);
  }
  if (tx.settings) b.setSettings(before.settings);
  return b.build();
}

export function countRecords(db: Pick<Db, EntityName>): Record<EntityName, number> {
  const out = {} as Record<EntityName, number>;
  for (const e of ENTITY_NAMES) out[e] = Object.keys(db[e]).length;
  return out;
}
