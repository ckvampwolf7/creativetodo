/**
 * 동기화 병합 규칙 (명세 6.3). 모두 순수 함수다.
 *
 * 각 레코드를 ‘값 묶음’으로 나누고 묶음마다 변경(op)을 기록한다. 서로를 보지 못한 변경이 겹치면
 * 묶음에 ‘머리’가 여럿 남고, 그중 가장 늦은 시각의 값을 쓴다. 메모·문서 묶음에서는 밀려난 머리를 충돌 사본으로 보여 준다.
 * 머리 집합은 변경을 받은 순서와 무관하게 같아지므로 어느 기기에서 합쳐도 결과가 같다.
 */
import { TxBuilder } from '../domain/db';
import type { AnyRecord, ConflictCopy, Db, EntityName, Millis, Settings, Task, Tx } from '../domain/types';
import { ENTITY_NAMES } from '../domain/types';
import { clockTime, encodeClock, maxClock, type Clock } from './clock';

export type SyncEntity = EntityName | 'settings';

/** 한 묶음의 변경. b 는 이 변경이 덮어쓴(본) 머리들의 시각 */
export interface Op {
  e: SyncEntity;
  id: string;
  g: string;
  c: Clock;
  v: unknown;
  b: Clock[];
}

export interface Head {
  c: Clock;
  v: unknown;
}

export interface GroupState {
  heads: Head[];
  /** 이미 덮어쓴 시각 (같은 변경을 두 번 받아도 되살리지 않도록 최근 것만 보관) */
  sup: Clock[];
}

export interface Replica {
  k: string;
  e: SyncEntity;
  id: string;
  groups: Record<string, GroupState>;
}

export type Replicas = Record<string, Replica>;

export const LIFE = '_life';
interface LifeValue {
  alive: boolean;
  createdAt?: Millis;
}

/**
 * 값 묶음. 함께 바뀌어야 하는 값은 한 묶음으로 두어 나중 것을 통째로 쓴다.
 * - 작업의 ‘실행일·소요 분’(+진행 중 표시)과 그 작업의 시간 블록은 같은 시각으로 함께 기록해 한 묶음처럼 움직인다.
 * - ‘분류·영역·프로젝트·섹션’은 place 한 묶음이다.
 */
export const GROUPS: Record<SyncEntity, Record<string, string[]>> = {
  tasks: {
    title: ['title'],
    notes: ['notes'],
    place: ['status', 'areaId', 'projectId', 'sectionId'],
    schedule: ['doDate', 'durationMin', 'inProgressAt'],
    deadline: ['deadline'],
    assignee: ['assignee'],
    checklist: ['checklist'],
    order: ['order'],
    done: ['completedAt'],
    trash: ['deletedAt', 'deletedWithProjectId'],
  },
  projects: {
    name: ['name'],
    doc: ['doc'],
    area: ['areaId'],
    deadline: ['deadline'],
    features: ['features'],
    order: ['order'],
    done: ['completedAt'],
    trash: ['deletedAt'],
  },
  areas: { name: ['name'], order: ['order'] },
  sections: { project: ['projectId'], name: ['name'], order: ['order'] },
  timeBlocks: { block: ['taskId', 'start', 'end', 'locked'] },
  events: { title: ['title'], notes: ['notes'], time: ['start', 'end', 'repeat'], overrides: ['overrides'] },
  settings: { planning: ['timeZone', 'dayStart', 'dayEnd', 'workDays'] },
};

/** 충돌 사본을 남기는 글 묶음 (묶음 이름 = 필드 이름) */
export const TEXT_GROUP: Partial<Record<SyncEntity, string>> = { tasks: 'notes', projects: 'doc', events: 'notes' };

