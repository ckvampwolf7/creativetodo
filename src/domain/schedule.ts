/** 하루 시간표 조회 (명세 4장 '날짜와 시간', '진행 중, 이월, 완료') */
import { addDays, weekday } from './dates';
import type { CalEvent, Db, ISODate, Millis, Task, TimeBlock } from './types';
import { MINUTE, fromZoned, overlaps, toZoned } from './zoned';

export interface Occurrence {
  eventId: string;
  /** 원래 발생 날짜 (반복 약속의 ‘이번만’ 키) */
  date: ISODate;
  title: string;
  start: Millis;
  end: Millis;
  recurring: boolean;
  changed: boolean;
}

/** 약속이 그 날짜에 발생하면 구간을 돌려준다 */
export function occurrenceOn(ev: CalEvent, date: ISODate, tz: string): Occurrence | null {
  const s = toZoned(ev.start, tz);
  if (!ev.repeat) {
    if (s.date !== date) return null;
    return { eventId: ev.id, date, title: ev.title, start: ev.start, end: ev.end, recurring: false, changed: false };
  }
  if (date < s.date) return null;
  if (ev.repeat.until && date > ev.repeat.until) return null;
  if (!ev.repeat.weekdays.includes(weekday(date))) return null;
  const o = ev.overrides[date];
  if (o?.cancelled) return null;
  const e = toZoned(ev.end, tz);
  const startMs = fromZoned(date, s.minutes, tz);
  const endDays = Math.round((Date.UTC(...ymd(e.date)) - Date.UTC(...ymd(s.date))) / 86_400_000);
  const endMs = fromZoned(addDays(date, endDays), e.minutes, tz);
  return {
    eventId: ev.id,
    date,
    title: ev.title,
    start: o?.start ?? startMs,
    end: o?.end ?? endMs,
    recurring: true,
    changed: !!(o?.start || o?.end),
  };
}

/**
 * from 이후(포함) 첫 회차. 반복이 끝났거나 1년 안에 회차가 없으면 마지막으로 알 수 있는 날짜(처음 날짜)를 돌려준다.
 * 검색 결과에서 약속을 열 때 쓴다.
 */
export function nextOccurrence(ev: CalEvent, from: ISODate, tz: string): Occurrence {
  const first = toZoned(ev.start, tz).date;
  if (ev.repeat) {
    let d = from > first ? from : first;
    for (let i = 0; i < 371; i++, d = addDays(d, 1)) {
      if (ev.repeat.until && d > ev.repeat.until) break;
      const o = occurrenceOn(ev, d, tz);
      if (o) return o;
    }
  }
  return { eventId: ev.id, date: first, title: ev.title, start: ev.start, end: ev.end, recurring: !!ev.repeat, changed: false };
}

function ymd(d: ISODate): [number, number, number] {
  const [y, m, day] = d.split('-').map(Number);
  return [y, m - 1, day];
}

export function occurrencesOn(db: Db, date: ISODate): Occurrence[] {
  const tz = db.settings.timeZone;
  const out: Occurrence[] = [];
  for (const ev of Object.values(db.events)) {
    const o = occurrenceOn(ev, date, tz);
    if (o) out.push(o);
    // 전날 시작해 자정을 넘는 약속
    const prev = occurrenceOn(ev, addDays(date, -1), tz);
    if (prev && toZoned(prev.end - 1, tz).date === date && toZoned(prev.start, tz).date !== date) out.push(prev);
  }
  return out.sort((a, b) => a.start - b.start);
}

export function blockDate(db: Db, b: TimeBlock): ISODate {
  return toZoned(b.start, db.settings.timeZone).date;
}

/**
 * 화면과 계산에 쓰는 유효한 블록.
 * 지난 날짜의 미완료 작업 블록은 이월된 것으로 보고 해제된 것처럼 다룬다 (저장값은 바꾸지 않는다).
 */
export function activeBlock(db: Db, task: Task, today: ISODate): TimeBlock | null {
  if (task.deletedAt) return null;
  const b = db.timeBlocks[task.id];
  if (!b) return null;
  if (!task.completedAt && blockDate(db, b) < today) return null;
  return b;
}

/** 진행 중 표시는 시간 블록이 유효할 때만 의미가 있다 */
export function isInProgress(db: Db, task: Task, today: ISODate): boolean {
  return !!task.inProgressAt && !task.completedAt && !!activeBlock(db, task, today);
}

export interface DayBlock {
  task: Task;
  block: TimeBlock;
}

/** 그 날짜의 시간 블록 (삭제된 작업 제외) */
export function blocksOn(db: Db, date: ISODate, today: ISODate): DayBlock[] {
  const out: DayBlock[] = [];
  for (const b of Object.values(db.timeBlocks)) {
    const task = db.tasks[b.taskId];
    if (!task || task.deletedAt) continue;
    if (blockDate(db, b) !== date) continue;
    if (!activeBlock(db, task, today)) continue;
    out.push({ task, block: b });
  }
  return out.sort((a, b) => a.block.start - b.block.start);
}

export type DayItem =
  | { kind: 'event'; occ: Occurrence; start: Millis; end: Millis; conflict: boolean }
  | { kind: 'block'; task: Task; block: TimeBlock; start: Millis; end: Millis; conflict: boolean; inProgress: boolean; late: boolean };

/** 하루 시간표 항목과 겹침 표시 */
export function dayItems(db: Db, date: ISODate, today: ISODate, now: Millis): DayItem[] {
  const items: DayItem[] = [
    ...occurrencesOn(db, date).map((occ) => ({ kind: 'event' as const, occ, start: occ.start, end: occ.end, conflict: false })),
    ...blocksOn(db, date, today).map(({ task, block }) => ({
      kind: 'block' as const,
      task,
      block,
      start: block.start,
      end: block.end,
      conflict: false,
      inProgress: isInProgress(db, task, today),
      late: !task.completedAt && !task.inProgressAt && block.start < now,
    })),
  ].sort((a, b) => a.start - b.start || a.end - b.end);
  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++) {
      if (items[j].start >= items[i].end) break;
      if (overlaps(items[i], items[j])) {
        // 완료한 작업의 지난 블록끼리는 문제가 아니다
        const done = (x: DayItem) => x.kind === 'block' && !!x.task.completedAt;
        if (done(items[i]) && done(items[j])) continue;
        items[i].conflict = true;
        items[j].conflict = true;
      }
    }
  }
  return items;
}

export interface DayAlert {
  conflicts: number;
  late: number;
}

/** 재배치를 권할 상황: 작업과 겹치는 일정, 시작 시각이 지난 미완료 작업 (자동으로 실행하지 않는다) */
export function dayAlert(items: DayItem[]): DayAlert {
  let conflicts = 0;
  let late = 0;
  for (const it of items) {
    if (it.kind !== 'block' || it.task.completedAt) continue;
    if (it.conflict) conflicts++;
    if (it.late) late++;
  }
  return { conflicts, late };
}

export function minutesBetween(a: Millis, b: Millis): number {
  return Math.round((b - a) / MINUTE);
}
