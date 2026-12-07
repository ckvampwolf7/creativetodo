/** JSON 백업·복원 (명세 4장 '저장과 백업'). 웹과 Android 가 같은 형식을 쓴다. */
import { APP_NAME, BACKUP_FORMAT, BACKUP_FORMAT_VERSION, DATA_SCHEMA_VERSION } from '../config/app';
import { isISODate } from './dates';
import { emptyDb } from './db';
import { migrateRecords } from './migrate';
import type { Area, CalEvent, Db, EntityName, Millis, Project, Section, Settings, Task, TimeBlock, Tombstone } from './types';
import { ENTITY_NAMES } from './types';

export interface BackupFile {
  format: typeof BACKUP_FORMAT;
  formatVersion: number;
  schemaVersion: number;
  exportedAt: string;
  data: {
    tasks: Task[];
    projects: Project[];
    areas: Area[];
    sections: Section[];
    timeBlocks: TimeBlock[];
    events: CalEvent[];
    tombstones: Tombstone[];
    settings: Settings;
  };
}

export function exportBackup(db: Db, now: Millis): BackupFile {
  return {
    format: BACKUP_FORMAT,
    formatVersion: BACKUP_FORMAT_VERSION,
    schemaVersion: DATA_SCHEMA_VERSION,
    exportedAt: new Date(now).toISOString(),
    data: {
      tasks: Object.values(db.tasks),
      projects: Object.values(db.projects),
      areas: Object.values(db.areas),
      sections: Object.values(db.sections),
      timeBlocks: Object.values(db.timeBlocks),
      events: Object.values(db.events),
      tombstones: Object.values(db.tombstones),
      settings: db.settings,
    },
  };
}

export function backupFileName(now: Millis, prefix = APP_NAME): string {
  const d = new Date(now);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${prefix}-backup-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}.json`;
}

export type ParseResult = { ok: true; db: Db; counts: Record<EntityName, number> } | { ok: false; error: string };

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === 'string';
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isNullable = <T>(v: unknown, f: (x: unknown) => x is T) => v === null || f(v);
const isDateOrNull = (v: unknown) => v === null || isISODate(v);

function checkMeta(r: Obj): boolean {
  return isStr(r.id) && r.id.length > 0 && isNum(r.createdAt) && isNum(r.updatedAt) && isNum(r.rev);
}

const validators: Record<EntityName, (r: Obj) => boolean> = {
  tasks: (r) =>
    checkMeta(r) &&
    isStr(r.title) &&
    isStr(r.notes) &&
    (r.status === 'inbox' || r.status === 'active' || r.status === 'someday') &&
    isNullable(r.areaId, isStr) &&
    isNullable(r.projectId, isStr) &&
    isNullable(r.sectionId, isStr) &&
    isNullable(r.assignee, isStr) &&
    isDateOrNull(r.doDate) &&
    isDateOrNull(r.deadline) &&
    isNullable(r.durationMin, isNum) &&
    Array.isArray(r.checklist) &&
    r.checklist.every((c) => isObj(c) && isStr(c.id) && isStr(c.title) && typeof c.done === 'boolean') &&
    isNum(r.order) &&
    isNullable(r.inProgressAt, isNum) &&
    isNullable(r.completedAt, isNum) &&
    isNullable(r.deletedAt, isNum) &&
    isNullable(r.deletedWithProjectId, isStr),
  projects: (r) =>
    checkMeta(r) &&
    isStr(r.name) &&
    isNullable(r.areaId, isStr) &&
    isStr(r.doc) &&
    isDateOrNull(r.deadline) &&
    Array.isArray(r.features) &&
    r.features.every((f) => f === 'doc' || f === 'board' || f === 'assignees') &&
    isNum(r.order) &&
    isNullable(r.completedAt, isNum) &&
    isNullable(r.deletedAt, isNum),
  areas: (r) => checkMeta(r) && isStr(r.name) && isNum(r.order),
  sections: (r) => checkMeta(r) && isStr(r.projectId) && isStr(r.name) && isNum(r.order),
  timeBlocks: (r) => checkMeta(r) && isStr(r.taskId) && isNum(r.start) && isNum(r.end) && r.end > r.start && typeof r.locked === 'boolean',
  events: (r) =>
    checkMeta(r) &&
    isStr(r.title) &&
    isStr(r.notes) &&
    isNum(r.start) &&
    isNum(r.end) &&
    r.end > r.start &&
    (r.repeat === null ||
      (isObj(r.repeat) &&
        Array.isArray(r.repeat.weekdays) &&
        r.repeat.weekdays.every((d) => isNum(d) && d >= 1 && d <= 7) &&
        isDateOrNull(r.repeat.until))) &&
    isObj(r.overrides) &&
    Object.entries(r.overrides).every(
      ([k, o]) => isISODate(k) && isObj(o) && (o.start === undefined || isNum(o.start)) && (o.end === undefined || isNum(o.end)) && (o.cancelled === undefined || typeof o.cancelled === 'boolean'),
    ),
};

function checkSettings(s: unknown): s is Settings {
  return (
    isObj(s) &&
    isStr(s.timeZone) &&
    isStr(s.dayStart) &&
    isStr(s.dayEnd) &&
    Array.isArray(s.workDays) &&
    s.workDays.every((d) => isNum(d) && d >= 1 && d <= 7) &&
    isNum(s.updatedAt) &&
    isNum(s.rev)
  );
}

/** 백업 파일을 검사한다. 잘못된 파일이면 아무것도 바꾸지 않도록 오류만 돌려준다. */
export function parseBackup(text: string): ParseResult {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, error: 'notJson' };
  }
  if (!isObj(raw) || raw.format !== BACKUP_FORMAT) return { ok: false, error: 'wrongFormat' };
  if (!isNum(raw.formatVersion) || raw.formatVersion > BACKUP_FORMAT_VERSION) return { ok: false, error: 'newerVersion' };
  const schemaVersion = isNum(raw.schemaVersion) ? raw.schemaVersion : 1;
  if (schemaVersion > DATA_SCHEMA_VERSION) return { ok: false, error: 'newerVersion' };
  if (!isObj(raw.data)) return { ok: false, error: 'wrongFormat' };
  const data = migrateRecords(raw.data, schemaVersion);

  const db: Db = emptyDb();
  for (const e of ENTITY_NAMES) {
    const list = data[e];
    if (!Array.isArray(list)) return { ok: false, error: 'wrongFormat' };
    for (const r of list) {
      if (!isObj(r) || !validators[e](r)) return { ok: false, error: 'badRecord' };
      if ((db[e] as Obj)[r.id as string]) return { ok: false, error: 'duplicateId' };
      (db[e] as Obj)[r.id as string] = r;
    }
  }
  const tombs = data.tombstones ?? [];
  if (!Array.isArray(tombs)) return { ok: false, error: 'wrongFormat' };
  for (const t of tombs) {
    if (!isObj(t) || !isStr(t.id) || !isNum(t.deletedAt) || !ENTITY_NAMES.includes(t.entity as EntityName)) return { ok: false, error: 'badRecord' };
    db.tombstones[t.id] = t as unknown as Tombstone;
  }
  if (data.settings !== undefined) {
    if (!checkSettings(data.settings)) return { ok: false, error: 'badRecord' };
    db.settings = data.settings;
  }
  const counts = {} as Record<EntityName, number>;
  for (const e of ENTITY_NAMES) counts[e] = Object.keys(db[e]).length;
  return { ok: true, db, counts };
}