/** 묶음이 비어 있을 때 쓰는 기본값 */
const DEFAULTS: Record<SyncEntity, Record<string, unknown>> = {
  tasks: {
    title: '', notes: '', status: 'inbox', areaId: null, projectId: null, sectionId: null, assignee: null, doDate: null, deadline: null,
    durationMin: null, checklist: [], order: 0, inProgressAt: null, completedAt: null, deletedAt: null, deletedWithProjectId: null,
  },
  projects: { name: '', areaId: null, doc: '', deadline: null, features: [], order: 0, completedAt: null, deletedAt: null },
  areas: { name: '', order: 0 },
  sections: { projectId: '', name: '', order: 0 },
  timeBlocks: { taskId: '', start: 0, end: 0, locked: false },
  events: { title: '', notes: '', start: 0, end: 0, repeat: null, overrides: {} },
  settings: {},
};

const SUP_KEEP = 64;

export const keyOf = (e: SyncEntity, id: string) => `${e}:${id}`;

function same(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function pick(rec: Record<string, unknown>, fields: string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const f of fields) out[f] = rec[f] ?? null;
  return out;
}

// ───────── 머리 집합 ─────────

function winner(g: GroupState | undefined): Head | undefined {
  let w: Head | undefined;
  for (const h of g?.heads ?? []) if (!w || h.c > w.c) w = h;
  return w;
}

/** 변경 하나를 반영한 새 묶음 상태. 이미 받은 변경이면 그대로 돌려준다 (멱등). */
export function applyOpToGroup(g: GroupState | undefined, op: Pick<Op, 'c' | 'v' | 'b'>): GroupState {
  const cur = g ?? { heads: [], sup: [] };
  if (cur.sup.includes(op.c) || cur.heads.some((h) => h.c === op.c)) return cur;
  const sup = [...cur.sup, ...op.b.filter((c) => !cur.sup.includes(c))].sort().slice(-SUP_KEEP);
  const heads = cur.heads.filter((h) => !op.b.includes(h.c));
  heads.push({ c: op.c, v: op.v });
  heads.sort((a, b) => (a.c < b.c ? -1 : 1));
  return { heads, sup };
}

/** 변경들을 반영한다. 바뀐 레코드만 새 객체로 만든다. */
export function applyOps(reps: Replicas, ops: Op[]): { reps: Replicas; touched: Set<string> } {
  const next: Replicas = { ...reps };
  const touched = new Set<string>();
  for (const op of ops) {
    const k = keyOf(op.e, op.id);
    const r = next[k] ?? { k, e: op.e, id: op.id, groups: {} };
    const g = applyOpToGroup(r.groups[op.g], op);
    if (g === r.groups[op.g]) continue;
    next[k] = { ...r, groups: { ...r.groups, [op.g]: g } };
    touched.add(k);
  }
  return { reps: next, touched };
}

export function maxClockOf(reps: Replicas): Clock | undefined {
  let m: Clock | undefined;
  for (const r of Object.values(reps)) for (const g of Object.values(r.groups)) for (const h of g.heads) m = maxClock(m, h.c);
  return m;
}

// ───────── 레코드 만들기 ─────────

export function isAlive(r: Replica | undefined): boolean {
  if (!r) return false;
  if (r.e === 'settings') return true;
  const life = winner(r.groups[LIFE])?.v as LifeValue | undefined;
  return !!life?.alive;
}

/** 머리 집합에서 레코드를 만든다 (updatedAt·rev 는 기기에서 정한다). 살아 있지 않으면 null */
export function materialize(r: Replica): Record<string, unknown> | null {
  if (!isAlive(r)) return null;
  const life = winner(r.groups[LIFE])?.v as LifeValue | undefined;
  const out: Record<string, unknown> = r.e === 'settings' ? {} : { id: r.id, createdAt: life?.createdAt ?? 0, updatedAt: 0, rev: 0 };
  Object.assign(out, DEFAULTS[r.e]);
  for (const [name, fields] of Object.entries(GROUPS[r.e])) {
    const w = winner(r.groups[name]);
    if (w) Object.assign(out, pick(w.v as Record<string, unknown>, fields));
  }
  const tg = TEXT_GROUP[r.e];
  if (tg) {
    const g = r.groups[tg];
    const w = winner(g);
    const copies: ConflictCopy[] = [];
    for (const h of g?.heads ?? []) {
      if (h === w) continue;
      const text = String((h.v as Record<string, unknown>)?.[tg] ?? '');
      if (w && text === String((w.v as Record<string, unknown>)?.[tg] ?? '')) continue;
      copies.push({ c: h.c, text, at: clockTime(h.c) });
    }
    if (copies.length) out.conflicts = copies;
  }
  return out;
}

