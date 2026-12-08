/** 목록 조회 (명세 2장). 모든 목록은 같은 레코드를 조회하며 ID 기준으로 한 번씩만 보여 준다. */
import { addDays, diffDays, minDate } from './dates';
import { activeBlock, blockDate, occurrencesOn, type Occurrence } from './schedule';
import type { CalEvent, Db, ISODate, Project, Section, Task } from './types';

export function byOrder(a: Task, b: Task): number {
  return a.order - b.order || a.createdAt - b.createdAt;
}

export function isLive(t: Task): boolean {
  return !t.deletedAt;
}

export function isOpen(t: Task): boolean {
  return !t.deletedAt && !t.completedAt;
}

/** 작업 마감일과 프로젝트 마감일 중 이른 쪽 */
export function effectiveDeadline(db: Db, t: Task): ISODate | null {
  const p = t.projectId ? db.projects[t.projectId] : undefined;
  return minDate(t.deadline, p && !p.deletedAt ? p.deadline : null);
}

/** 작업이 실제로 속한 영역 (프로젝트에 있으면 프로젝트의 영역) */
export function taskAreaId(db: Db, t: Task): string | null {
  if (t.projectId) return db.projects[t.projectId]?.areaId ?? null;
  return t.areaId;
}

export function inboxTasks(db: Db): Task[] {
  return Object.values(db.tasks)
    .filter((t) => isOpen(t) && t.status === 'inbox')
    .sort(byOrder);
}

export interface TodayEntry {
  task: Task;
  /** 지난 실행일에서 이월된 일수 (0 이면 이월 아님) */
  carriedDays: number;
  /** 오늘까지(또는 이미 지난) 마감 */
  dueToday: boolean;
  overdue: boolean;
}

/** 오늘: 오늘 실행할 일 + 이월된 일 + 오늘까지 마감인 미완료 항목 */
export function todayEntries(db: Db, today: ISODate): TodayEntry[] {
  const out: TodayEntry[] = [];
  for (const t of Object.values(db.tasks)) {
    if (!isOpen(t)) continue;
    const dl = effectiveDeadline(db, t);
    const doing = !!t.doDate && t.doDate <= today;
    const due = !!dl && dl <= today;
    if (!doing && !due) continue;
    out.push({
      task: t,
      carriedDays: t.doDate && t.doDate < today ? diffDays(t.doDate, today) : 0,
      dueToday: due,
      overdue: !!dl && dl < today,
    });
  }
  return out.sort((a, b) => byOrder(a.task, b.task));
}

/**
 * 그 날짜의 ‘시간 미정’: 시간표에 블록이 없는 작업.
 * 오늘은 이월·당일 마감을 포함한 오늘 목록에서, 다른 날은 그날이 실행일인 작업에서 고른다.
 */
export function untimedEntries(db: Db, date: ISODate, today: ISODate): TodayEntry[] {
  const onDate = (t: Task) => {
    const b = activeBlock(db, t, today);
    return !!b && blockDate(db, b) === date;
  };
  if (date === today) return todayEntries(db, today).filter((e) => !onDate(e.task));
  return Object.values(db.tasks)
    .filter((t) => isOpen(t) && t.doDate === date && !onDate(t))
    .sort(byOrder)
    .map((task) => ({ task, carriedDays: 0, dueToday: false, overdue: false }));
}

export interface UpcomingEntry {
  task: Task;
  date: ISODate;
  isDo: boolean;
  isDeadline: boolean;
}

export interface UpcomingDay {
  date: ISODate;
  entries: UpcomingEntry[];
  /** 그날의 약속 (반복 회차 포함) */
  events: Occurrence[];
}

/** 예정에 약속을 보여 줄 기간 */
export const UPCOMING_EVENT_DAYS = 14;

