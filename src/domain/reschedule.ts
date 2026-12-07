/**
 * 일정 재배치 (명세 5장). 현재 시각을 주입받는 순수 함수이며, 미리보기(planReschedule)와 저장(applyPlan)을 분리한다.
 *
 * 지킬 것: 마감일, 고정 약속, 잠근·진행 중·완료한 작업은 바꾸지 않는다. 영향 없는 작업은 원래 시각에 두고
 * 앞당기지 않는다(당일 마감 우선만 예외). 작업을 나누거나 계획 가능 시간을 넘기지 않는다. 다른 날로는 제안만 한다.
 */
import { addDays, dateIn, weekday } from './dates';
import { TxBuilder } from './db';
import { blocksOn, isInProgress, occurrencesOn } from './schedule';
import type { Db, ISODate, Millis, Tx } from './types';
import { effectiveDeadline } from './views';
import { MINUTE, ceil5, dayWindow, overlaps, toZoned } from './zoned';

export interface Interval {
  start: Millis;
  end: Millis;
}

export type FixedKind = 'event' | 'locked' | 'inProgress' | 'done';

export interface FixedItem extends Interval {
  kind: FixedKind;
  /** 약속이면 약속 ID, 작업이면 작업 ID */
  id: string;
  title: string;
}

export interface Placement {
  taskId: string;
  from: Interval | null;
  to: Interval;
  changed: boolean;
}

export interface OtherDay {
  taskId: string;
  from: Interval | null;
  date: ISODate;
  to: Interval;
}

export type UnplacedReason = 'noRoom' | 'deadlineReached';

export interface Unplaced {
  taskId: string;
  from: Interval | null;
  reason: UnplacedReason;
}

export interface RescheduleOptions {
  date: ISODate;
  now: Millis;
  /** 시간 미정 작업 중 사용자가 고르고 소요 시간을 지정한 것 (이월 포함) */
  extra?: { taskId: string; durationMin: number }[];
  /** 종료 시각이 지난 진행 중 작업의 예상 종료 시각 */
  inProgressEnd?: Millis | null;
}

export interface Plan {
  date: ISODate;
  now: Millis;
  base: Millis;
  window: Interval;
  fixed: FixedItem[];
  /** 고정 구간끼리의 충돌 (표시만 하고 사용자가 직접 조정) */
  fixedConflicts: [FixedItem, FixedItem][];
  placed: Placement[];
  otherDay: OtherDay[];
  unplaced: Unplaced[];
  /** 대상 날짜가 유효 마감일이거나 이미 지난 작업 */
  dueOnTarget: string[];
  /** 종료가 지난 진행 중 작업: 예상 종료 시각을 묻는다 */
  inProgressOverdue: { taskId: string; blockEnd: Millis; assumedEnd: Millis } | null;
  fingerprint: string;
  error: 'pastDate' | null;
}

interface Candidate {
  taskId: string;
  from: Interval | null;
  dur: number;
  existing: boolean;
  due: boolean;
}

/** 첫 연속 빈 구간 */
export function findSlot(earliest: Millis, dur: number, occupied: Interval[], limit: Millis): Interval | null {
  let cand = earliest;
  const sorted = [...occupied].sort((a, b) => a.start - b.start);
  for (const iv of sorted) {
    if (iv.end <= cand) continue;
    if (iv.start >= cand + dur) break;
    cand = iv.end;
  }
  return cand + dur <= limit ? { start: cand, end: cand + dur } : null;
}

function isFree(iv: Interval, occupied: Interval[]): boolean {
  return occupied.every((o) => !overlaps(o, iv));
}

/** 관련 일정의 변경 감지용 지문: 약속·블록·관련 작업·계획 시간 설정의 버전 */
export function scheduleFingerprint(db: Db, taskIds: string[]): string {
  const parts: string[] = [`s${db.settings.rev}`];
  for (const e of Object.values(db.events).sort((a, b) => (a.id < b.id ? -1 : 1))) parts.push(`e${e.id}:${e.rev}`);
  for (const b of Object.values(db.timeBlocks).sort((a, c) => (a.id < c.id ? -1 : 1))) parts.push(`b${b.id}:${b.rev}`);
  for (const id of [...taskIds].sort()) parts.push(`t${id}:${db.tasks[id]?.rev ?? 'x'}`);
  let h = 5381;
  const str = parts.join('|');
  for (let i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) | 0;
  return `${parts.length}:${(h >>> 0).toString(36)}`;
}

interface RunResult {
  placed: Map<string, Interval>;
  unplaced: string[];
}