function recordOf(db: Db, e: SyncEntity, id: string): Record<string, unknown> | undefined {
  if (e === 'settings') return db.settings as unknown as Record<string, unknown>;
  return db[e][id] as unknown as Record<string, unknown> | undefined;
}

/** 비교용: 기기에서만 쓰는 값(updatedAt·rev)을 뺀 내용 */
function content(rec: Record<string, unknown> | undefined): string {
  if (!rec) return '';
  const { updatedAt: _u, rev: _r, ...rest } = rec;
  void _u;
  void _r;
  if (!rest.conflicts) delete rest.conflicts;
  return JSON.stringify(Object.keys(rest).sort().map((k) => [k, rest[k]]));
}

// ───────── 기기의 변경 → 동기화 변경 ─────────

/** 트랜잭션이 건드린 레코드 키 (작업과 그 시간 블록은 함께) */
function touchedKeys(tx: Tx): Set<string> {
  const keys = new Set<string>();
  const add = (e: EntityName, id: string) => {
    keys.add(keyOf(e, id));
    if (e === 'tasks') keys.add(keyOf('timeBlocks', id));
    if (e === 'timeBlocks') keys.add(keyOf('tasks', id));
  };
  for (const p of tx.puts) add(p.entity, p.record.id);
  for (const r of tx.removes) add(r.entity, r.id);
  if (tx.settings) keys.add(keyOf('settings', 'settings'));
  return keys;
}

function splitKey(k: string): [SyncEntity, string] {
  const i = k.indexOf(':');
  return [k.slice(0, i) as SyncEntity, k.slice(i + 1)];
}

/**
 * 기기에서 저장한 트랜잭션을 동기화 변경으로 바꾼다. 한 트랜잭션의 변경은 모두 같은 시각 clock 을 쓴다.
 * - 바뀐 묶음만 보낸다. 새로 생긴 레코드는 모든 묶음을 보낸다.
 * - 작업의 실행일 묶음이나 시간 블록이 바뀌면 둘을 함께 보내 같은 쪽이 이기게 한다.
 * - 충돌 사본을 지우거나 고르면 그 사본의 시각을 b 에 넣어 정리한다.
 */