/** 예정: 미래의 실행일·마감을 날짜순으로. 실행과 마감이 다른 날이면 각각 표시한다. */
export function upcomingDays(db: Db, today: ISODate): UpcomingDay[] {
  const map = new Map<ISODate, UpcomingEntry[]>();
  const push = (e: UpcomingEntry) => {
    const list = map.get(e.date) ?? [];
    list.push(e);
    map.set(e.date, list);
  };
  for (const t of Object.values(db.tasks)) {
    if (!isOpen(t)) continue;
    const dl = effectiveDeadline(db, t);
    const doFuture = !!t.doDate && t.doDate > today;
    const dlFuture = !!dl && dl > today;
    if (doFuture && dlFuture && t.doDate === dl) push({ task: t, date: dl!, isDo: true, isDeadline: true });
    else {
      if (doFuture) push({ task: t, date: t.doDate!, isDo: true, isDeadline: false });
      if (dlFuture) push({ task: t, date: dl!, isDo: false, isDeadline: true });
    }
  }
  const events = new Map<ISODate, Occurrence[]>();
  for (let i = 1; i <= UPCOMING_EVENT_DAYS; i++) {
    const d = addDays(today, i);
    const occ = occurrencesOn(db, d).filter((o) => o.date === d);
    if (occ.length) {
      events.set(d, occ);
      if (!map.has(d)) map.set(d, []);
    }
  }
  return [...map.entries()]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([date, entries]) => ({ date, entries: entries.sort((a, b) => byOrder(a.task, b.task)), events: events.get(date) ?? [] }));
}

/** 언제든지: 분류가 끝난 미완료 작업 중 지금 착수할 수 있는 일 (미래 실행일·보류 제외) */
export function anytimeTasks(db: Db, today: ISODate): Task[] {
  return Object.values(db.tasks)
    .filter((t) => isOpen(t) && t.status === 'active' && (!t.doDate || t.doDate <= today))
    .filter((t) => {
      const p = t.projectId ? db.projects[t.projectId] : undefined;
      return !p || !p.completedAt;
    })
    .sort(byOrder);
}

export function somedayTasks(db: Db): Task[] {
  return Object.values(db.tasks)
    .filter((t) => isOpen(t) && t.status === 'someday')
    .sort(byOrder);
}

export type LogbookEntry = { kind: 'task'; task: Task; at: number } | { kind: 'project'; project: Project; at: number };

/** 완료 기록: 완료 시각 역순 */
export function logbook(db: Db): LogbookEntry[] {
  const out: LogbookEntry[] = [];
  for (const t of Object.values(db.tasks)) if (isLive(t) && t.completedAt) out.push({ kind: 'task', task: t, at: t.completedAt });
  for (const p of Object.values(db.projects)) if (!p.deletedAt && p.completedAt) out.push({ kind: 'project', project: p, at: p.completedAt });
  return out.sort((a, b) => b.at - a.at);
}

export function liveProjects(db: Db): Project[] {
  return Object.values(db.projects)
    .filter((p) => !p.deletedAt)
    .sort((a, b) => a.order - b.order || a.createdAt - b.createdAt);
}

export function activeProjects(db: Db): Project[] {
  return liveProjects(db).filter((p) => !p.completedAt);
}

export function sectionsOf(db: Db, projectId: string): Section[] {
  return Object.values(db.sections)
    .filter((s) => s.projectId === projectId)
    .sort((a, b) => a.order - b.order || a.createdAt - b.createdAt);
}

export interface ProjectView {
  project: Project;
  /** 섹션 없음 */
  unsectioned: Task[];
  sections: { section: Section; tasks: Task[] }[];
  completed: Task[];
}

export function projectView(db: Db, projectId: string): ProjectView | null {
  const project = db.projects[projectId];
  if (!project) return null;
  const tasks = Object.values(db.tasks).filter((t) => t.projectId === projectId && isLive(t));
  const open = tasks.filter((t) => !t.completedAt).sort(byOrder);
  const sections = sectionsOf(db, projectId).map((section) => ({ section, tasks: open.filter((t) => t.sectionId === section.id) }));
  const sectionIds = new Set(sections.map((s) => s.section.id));
  return {
    project,
    unsectioned: open.filter((t) => !t.sectionId || !sectionIds.has(t.sectionId)),
    sections,
    completed: tasks.filter((t) => t.completedAt).sort((a, b) => (b.completedAt ?? 0) - (a.completedAt ?? 0)),
  };
}

export interface AreaView {
  projects: Project[];
  tasks: Task[];
}