export function planReschedule(db: Db, opts: RescheduleOptions): Plan {
  const s = db.settings;
  const tz = s.timeZone;
  const { date, now } = opts;
  const today = dateIn(tz, now);
  const window = dayWindow(date, s.dayStart, s.dayEnd, tz);
  const empty: Plan = {
    date,
    now,
    base: window.start,
    window,
    fixed: [],
    fixedConflicts: [],
    placed: [],
    otherDay: [],
    unplaced: [],
    dueOnTarget: [],
    inProgressOverdue: null,
    fingerprint: '',
    error: null,
  };
  if (date < today) return { ...empty, error: 'pastDate', fingerprint: scheduleFingerprint(db, []) };

  // 기준 시각: 오늘은 현재 시각(5분 단위 올림)과 일과 시작 중 늦은 시각, 미래 날짜는 일과 시작
  const base = date === today ? Math.max(ceil5(now), window.start) : window.start;

  // 고정 구간: 고정 약속, 잠근 작업, 진행 중인 작업 (완료한 작업의 블록도 그대로 둔다)
  const fixed: FixedItem[] = [];
  for (const occ of occurrencesOn(db, date)) fixed.push({ kind: 'event', id: occ.eventId, title: occ.title, start: occ.start, end: occ.end });
  const candidates: Candidate[] = [];
  let inProgressOverdue: Plan['inProgressOverdue'] = null;
  for (const { task, block } of blocksOn(db, date, today)) {
    if (task.completedAt) {
      fixed.push({ kind: 'done', id: task.id, title: task.title, start: block.start, end: block.end });
    } else if (isInProgress(db, task, today)) {
      let end = block.end;
      if (end <= now) {
        const assumedEnd = opts.inProgressEnd && opts.inProgressEnd > now ? opts.inProgressEnd : base + 15 * MINUTE;
        inProgressOverdue = { taskId: task.id, blockEnd: block.end, assumedEnd };
        end = assumedEnd;
      }
      fixed.push({ kind: 'inProgress', id: task.id, title: task.title, start: block.start, end });
    } else if (block.locked) {
      fixed.push({ kind: 'locked', id: task.id, title: task.title, start: block.start, end: block.end });
    } else {
      const dl = effectiveDeadline(db, task);
      candidates.push({ taskId: task.id, from: { start: block.start, end: block.end }, dur: block.end - block.start, existing: true, due: !!dl && dl <= date });
    }
  }
  fixed.sort((a, b) => a.start - b.start);
  const fixedConflicts: [FixedItem, FixedItem][] = [];
  for (let i = 0; i < fixed.length; i++)
    for (let j = i + 1; j < fixed.length; j++)
      if (overlaps(fixed[i], fixed[j]) && !(fixed[i].kind === 'done' && fixed[j].kind === 'done')) fixedConflicts.push([fixed[i], fixed[j]]);

  // 시간 미정 작업: 사용자가 고르고 소요 시간을 지정한 것만
  const seen = new Set(candidates.map((c) => c.taskId));
  for (const x of opts.extra ?? []) {
    const task = db.tasks[x.taskId];
    if (!task || task.completedAt || task.deletedAt || seen.has(task.id) || !(x.durationMin > 0)) continue;
    if (fixed.some((f) => f.id === task.id)) continue;
    seen.add(task.id);
    const dl = effectiveDeadline(db, task);
    candidates.push({ taskId: task.id, from: null, dur: Math.round(x.durationMin) * MINUTE, existing: false, due: !!dl && dl <= date });
  }
  const existing = candidates.filter((c) => c.existing).sort((a, b) => a.from!.start - b.from!.start);
  const extras = candidates.filter((c) => !c.existing);
  const ordered = [...existing, ...extras];

  const occupiedOf = (r: RunResult) => [...fixed, ...r.placed.values()];

  /** 1~3번 규칙 */
  const runNormal = (list: Candidate[], start: RunResult): RunResult => {
    const placed = new Map(start.placed);
    const unplaced: string[] = [];
    let prevEnd = -Infinity;
    for (const c of list.filter((x) => x.existing)) {
      const occupied = occupiedOf({ placed, unplaced });
      const earliest = Math.max(base, c.from!.start, prevEnd);
      let slot: Interval | null = null;
      if (earliest === c.from!.start && isFree(c.from!, occupied)) slot = { ...c.from! };
      else slot = findSlot(earliest, c.dur, occupied, window.end);
      if (slot) {
        placed.set(c.taskId, slot);
        prevEnd = slot.end;
      } else unplaced.push(c.taskId);
    }
    for (const c of list.filter((x) => !x.existing)) {
      const slot = findSlot(base, c.dur, occupiedOf({ placed, unplaced }), window.end);
      if (slot) placed.set(c.taskId, slot);
      else unplaced.push(c.taskId);
    }
    return { placed, unplaced };
  };

  const dueSet = new Set(candidates.filter((c) => c.due).map((c) => c.taskId));
  const countDue = (r: RunResult) => [...r.placed.keys()].filter((id) => dueSet.has(id)).length;
  const byId = new Map(candidates.map((c) => [c.taskId, c]));

  let result = runNormal(ordered, { placed: new Map(), unplaced: [] });

  // 4. 당일 마감 우선
  if (result.unplaced.some((id) => dueSet.has(id))) {
    // 먼저 기준 시각 이후의 남은 빈 구간에 넣는다 (원래 시작보다 앞당길 수 있다)
    const step1: RunResult = { placed: new Map(result.placed), unplaced: [] };
    for (const id of result.unplaced) {
      const c = byId.get(id)!;
      const slot = c.due ? findSlot(base, c.dur, occupiedOf(step1), window.end) : null;
      if (slot) step1.placed.set(id, slot);
      else step1.unplaced.push(id);
    }
    result = step1;
    if (step1.unplaced.some((id) => dueSet.has(id))) {
      // 그래도 자리가 없으면 당일 마감 작업을 기준 시각부터 먼저 배치하고 나머지를 1~3번 규칙으로 배치한다
      const first: RunResult = { placed: new Map(), unplaced: [] };
      for (const c of ordered.filter((x) => x.due)) {
        const slot = findSlot(base, c.dur, occupiedOf(first), window.end);
        if (slot) first.placed.set(c.taskId, slot);
        else first.unplaced.push(c.taskId);
      }
      const rest = runNormal(
        ordered.filter((x) => !x.due),
        first,
      );
      const alt: RunResult = { placed: rest.placed, unplaced: [...first.unplaced, ...rest.unplaced] };
      // 배치되는 당일 마감 작업이 더 많아질 때만 이 결과를 쓴다
      if (countDue(alt) > countDue(step1)) result = alt;
    }
  }

  const placed: Placement[] = [];
  for (const c of ordered) {
    const to = result.placed.get(c.taskId);
    if (!to) continue;
    placed.push({ taskId: c.taskId, from: c.from, to, changed: !c.from || c.from.start !== to.start || c.from.end !== to.end });
  }

  // 5.4 다른 날짜 제안: 유효 마감일이 이른 작업부터, 같으면 원래 순서로
  const unplacedOrdered = ordered.filter((c) => result.unplaced.includes(c.taskId));
  const order = new Map(unplacedOrdered.map((c, i) => [c.taskId, i]));
  unplacedOrdered.sort((a, b) => {
    const da = effectiveDeadline(db, db.tasks[a.taskId]);
    const dbb = effectiveDeadline(db, db.tasks[b.taskId]);
    if (da !== dbb) {
      if (!da) return 1;
      if (!dbb) return -1;
      return da < dbb ? -1 : 1;
    }
    return order.get(a.taskId)! - order.get(b.taskId)!;
  });
  const suggested: Interval[] = [];
  const otherDay: OtherDay[] = [];
  const unplaced: Unplaced[] = [];
  const movingIds = new Set(candidates.map((c) => c.taskId));
  for (const c of unplacedOrdered) {
    const dl = effectiveDeadline(db, db.tasks[c.taskId]);
    if (dl && dl <= date) {
      unplaced.push({ taskId: c.taskId, from: c.from, reason: 'deadlineReached' });
      continue;
    }
    const lastDay = dl && dl < addDays(date, 14) ? dl : addDays(date, 14);
    let found: OtherDay | null = null;
    for (let d = addDays(date, 1); d <= lastDay && !found; d = addDays(d, 1)) {
      if (!s.workDays.includes(weekday(d))) continue;
      const w = dayWindow(d, s.dayStart, s.dayEnd, tz);
      const occ: Interval[] = [
        ...occurrencesOn(db, d),
        ...blocksOn(db, d, today)
          .filter((x) => !movingIds.has(x.task.id))
          .map((x) => x.block),
        ...suggested,
      ];
      const slot = findSlot(w.start, c.dur, occ, w.end);
      if (slot) found = { taskId: c.taskId, from: c.from, date: d, to: slot };
    }
    if (found) {
      otherDay.push(found);
      suggested.push(found.to);
    } else unplaced.push({ taskId: c.taskId, from: c.from, reason: 'noRoom' });
  }

  return {
    date,
    now,
    base,
    window,
    fixed,
    fixedConflicts,
    placed,
    otherDay,
    unplaced,
    dueOnTarget: [...dueSet],
    inProgressOverdue,
    fingerprint: scheduleFingerprint(db, [...movingIds]),
    error: null,
  };
}