export function opsForTx(before: Db, after: Db, tx: Tx, reps: Replicas, clock: Clock): Op[] {
  const ops: Op[] = [];
  const headsOf = (k: string, g: string) => reps[k]?.groups[g]?.heads.map((h) => h.c) ?? [];
  const keys = touchedKeys(tx);
  const scheduleTouched = new Set<string>();

  for (const k of keys) {
    const [e, id] = splitKey(k);
    const prev = recordOf(before, e, id);
    const next = recordOf(after, e, id);
    if (e !== 'settings') {
      const was = !!prev;
      const is = !!next;
      if (is && (!was || !isAlive(reps[k]))) ops.push({ e, id, g: LIFE, c: clock, v: { alive: true, createdAt: next!.createdAt }, b: headsOf(k, LIFE) });
      else if (!is && was) ops.push({ e, id, g: LIFE, c: clock, v: { alive: false }, b: headsOf(k, LIFE) });
    }
    if (!next) continue;
    const created = !prev || (e !== 'settings' && !isAlive(reps[k]));
    for (const [g, fields] of Object.entries(GROUPS[e])) {
      const v = pick(next, fields);
      const changed = created || !same(pick(prev!, fields), v);
      const tg = TEXT_GROUP[e] === g;
      // 지운 충돌 사본
      const dropped = tg
        ? ((prev?.conflicts as ConflictCopy[] | undefined) ?? []).map((x) => x.c).filter((c) => !((next.conflicts as ConflictCopy[] | undefined) ?? []).some((y) => y.c === c))
        : [];
      if (!changed && dropped.length === 0) {
        if (e === 'tasks' && g === 'schedule') continue;
        continue;
      }
      if (e === 'tasks' && g === 'schedule') scheduleTouched.add(id);
      if (e === 'timeBlocks') scheduleTouched.add(id);
      // 글 묶음: 보고 있던 값(가장 늦은 머리)과 고른 사본만 덮어쓴다. 다른 사본은 남는다.
      // 다른 묶음: 남아 있던 머리를 모두 덮어쓴다.
      const heads = headsOf(k, g);
      const w = winner(reps[k]?.groups[g]);
      const b = tg ? [...(w ? [w.c] : []), ...dropped.filter((c) => heads.includes(c))] : heads;
      ops.push({ e, id, g, c: clock, v, b });
    }
    if (e === 'timeBlocks' && !next) scheduleTouched.add(id);
  }
  for (const r of tx.removes) if (r.entity === 'timeBlocks') scheduleTouched.add(r.id);

  // 실행일 묶음 ↔ 시간 블록: 한쪽이 바뀌면 다른 쪽도 같은 시각으로 기록한다
  for (const id of scheduleTouched) {
    const tk = keyOf('tasks', id);
    const bk = keyOf('timeBlocks', id);
    const task = after.tasks[id] as unknown as Record<string, unknown> | undefined;
    const block = after.timeBlocks[id] as unknown as Record<string, unknown> | undefined;
    if (task && !ops.some((o) => o.e === 'tasks' && o.id === id && o.g === 'schedule')) {
      ops.push({ e: 'tasks', id, g: 'schedule', c: clock, v: pick(task, GROUPS.tasks.schedule), b: headsOf(tk, 'schedule') });
    }
    if (block) {
      if (!ops.some((o) => o.e === 'timeBlocks' && o.id === id && o.g === 'block')) {
        ops.push({ e: 'timeBlocks', id, g: 'block', c: clock, v: pick(block, GROUPS.timeBlocks.block), b: headsOf(bk, 'block') });
      }
      if (!ops.some((o) => o.e === 'timeBlocks' && o.id === id && o.g === LIFE)) {
        ops.push({ e: 'timeBlocks', id, g: LIFE, c: clock, v: { alive: true, createdAt: block.createdAt }, b: headsOf(bk, LIFE) });
      }
    } else if (!ops.some((o) => o.e === 'timeBlocks' && o.id === id && o.g === LIFE) && (reps[bk] || before.timeBlocks[id])) {
      ops.push({ e: 'timeBlocks', id, g: LIFE, c: clock, v: { alive: false }, b: headsOf(bk, LIFE) });
    }
  }
  return ops;
}

/**
 * 처음 켤 때 합치기 (명세 6.1): 기기 레코드를 변경으로 바꾼다. ID 로만 맞춘다.
 * 계정에 같은 ID 가 있으면 값이 다른 묶음만 보내고, 기기에서 마지막으로 고친 시각을 변경 시각으로 써서 더 나중에 고친 쪽이 이기게 한다.
 * 계정 쪽이 더 나중이면 보내지 않는다. 메모·문서가 서로 다르면 밀린 글은 충돌 사본으로 남는다.
 */
export function snapshotOps(db: Db, reps: Replicas, device: string): Op[] {
  const ops: Op[] = [];
  const add = (e: SyncEntity, id: string, rec: Record<string, unknown>, updatedAt: Millis) => {
    const k = keyOf(e, id);
    const r = reps[k];
    const c = encodeClock(updatedAt, 0, device);
    if (e !== 'settings' && !isAlive(r)) {
      const w = winner(r?.groups[LIFE]);
      if (!w || w.c < c) ops.push({ e, id, g: LIFE, c, v: { alive: true, createdAt: rec.createdAt }, b: [] });
    }
    for (const [g, fields] of Object.entries(GROUPS[e])) {
      const v = pick(rec, fields);
      const w = winner(r?.groups[g]);
      if (w && (same(w.v, v) || w.c >= c)) continue;
      ops.push({ e, id, g, c, v, b: [] });
    }
  };
  for (const e of ENTITY_NAMES) for (const rec of Object.values(db[e])) add(e, rec.id, rec as unknown as Record<string, unknown>, rec.updatedAt);
  add('settings', 'settings', db.settings as unknown as Record<string, unknown>, db.settings.updatedAt);
  return ops;
}