export function areaView(db: Db, areaId: string): AreaView {
  return {
    projects: activeProjects(db).filter((p) => p.areaId === areaId),
    tasks: Object.values(db.tasks)
      .filter((t) => isOpen(t) && !t.projectId && t.areaId === areaId && t.status !== 'someday')
      .sort(byOrder),
  };
}

export type TrashEntry = { kind: 'task'; task: Task; at: number } | { kind: 'project'; project: Project; tasks: Task[]; at: number };

/** 휴지통: 함께 삭제된 작업은 프로젝트 아래에 묶는다 */
export function trashEntries(db: Db): TrashEntry[] {
  const out: TrashEntry[] = [];
  for (const p of Object.values(db.projects)) {
    if (!p.deletedAt) continue;
    out.push({ kind: 'project', project: p, tasks: Object.values(db.tasks).filter((t) => t.deletedWithProjectId === p.id), at: p.deletedAt });
  }
  for (const t of Object.values(db.tasks)) {
    if (t.deletedAt && !t.deletedWithProjectId) out.push({ kind: 'task', task: t, at: t.deletedAt });
  }
  return out.sort((a, b) => b.at - a.at);
}

export interface Counts {
  inbox: number;
  today: number;
}

export function sidebarCounts(db: Db, today: ISODate): Counts {
  return { inbox: inboxTasks(db).length, today: todayEntries(db, today).length };
}

// ───────── 담당자 ─────────

/** 프로젝트 작업에 붙은 담당자 이름 (화면 언어의 사전순, 기본 가나다순) */
export function assigneesOf(db: Db, projectId: string, locale = 'ko'): string[] {
  const names = new Set<string>();
  for (const t of Object.values(db.tasks)) if (t.projectId === projectId && isLive(t) && t.assignee) names.add(t.assignee);
  return [...names].sort((a, b) => a.localeCompare(b, locale));
}

// ───────── 검색 ─────────

export type SearchHit =
  | { kind: 'task'; task: Task; inTitle: boolean }
  | { kind: 'project'; project: Project; inTitle: boolean }
  | { kind: 'event'; event: CalEvent; inTitle: boolean };

export function normalizeQuery(q: string): string[] {
  return q.normalize('NFC').toLowerCase().split(/\s+/).filter(Boolean);
}

function matches(terms: string[], title: string, body: string): { hit: boolean; inTitle: boolean } {
  const tl = title.normalize('NFC').toLowerCase();
  const all = `${tl}\n${body.normalize('NFC').toLowerCase()}`;
  const hit = terms.every((t) => all.includes(t));
  return { hit, inTitle: hit && terms.every((t) => tl.includes(t)) };
}

/**
 * 검색 (명세 2장): 작업·프로젝트·약속의 제목과 메모(프로젝트는 문서)에서 모든 단어를 포함한 항목.
 * 휴지통 항목은 제외한다. 제목에 맞은 것, 미완료, 최근 변경 순.
 */
export function search(db: Db, query: string, limit = 100): SearchHit[] {
  const terms = normalizeQuery(query);
  if (terms.length === 0) return [];
  const hits: { hit: SearchHit; done: boolean; at: number }[] = [];
  for (const t of Object.values(db.tasks)) {
    if (t.deletedAt) continue;
    const m = matches(terms, t.title, t.notes);
    if (m.hit) hits.push({ hit: { kind: 'task', task: t, inTitle: m.inTitle }, done: !!t.completedAt, at: t.updatedAt });
  }
  for (const p of Object.values(db.projects)) {
    if (p.deletedAt) continue;
    const m = matches(terms, p.name, p.doc);
    if (m.hit) hits.push({ hit: { kind: 'project', project: p, inTitle: m.inTitle }, done: !!p.completedAt, at: p.updatedAt });
  }
  for (const e of Object.values(db.events)) {
    const m = matches(terms, e.title, e.notes);
    if (m.hit) hits.push({ hit: { kind: 'event', event: e, inTitle: m.inTitle }, done: false, at: e.updatedAt });
  }
  return hits
    .sort((a, b) => Number(b.hit.inTitle) - Number(a.hit.inTitle) || Number(a.done) - Number(b.done) || b.at - a.at)
    .slice(0, limit)
    .map((h) => h.hit);
}