export function planTaskIds(plan: Plan): string[] {
  return [...plan.placed.map((p) => p.taskId), ...plan.otherDay.map((o) => o.taskId), ...plan.unplaced.map((u) => u.taskId)];
}

/**
 * 오래된 제안인지: 미리보기 중 관련 일정이 바뀌었거나 제안한 시작 시각이 지났으면 적용하지 않고 다시 계산한다.
 */
export function isPlanStale(db: Db, plan: Plan, now: Millis): boolean {
  if (scheduleFingerprint(db, planTaskIds(plan)) !== plan.fingerprint) return true;
  for (const p of plan.placed) if (p.changed && p.to.start < now) return true;
  for (const o of plan.otherDay) if (o.to.start < now) return true;
  return false;
}

export type OtherDayChoice = { kind: 'move' } | { kind: 'unschedule' } | { kind: 'pick'; start: Millis; end: Millis };

/** 미리보기를 한 트랜잭션으로 저장한다: 블록과 실행일을 함께 바꾼다 (마감일은 건드리지 않는다). */
export function applyPlan(db: Db, plan: Plan, choices: Record<string, OtherDayChoice>, now: Millis): Tx | null {
  if (plan.error) return null;
  const tz = db.settings.timeZone;
  const b = new TxBuilder(db, now);
  const put = (taskId: string, iv: Interval) => {
    const cur = db.timeBlocks[taskId];
    if (cur) b.update('timeBlocks', taskId, { start: iv.start, end: iv.end });
    else b.create('timeBlocks', { id: taskId, taskId, start: iv.start, end: iv.end, locked: false, createdAt: now, updatedAt: now, rev: db.tombstones[taskId] ? 2 : 1 });
    b.update('tasks', taskId, { doDate: toZoned(iv.start, tz).date, durationMin: Math.round((iv.end - iv.start) / MINUTE), status: 'active' });
  };
  const release = (taskId: string, durMin: number | null) => {
    b.remove('timeBlocks', taskId);
    const patch: Record<string, unknown> = { doDate: plan.date, status: 'active' };
    if (durMin) patch.durationMin = durMin;
    b.update('tasks', taskId, patch);
  };
  for (const p of plan.placed) if (p.changed) put(p.taskId, p.to);
  if (plan.inProgressOverdue) {
    const id = plan.inProgressOverdue.taskId;
    const blk = db.timeBlocks[id];
    if (blk) {
      b.update('timeBlocks', id, { end: plan.inProgressOverdue.assumedEnd });
      b.update('tasks', id, { durationMin: Math.round((plan.inProgressOverdue.assumedEnd - blk.start) / MINUTE) });
    }
  }
  for (const o of plan.otherDay) {
    const choice = choices[o.taskId] ?? { kind: 'move' };
    const durMin = Math.round((o.to.end - o.to.start) / MINUTE);
    if (choice.kind === 'move') put(o.taskId, o.to);
    else if (choice.kind === 'pick') put(o.taskId, { start: choice.start, end: choice.end });
    else release(o.taskId, durMin);
  }
  for (const u of plan.unplaced) {
    const choice = choices[u.taskId];
    if (choice?.kind === 'pick') put(u.taskId, { start: choice.start, end: choice.end });
    else release(u.taskId, u.from ? Math.round((u.from.end - u.from.start) / MINUTE) : null);
  }
  return b.build();
}

export interface PlanSummary {
  moved: number;
  toDays: { date: ISODate; count: number }[];
  unplaced: number;
  dueUnplaced: string[];
}

export function summarize(plan: Plan): PlanSummary {
  const toDays = new Map<ISODate, number>();
  for (const o of plan.otherDay) toDays.set(o.date, (toDays.get(o.date) ?? 0) + 1);
  const due = new Set(plan.dueOnTarget);
  return {
    moved: plan.placed.filter((p) => p.changed).length,
    toDays: [...toDays.entries()].sort().map(([date, count]) => ({ date, count })),
    unplaced: plan.unplaced.length,
    dueUnplaced: [...plan.unplaced.map((u) => u.taskId), ...plan.otherDay.map((o) => o.taskId)].filter((id) => due.has(id)),
  };
}