/** 합치기: 계정 머리 집합에 기기 레코드를 더한 결과와, 보낼 변경, 기기에 저장할 트랜잭션 */
export function mergeLocal(db: Db, remote: Replicas, device: string, now: Millis): { reps: Replicas; ops: Op[]; tx: Tx | null } {
  const ops = snapshotOps(db, remote, device);
  const { reps } = applyOps(remote, ops);
  const keys = new Set(Object.keys(reps));
  for (const e of ENTITY_NAMES) for (const id of Object.keys(db[e])) keys.add(keyOf(e, id));
  return { reps, ops, tx: materializeTx(db, reps, keys, now) };
}

/**
 * 동기화 중 백업 복원 (명세 6.1): 전체 교체 대신 변경으로 만든다.
 * 파일의 레코드는 새 변경으로 저장하고, 파일에 없는 작업·프로젝트는 휴지통으로, 나머지는 지운다.
 */
export function restoreTx(cur: Db, file: Db, now: Millis): Tx | null {
  const b = new TxBuilder(cur, now);
  for (const e of ENTITY_NAMES) {
    for (const rec of Object.values(file[e])) {
      const old = cur[e][rec.id] as AnyRecord | undefined;
      if (old && content(old as unknown as Record<string, unknown>) === content(rec as unknown as Record<string, unknown>)) continue;
      b.create(e, { ...rec, updatedAt: now, rev: Math.max(old?.rev ?? 0, rec.rev) + 1 } as never);
    }
    for (const rec of Object.values(cur[e])) {
      if (file[e][rec.id]) continue;
      if (e === 'tasks') b.update('tasks', rec.id, { deletedAt: (rec as Task).deletedAt ?? now, inProgressAt: null });
      else if (e === 'projects') b.update('projects', rec.id, { deletedAt: (rec as { deletedAt: Millis | null }).deletedAt ?? now });
      else b.remove(e, rec.id);
    }
  }
  const s = file.settings;
  if (s.timeZone !== cur.settings.timeZone || s.dayStart !== cur.settings.dayStart || s.dayEnd !== cur.settings.dayEnd || !same(s.workDays, cur.settings.workDays)) {
    b.setSettings({ ...cur.settings, timeZone: s.timeZone, dayStart: s.dayStart, dayEnd: s.dayEnd, workDays: s.workDays });
  }
  const tx = b.build();
  return tx.puts.length || tx.removes.length || tx.settings ? tx : null;
}

// ───────── 다른 기기의 변경 반영 ─────────

/**
 * 다른 기기의 변경을 반영한 기기 트랜잭션을 만든다. 내용이 같은 레코드는 건드리지 않는다.
 * 바뀐 레코드는 기기의 버전(rev)을 올리므로, 그 레코드에 대한 이 기기의 직전 ‘실행 취소’는 막힌다 (명세 5.5).
 */
export function materializeTx(db: Db, reps: Replicas, keys: Iterable<string>, now: Millis): Tx | null {
  const b = new TxBuilder(db, now);
  let any = false;
  for (const k of keys) {
    const r = reps[k];
    if (!r) continue;
    const rec = materialize(r);
    if (r.e === 'settings') {
      if (rec && content({ ...db.settings, ...rec }) !== content(db.settings as unknown as Record<string, unknown>)) {
        b.setSettings({ ...db.settings, ...(rec as Partial<Settings>) });
        any = true;
      }
      continue;
    }
    const e = r.e;
    const cur = db[e][r.id] as unknown as Record<string, unknown> | undefined;
    if (!rec) {
      if (cur) {
        b.remove(e, r.id);
        any = true;
      }
      continue;
    }
    if (cur && content(cur) === content(rec)) continue;
    const next: Record<string, unknown> = { ...rec, updatedAt: now, rev: ((cur?.rev as number | undefined) ?? (db.tombstones[r.id] ? 1 : 0)) + 1 };
    if (!next.conflicts) delete next.conflicts;
    b.create(e, next as unknown as AnyRecord as never);
    any = true;
  }
  return any ? b.build() : null;
}

/** 다른 기기의 묶음들을 반영한다. 돌려준 tx 를 기기에 저장하면 화면과 머리 집합이 맞는다. */
export function applyRemote(
  db: Db,
  reps: Replicas,
  rows: { ops: Op[] }[],
  now: Millis,
): { reps: Replicas; touched: Set<string>; tx: Tx | null; maxClock?: Clock } {
  const ops = rows.flatMap((r) => r.ops);
  const { reps: next, touched } = applyOps(reps, ops);
  let m: Clock | undefined;
  for (const o of ops) m = maxClock(m, o.c);
  return { reps: next, touched, tx: touched.size ? materializeTx(db, next, touched, now) : null, maxClock: m };
}

/**
 * 병합 뒤 정리 (명세 6.3). 여러 기기의 변경이 합쳐지며 생길 수 있는 끊긴 연결을 고친다.
 * - 삭제된 프로젝트에 다른 기기에서 추가한 작업은 수신함에 둔다 (프로젝트와 함께 휴지통에 들어간 작업은 그대로).
 * - 없어진 영역·섹션 지정은 푼다.
 * - 작업이 없거나 휴지통에 있으면 그 시간 블록을 지운다.
 * 이 정리도 보통 변경으로 저장해 다른 기기에 보낸다.
 */
export function repairTx(db: Db, now: Millis): Tx | null {
  const b = new TxBuilder(db, now);
  let any = false;
  for (const t of Object.values(db.tasks) as Task[]) {
    if (t.deletedAt) continue;
    const patch: Partial<Task> = {};
    if (t.projectId) {
      const p = db.projects[t.projectId];
      if (!p || p.deletedAt) Object.assign(patch, { projectId: null, sectionId: null, areaId: null, status: t.completedAt ? t.status : 'inbox' });
    }
    if (t.sectionId && patch.sectionId === undefined && !db.sections[t.sectionId]) patch.sectionId = null;
    if (t.areaId && !db.areas[t.areaId] && patch.areaId === undefined) patch.areaId = null;
    if (Object.keys(patch).length) {
      b.update('tasks', t.id, patch);
      any = true;
    }
  }
  for (const p of Object.values(db.projects)) {
    if (p.areaId && !db.areas[p.areaId]) {
      b.update('projects', p.id, { areaId: null });
      any = true;
    }
  }
  for (const blk of Object.values(db.timeBlocks)) {
    const t = db.tasks[blk.taskId];
    if (!t || t.deletedAt) {
      b.remove('timeBlocks', blk.id);
      any = true;
    }
  }
  return any ? b.build() : null;
}

/** 기기 데이터와 계정 데이터의 항목 수 (처음 켤 때 보여 준다) */
export function liveCounts(db: Db): { tasks: number; projects: number; events: number; total: number } {
  const tasks = Object.values(db.tasks).filter((t) => !t.deletedAt).length;
  const projects = Object.values(db.projects).filter((p) => !p.deletedAt).length;
  const events = Object.keys(db.events).length;
  return { tasks, projects, events, total: tasks + projects + events + Object.keys(db.areas).length };
}

/** 머리 집합 전체에서 Db 를 만든다 (계정 데이터 미리 보기·바꾸기) */
export function dbFromReplicas(reps: Replicas, base: Db, now: Millis): Db {
  const out: Db = { tasks: {}, projects: {}, areas: {}, sections: {}, timeBlocks: {}, events: {}, tombstones: {}, settings: base.settings };
  for (const r of Object.values(reps)) {
    const rec = materialize(r);
    if (!rec) continue;
    if (r.e === 'settings') {
      out.settings = { ...base.settings, ...(rec as Partial<Settings>), updatedAt: now, rev: base.settings.rev + 1 };
      continue;
    }
    if (!rec.conflicts) delete rec.conflicts;
    (out[r.e] as Record<string, unknown>)[r.id] = { ...rec, updatedAt: now, rev: 1 };
  }
  return out;
}
