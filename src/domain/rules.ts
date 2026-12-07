/**
 * 상태 규칙 (명세 4장). 모든 함수는 순수 함수이며 현재 Db 와 현재 시각을 받아 트랜잭션을 돌려준다.
 * 화면 코드는 여기서 만든 트랜잭션을 저장 계층에 넘기기만 한다.
 */
import { TxBuilder } from './db';
import { newId } from './ids';
import { activeBlock, blockDate } from './schedule';
import type { Area, CalEvent, ChecklistItem, Db, EventRepeat, ISODate, Millis, Project, ProjectFeature, Section, Settings, Task, Tx } from './types';
import { MINUTE, floorMinute, fromZoned, toZoned } from './zoned';

export type AddTarget =
  | { kind: 'inbox' }
  | { kind: 'today'; today: ISODate }
  | { kind: 'project'; projectId: string; sectionId?: string | null }
  | { kind: 'area'; areaId: string }
  | { kind: 'anytime' }
  | { kind: 'someday' };

function nextOrder(items: { order: number }[]): number {
  let max = 0;
  for (const i of items) if (i.order > max) max = i.order;
  return max + 1;
}

export function newTask(now: Millis, fields: Partial<Task> = {}): Task {
  return {
    id: newId(),
    createdAt: now,
    updatedAt: now,
    rev: 1,
    title: '',
    notes: '',
    status: 'inbox',
    areaId: null,
    projectId: null,
    sectionId: null,
    assignee: null,
    doDate: null,
    deadline: null,
    durationMin: null,
    checklist: [],
    order: 0,
    inProgressAt: null,
    completedAt: null,
    deletedAt: null,
    deletedWithProjectId: null,
    ...fields,
  };
}

export function cleanTitle(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim();
}

/** 빠른 추가. 빈 제목이면 null */
export function addTask(db: Db, rawTitle: string, target: AddTarget, now: Millis, notes = ''): { tx: Tx; task: Task } | null {
  const title = cleanTitle(rawTitle);
  if (!title) return null;
  const b = new TxBuilder(db, now);
  const fields: Partial<Task> = { title, notes, order: nextOrder(Object.values(db.tasks)) };
  switch (target.kind) {
    case 'inbox':
      fields.status = 'inbox';
      break;
    case 'today':
      fields.status = 'active';
      fields.doDate = target.today;
      break;
    case 'anytime':
      fields.status = 'active';
      break;
    case 'someday':
      fields.status = 'someday';
      break;
    case 'project': {
      const p = db.projects[target.projectId];
      if (!p || p.deletedAt) return null;
      fields.status = 'active';
      fields.projectId = p.id;
      fields.sectionId = target.sectionId && db.sections[target.sectionId]?.projectId === p.id ? target.sectionId : null;
      break;
    }
    case 'area':
      if (!db.areas[target.areaId]) return null;
      fields.status = 'active';
      fields.areaId = target.areaId;
      break;
  }
  const task = b.create('tasks', newTask(now, fields));
  return { tx: b.build(), task };
}

export type TaskPatch = Partial<
  Pick<Task, 'title' | 'notes' | 'areaId' | 'projectId' | 'sectionId' | 'assignee' | 'doDate' | 'deadline' | 'durationMin' | 'checklist' | 'order'>
>;

/**
 * 작업 수정. 분류 규칙을 함께 적용한다.
 * - 수신함 항목에 실행일·프로젝트·영역을 지정하면 active
 * - 언젠가 항목에 실행일을 지정하면 active
 * - 프로젝트에 속하면 영역 ID 를 두지 않는다
 * - 다른 프로젝트로 옮기면 섹션만 해제한다
 */
export function updateTask(db: Db, id: string, patch: TaskPatch, now: Millis): Tx | null {
  const cur = db.tasks[id];
  if (!cur) return null;
  const next: Partial<Task> = { ...patch };
  if (next.title !== undefined) {
    const t = cleanTitle(next.title);
    if (!t) delete next.title;
    else next.title = t;
  }
  if (next.projectId !== undefined && next.projectId !== cur.projectId) {
    if (next.projectId && (!db.projects[next.projectId] || db.projects[next.projectId].deletedAt)) return null;
    if (next.sectionId === undefined) next.sectionId = null;
  }
  const projectId = next.projectId !== undefined ? next.projectId : cur.projectId;
  if (projectId) next.areaId = null;
  if (next.sectionId) {
    const s = db.sections[next.sectionId];
    if (!s || s.projectId !== projectId) next.sectionId = null;
  }
  if (next.areaId && !db.areas[next.areaId]) next.areaId = null;

  const doDate = next.doDate !== undefined ? next.doDate : cur.doDate;
  if (cur.status === 'inbox') {
    const classified =
      (next.doDate !== undefined && !!next.doDate) ||
      (next.projectId !== undefined && !!next.projectId) ||
      (next.areaId !== undefined && !!next.areaId);
    if (classified) next.status = 'active';
  } else if (cur.status === 'someday' && next.doDate !== undefined && doDate) {
    next.status = 'active';
  }
  if (next.durationMin !== undefined && next.durationMin !== null) {
    next.durationMin = Math.max(1, Math.round(next.durationMin));
  }
  const b = new TxBuilder(db, now);
  const block = db.timeBlocks[id];
  if (block) {
    // 블록 날짜와 실행일은 함께 저장한다: 실행일을 다른 날로 바꾸면 블록을 해제한다 (마감일은 그대로).
    if (next.doDate !== undefined && next.doDate !== blockDate(db, block)) {
      b.remove('timeBlocks', id);
      next.inProgressAt = null;
    } else if (next.durationMin !== undefined && next.durationMin !== null && !cur.completedAt) {
      b.update('timeBlocks', id, { end: block.start + next.durationMin * MINUTE });
    }
  }
  b.update('tasks', id, next);
  return b.build();
}

/** ‘언제든지로 보내기’ — 프로젝트나 날짜 없이 분류를 끝낸다 */
export function sendToAnytime(db: Db, id: string, now: Millis): Tx | null {
  const cur = db.tasks[id];
  if (!cur) return null;
  const b = new TxBuilder(db, now);
  b.update('tasks', id, { status: 'active' });
  return b.build();
}

/** 언젠가로 보류. 실행일(과 시간 블록)과 진행 중 표시를 해제하고 마감일은 보존한다. */
export function sendToSomeday(db: Db, id: string, now: Millis): Tx | null {
  const cur = db.tasks[id];
  if (!cur) return null;
  const b = new TxBuilder(db, now);
  b.update('tasks', id, { status: 'someday', doDate: null, inProgressAt: null });
  b.remove('timeBlocks', id);
  return b.build();
}

/**
 * 완료 처리. 블록이 끝나기 전에 완료하면 블록을 완료 시각까지로 줄이고, 시작 전에 완료하면 블록을 해제한다.
 * 남은 시간은 빈 시간이 되며 소요 분은 바꾸지 않는다.
 */
function completeIn(b: TxBuilder, db: Db, task: Task, now: Millis): void {
  b.update('tasks', task.id, { completedAt: now, inProgressAt: null });
  const block = db.timeBlocks[task.id];
  if (!block) return;
  const at = floorMinute(now);
  if (at <= block.start) b.remove('timeBlocks', task.id);
  else if (at < block.end) b.update('timeBlocks', task.id, { end: at });
}

export function completeTask(db: Db, id: string, now: Millis): Tx | null {
  const cur = db.tasks[id];
  if (!cur || cur.completedAt) return null;
  const b = new TxBuilder(db, now);
  completeIn(b, db, cur, now);
  return b.build();
}

/** 다시 열기. ID·날짜·프로젝트는 그대로이며 시간 미정으로 돌아간다. 완료된 프로젝트의 작업이면 프로젝트도 다시 연다. */
export function reopenTask(db: Db, id: string, now: Millis): Tx | null {
  const cur = db.tasks[id];
  if (!cur || !cur.completedAt) return null;
  const b = new TxBuilder(db, now);
  b.update('tasks', id, { completedAt: null });
  b.remove('timeBlocks', id);
  if (cur.projectId) {
    const p = db.projects[cur.projectId];
    if (p?.completedAt) b.update('projects', p.id, { completedAt: null });
  }
  return b.build();
}

export function deleteTask(db: Db, id: string, now: Millis): Tx | null {
  const cur = db.tasks[id];
  if (!cur || cur.deletedAt) return null;
  const b = new TxBuilder(db, now);
  b.update('tasks', id, { deletedAt: now, inProgressAt: null, deletedWithProjectId: null });
  // 시간 블록을 해제한다. 직후 실행 취소는 역 트랜잭션으로 블록까지 복원한다.
  b.remove('timeBlocks', id);
  return b.build();
}

/** 휴지통에서 복원. 프로젝트가 사라졌으면 수신함으로 보낸다. */
export function restoreTask(db: Db, id: string, now: Millis): Tx | null {
  const cur = db.tasks[id];
  if (!cur || !cur.deletedAt) return null;
  const b = new TxBuilder(db, now);
  const patch: Partial<Task> = { deletedAt: null, deletedWithProjectId: null };
  if (cur.projectId) {
    const p = db.projects[cur.projectId];
    if (!p || p.deletedAt) Object.assign(patch, { projectId: null, sectionId: null, status: 'inbox' as const });
  }
  if (cur.areaId && !db.areas[cur.areaId]) patch.areaId = null;
  b.update('tasks', id, patch);
  return b.build();
}

/** 드래그 없이 순서 바꾸기: 보이는 목록 안에서 위/아래 항목과 자리를 바꾼다 */
export function moveInList(db: Db, orderedIds: string[], id: string, dir: -1 | 1, now: Millis): Tx | null {
  const i = orderedIds.indexOf(id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= orderedIds.length) return null;
  const ids = [...orderedIds];
  [ids[i], ids[j]] = [ids[j], ids[i]];
  const b = new TxBuilder(db, now);
  // 목록에 보이는 항목들의 기존 order 값을 정렬해 새 순서에 다시 배분한다.
  const orders = orderedIds.map((x) => db.tasks[x]?.order ?? 0).sort((a, c) => a - c);
  for (let k = 1; k < orders.length; k++) if (orders[k] <= orders[k - 1]) orders[k] = orders[k - 1] + 1;
  ids.forEach((x, k) => b.update('tasks', x, { order: orders[k] }));
  return b.build();
}

// ───────── 프로젝트 ─────────

export function addProject(db: Db, rawName: string, areaId: string | null, now: Millis): { tx: Tx; project: Project } | null {
  const name = cleanTitle(rawName);
  if (!name) return null;
  const b = new TxBuilder(db, now);
  const project = b.create('projects', {
    id: newId(),
    createdAt: now,
    updatedAt: now,
    rev: 1,
    name,
    areaId: areaId && db.areas[areaId] ? areaId : null,
    doc: '',
    deadline: null,
    features: [],
    order: nextOrder(Object.values(db.projects)),
    completedAt: null,
    deletedAt: null,
  });
  return { tx: b.build(), project };
}

export type ProjectPatch = Partial<Pick<Project, 'name' | 'areaId' | 'doc' | 'deadline' | 'order'>>;

export function updateProject(db: Db, id: string, patch: ProjectPatch, now: Millis): Tx | null {
  if (!db.projects[id]) return null;
  const next = { ...patch };
  if (next.name !== undefined) {
    const n = cleanTitle(next.name);
    if (!n) delete next.name;
    else next.name = n;
  }
  if (next.areaId && !db.areas[next.areaId]) next.areaId = null;
  const b = new TxBuilder(db, now);
  b.update('projects', id, next);
  return b.build();
}

export function setProjectFeature(db: Db, id: string, feature: ProjectFeature, on: boolean, now: Millis): Tx | null {
  const p = db.projects[id];
  if (!p) return null;
  const set = new Set(p.features);
  if (on) set.add(feature);
  else set.delete(feature);
  const order: ProjectFeature[] = ['doc', 'board', 'assignees'];
  const b = new TxBuilder(db, now);
  b.update('projects', id, { features: order.filter((f) => set.has(f)) });
  return b.build();
}

export function openTasksOfProject(db: Db, projectId: string): Task[] {
  return Object.values(db.tasks).filter((t) => t.projectId === projectId && !t.deletedAt && !t.completedAt);
}

export type CompleteProjectMode = 'completeAll' | 'detach';

/**
 * 프로젝트 완료. 미완료 작업이 남아 있으면 mode 가 필요하다.
 * - completeAll: 남은 작업도 완료
 * - detach: 작업을 프로젝트에서 빼기 (날짜와 영역 유지)
 */
export function completeProject(db: Db, id: string, now: Millis, mode?: CompleteProjectMode): Tx | null {
  const p = db.projects[id];
  if (!p || p.completedAt || p.deletedAt) return null;
  const open = openTasksOfProject(db, id);
  if (open.length > 0 && !mode) return null;
  const b = new TxBuilder(db, now);
  for (const t of open) {
    if (mode === 'completeAll') completeIn(b, db, t, now);
    else b.update('tasks', t.id, { projectId: null, sectionId: null, areaId: p.areaId, status: t.status === 'inbox' ? 'active' : t.status });
  }
  b.update('projects', id, { completedAt: now });
  return b.build();
}

export function reopenProject(db: Db, id: string, now: Millis): Tx | null {
  const p = db.projects[id];
  if (!p || !p.completedAt) return null;
  const b = new TxBuilder(db, now);
  b.update('projects', id, { completedAt: null });
  return b.build();
}

/** 프로젝트 삭제: 속한 작업도 함께 휴지통으로 */
export function deleteProject(db: Db, id: string, now: Millis): Tx | null {
  const p = db.projects[id];
  if (!p || p.deletedAt) return null;
  const b = new TxBuilder(db, now);
  for (const t of Object.values(db.tasks)) {
    if (t.projectId === id && !t.deletedAt) {
      b.update('tasks', t.id, { deletedAt: now, inProgressAt: null, deletedWithProjectId: id });
      b.remove('timeBlocks', t.id);
    }
  }
  b.update('projects', id, { deletedAt: now });
  return b.build();
}

/** 프로젝트 복원: 함께 삭제된 작업도 함께 복원 */
export function restoreProject(db: Db, id: string, now: Millis): Tx | null {
  const p = db.projects[id];
  if (!p || !p.deletedAt) return null;
  const b = new TxBuilder(db, now);
  b.update('projects', id, { deletedAt: null, areaId: p.areaId && db.areas[p.areaId] ? p.areaId : null });
  for (const t of Object.values(db.tasks)) {
    if (t.deletedWithProjectId === id) b.update('tasks', t.id, { deletedAt: null, deletedWithProjectId: null });
  }
  return b.build();
}

// ───────── 영역 ─────────

export function addArea(db: Db, rawName: string, now: Millis): { tx: Tx; area: Area } | null {
  const name = cleanTitle(rawName);
  if (!name) return null;
  const b = new TxBuilder(db, now);
  const area = b.create('areas', { id: newId(), createdAt: now, updatedAt: now, rev: 1, name, order: nextOrder(Object.values(db.areas)) });
  return { tx: b.build(), area };
}

export function renameArea(db: Db, id: string, rawName: string, now: Millis): Tx | null {
  const name = cleanTitle(rawName);
  if (!name || !db.areas[id]) return null;
  const b = new TxBuilder(db, now);
  b.update('areas', id, { name });
  return b.build();
}

/** 영역 삭제: 속한 프로젝트와 작업은 남고 영역 지정만 해제 */
export function deleteArea(db: Db, id: string, now: Millis): Tx | null {
  if (!db.areas[id]) return null;
  const b = new TxBuilder(db, now);
  for (const p of Object.values(db.projects)) if (p.areaId === id) b.update('projects', p.id, { areaId: null });
  for (const t of Object.values(db.tasks)) if (t.areaId === id) b.update('tasks', t.id, { areaId: null });
  b.remove('areas', id);
  return b.build();
}

// ───────── 섹션 ─────────

export function addSection(db: Db, projectId: string, rawName: string, now: Millis): { tx: Tx; section: Section } | null {
  const name = cleanTitle(rawName);
  if (!name || !db.projects[projectId]) return null;
  const b = new TxBuilder(db, now);
  const siblings = Object.values(db.sections).filter((s) => s.projectId === projectId);
  const section = b.create('sections', { id: newId(), createdAt: now, updatedAt: now, rev: 1, projectId, name, order: nextOrder(siblings) });
  return { tx: b.build(), section };
}

export function renameSection(db: Db, id: string, rawName: string, now: Millis): Tx | null {
  const name = cleanTitle(rawName);
  if (!name || !db.sections[id]) return null;
  const b = new TxBuilder(db, now);
  b.update('sections', id, { name });
  return b.build();
}

/** 섹션 삭제: 작업은 ‘섹션 없음’으로 */
export function deleteSection(db: Db, id: string, now: Millis): Tx | null {
  if (!db.sections[id]) return null;
  const b = new TxBuilder(db, now);
  for (const t of Object.values(db.tasks)) if (t.sectionId === id) b.update('tasks', t.id, { sectionId: null });
  b.remove('sections', id);
  return b.build();
}

// ───────── 체크리스트 ─────────

function withChecklist(db: Db, taskId: string, now: Millis, fn: (list: ChecklistItem[]) => ChecklistItem[] | null): Tx | null {
  const task = db.tasks[taskId];
  if (!task || task.deletedAt) return null;
  const next = fn(task.checklist.map((c) => ({ ...c })));
  if (!next) return null;
  const b = new TxBuilder(db, now);
  b.update('tasks', taskId, { checklist: next });
  return b.build();
}

export function addChecklistItem(db: Db, taskId: string, rawTitle: string, now: Millis): { tx: Tx; item: ChecklistItem } | null {
  const title = cleanTitle(rawTitle);
  if (!title) return null;
  const item: ChecklistItem = { id: newId(), title, done: false };
  const tx = withChecklist(db, taskId, now, (list) => [...list, item]);
  return tx ? { tx, item } : null;
}

export function toggleChecklistItem(db: Db, taskId: string, itemId: string, now: Millis): Tx | null {
  return withChecklist(db, taskId, now, (list) => {
    const it = list.find((c) => c.id === itemId);
    if (!it) return null;
    it.done = !it.done;
    return list;
  });
}

export function renameChecklistItem(db: Db, taskId: string, itemId: string, rawTitle: string, now: Millis): Tx | null {
  const title = cleanTitle(rawTitle);
  if (!title) return null;
  return withChecklist(db, taskId, now, (list) => {
    const it = list.find((c) => c.id === itemId);
    if (!it || it.title === title) return null;
    it.title = title;
    return list;
  });
}

export function removeChecklistItem(db: Db, taskId: string, itemId: string, now: Millis): Tx | null {
  return withChecklist(db, taskId, now, (list) => {
    const next = list.filter((c) => c.id !== itemId);
    return next.length === list.length ? null : next;
  });
}

/** 드래그 없이 체크리스트 순서 바꾸기 */
export function moveChecklistItem(db: Db, taskId: string, itemId: string, dir: -1 | 1, now: Millis): Tx | null {
  return withChecklist(db, taskId, now, (list) => {
    const i = list.findIndex((c) => c.id === itemId);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= list.length) return null;
    [list[i], list[j]] = [list[j], list[i]];
    return list;
  });
}

// ───────── 담당자 ─────────

/** 담당자 이름표. 이름만 저장하며 일정 계산에 쓰지 않는다. 빈 이름이면 해제. */
export function setAssignee(db: Db, taskId: string, rawName: string | null, now: Millis): Tx | null {
  const task = db.tasks[taskId];
  if (!task) return null;
  const name = rawName ? cleanTitle(rawName) : '';
  const b = new TxBuilder(db, now);
  b.update('tasks', taskId, { assignee: name || null });
  return b.build();
}

// ───────── 프로젝트로 전환 ─────────

/**
 * 작업을 프로젝트로 전환한다 (명세 3장 ‘프로젝트로 전환’). 한 트랜잭션.
 * - 제목 → 프로젝트 이름, 메모 → 문서, 마감일 → 프로젝트 마감일, 영역은 작업의 영역(프로젝트 안이었다면 그 프로젝트의 영역)
 * - 체크리스트 항목은 순서와 완료 여부를 유지한 채 프로젝트의 작업이 된다
 * - 실행일이나 시간 블록이 있으면 원래 작업이 같은 ID 로 첫 작업으로 남는다 (메모·마감·체크리스트는 프로젝트로 옮겼으므로 비운다)
 * - 없으면 원래 작업을 지우고 프로젝트가 대신한다
 * - 메모가 있으면 문서 기능을 켠다 (옮긴 내용이 보이도록)
 */
export function convertToProject(db: Db, taskId: string, now: Millis): { tx: Tx; project: Project } | null {
  const task = db.tasks[taskId];
  if (!task || task.deletedAt || task.completedAt) return null;
  const parent = task.projectId ? db.projects[task.projectId] : undefined;
  const areaId = parent ? parent.areaId : task.areaId;
  const b = new TxBuilder(db, now);
  const project = b.create('projects', {
    id: newId(),
    createdAt: now,
    updatedAt: now,
    rev: 1,
    name: task.title,
    areaId: areaId && db.areas[areaId] ? areaId : null,
    doc: task.notes,
    deadline: task.deadline,
    features: task.notes.trim() ? ['doc'] : [],
    order: nextOrder(Object.values(db.projects)),
    completedAt: null,
    deletedAt: null,
  });
  let order = nextOrder(Object.values(db.tasks));
  const keep = !!task.doDate || !!db.timeBlocks[taskId];
  if (keep) {
    b.update('tasks', taskId, {
      projectId: project.id,
      sectionId: null,
      areaId: null,
      status: 'active',
      notes: '',
      deadline: null,
      checklist: [],
      order: order++,
    });
  } else {
    b.remove('tasks', taskId);
  }
  for (const item of task.checklist) {
    b.create(
      'tasks',
      newTask(now, {
        title: item.title,
        status: 'active',
        projectId: project.id,
        order: order++,
        completedAt: item.done ? now : null,
      }),
    );
  }
  return { tx: b.build(), project };
}

// ───────── 보드 ─────────

/**
 * 보드에서 카드 옮기기. 섹션과 순서만 바꾼다 (날짜·메모·블록은 그대로).
 * sectionId 가 null 이면 ‘섹션 없음’ 열. beforeId 앞에 넣고, 없으면 열 끝에 넣는다.
 */
export function moveOnBoard(db: Db, taskId: string, sectionId: string | null, beforeId: string | null, now: Millis): Tx | null {
  const task = db.tasks[taskId];
  if (!task || !task.projectId || task.deletedAt) return null;
  const projectId = task.projectId;
  if (sectionId && db.sections[sectionId]?.projectId !== projectId) return null;
  const sectionIds = new Set(Object.values(db.sections).filter((s) => s.projectId === projectId).map((s) => s.id));
  const colOf = (t: Task) => (t.sectionId && sectionIds.has(t.sectionId) ? t.sectionId : null);
  const column = Object.values(db.tasks)
    .filter((t) => t.projectId === projectId && !t.deletedAt && !t.completedAt && t.id !== taskId && colOf(t) === sectionId)
    .sort((a, c) => a.order - c.order || a.createdAt - c.createdAt);
  const at = beforeId ? column.findIndex((t) => t.id === beforeId) : -1;
  const ids = column.map((t) => t.id);
  ids.splice(at < 0 ? ids.length : at, 0, taskId);
  // 열에 있던 order 값과 옮기는 카드의 order 값을 정렬해 새 순서에 다시 배분한다.
  const orders = [...column.map((t) => t.order), task.order].sort((a, c) => a - c);
  for (let k = 1; k < orders.length; k++) if (orders[k] <= orders[k - 1]) orders[k] = orders[k - 1] + 1;
  const b = new TxBuilder(db, now);
  b.update('tasks', taskId, { sectionId });
  ids.forEach((id, k) => b.update('tasks', id, { order: orders[k] }));
  return b.build();
}

// ───────── 휴지통 ─────────

/** 30일이 지난 휴지통 항목을 영구 삭제하고 ID 와 삭제 시각만 남긴다 */
export function purgeTrash(db: Db, now: Millis, retentionDays: number): Tx | null {
  const limit = now - retentionDays * 86_400_000;
  const b = new TxBuilder(db, now);
  let any = false;
  for (const p of Object.values(db.projects)) {
    if (p.deletedAt && p.deletedAt <= limit) {
      for (const t of Object.values(db.tasks)) if (t.deletedWithProjectId === p.id) b.remove('tasks', t.id);
      for (const s of Object.values(db.sections)) if (s.projectId === p.id) b.remove('sections', s.id);
      b.remove('projects', p.id);
      any = true;
    }
  }
  for (const t of Object.values(db.tasks)) {
    if (t.deletedAt && t.deletedAt <= limit && !t.deletedWithProjectId) {
      b.remove('tasks', t.id);
      any = true;
    }
  }
  return any ? b.build() : null;
}

// ───────── 시간 블록 ─────────

/**
 * 시간 블록 지정·변경. 블록 날짜와 실행일을 함께 저장하고, 블록 길이를 소요 분에도 저장한다.
 * 수신함·언젠가 항목은 실행일이 생기므로 active 가 된다.
 */
export function setBlock(db: Db, taskId: string, start: Millis, end: Millis, now: Millis): Tx | null {
  const task = db.tasks[taskId];
  if (!task || task.deletedAt || end <= start) return null;
  const tz = db.settings.timeZone;
  const date = toZoned(start, tz).date;
  // 시작과 종료는 같은 날짜에 둔다.
  if (toZoned(end - 1, tz).date !== date) return null;
  const b = new TxBuilder(db, now);
  const cur = db.timeBlocks[taskId];
  if (cur) b.update('timeBlocks', taskId, { start, end });
  else b.create('timeBlocks', { id: taskId, taskId, start, end, locked: false, createdAt: now, updatedAt: now, rev: db.tombstones[taskId] ? 2 : 1 });
  b.update('tasks', taskId, {
    doDate: date,
    durationMin: Math.round((end - start) / MINUTE),
    status: 'active',
  });
  return b.build();
}

/** 블록 해제 (소요 분은 남는다) */
export function clearBlock(db: Db, taskId: string, now: Millis): Tx | null {
  if (!db.timeBlocks[taskId]) return null;
  const b = new TxBuilder(db, now);
  b.remove('timeBlocks', taskId);
  b.update('tasks', taskId, { inProgressAt: null });
  return b.build();
}

export function setBlockLocked(db: Db, taskId: string, locked: boolean, now: Millis): Tx | null {
  if (!db.timeBlocks[taskId]) return null;
  const b = new TxBuilder(db, now);
  b.update('timeBlocks', taskId, { locked });
  return b.build();
}

/**
 * 진행 중 표시. 사용자가 직접 표시하며, 유효한 시간 블록이 있는 작업에만, 한 번에 하나만 표시할 수 있다.
 * 블록 시간 밖에서 표시하면 블록을 현재 시각부터 같은 길이로 옮긴다 (겹침은 화면에 표시).
 */
export function setInProgress(db: Db, taskId: string, on: boolean, now: Millis, today: ISODate): Tx | null {
  const task = db.tasks[taskId];
  if (!task || task.completedAt || task.deletedAt) return null;
  const b = new TxBuilder(db, now);
  if (!on) {
    b.update('tasks', taskId, { inProgressAt: null });
    return b.build();
  }
  const block = activeBlock(db, task, today);
  if (!block) return null;
  for (const t of Object.values(db.tasks)) if (t.id !== taskId && t.inProgressAt) b.update('tasks', t.id, { inProgressAt: null });
  if (now < block.start || now >= block.end) {
    const start = floorMinute(now);
    const len = block.end - block.start;
    const tz = db.settings.timeZone;
    const date = toZoned(start, tz).date;
    // 자정을 넘기면 그날 끝까지만
    const dayEnd = fromZoned(date, 24 * 60, tz);
    b.update('timeBlocks', taskId, { start, end: Math.min(start + len, dayEnd) });
    b.update('tasks', taskId, { doDate: date });
  }
  b.update('tasks', taskId, { inProgressAt: now });
  return b.build();
}

// ───────── 고정 약속 ─────────

export interface EventInput {
  title: string;
  start: Millis;
  end: Millis;
  repeat: EventRepeat | null;
  notes?: string;
}

export function addEvent(db: Db, input: EventInput, now: Millis): { tx: Tx; event: CalEvent } | null {
  const title = cleanTitle(input.title);
  if (!title || input.end <= input.start) return null;
  const b = new TxBuilder(db, now);
  const event = b.create('events', {
    id: newId(),
    createdAt: now,
    updatedAt: now,
    rev: 1,
    title,
    notes: input.notes ?? '',
    start: input.start,
    end: input.end,
    repeat: normalizeRepeat(input.repeat),
    overrides: {},
  });
  return { tx: b.build(), event };
}

function normalizeRepeat(r: EventRepeat | null): EventRepeat | null {
  if (!r || r.weekdays.length === 0) return null;
  return { weekdays: [...new Set(r.weekdays)].sort(), until: r.until };
}

/**
 * 약속 수정.
 * - scope 'all': 제목·시각·반복을 전체에 적용 (반복이면 시각은 벽시계로 모든 회차에 적용)
 * - scope 'once': 반복 약속의 그 날짜 회차만 시각을 바꾼다
 */
export function updateEvent(
  db: Db,
  id: string,
  patch: { title?: string; start?: Millis; end?: Millis; repeat?: EventRepeat | null; notes?: string },
  scope: 'all' | 'once',
  occurrenceDate: ISODate | null,
  now: Millis,
): Tx | null {
  const ev = db.events[id];
  if (!ev) return null;
  const b = new TxBuilder(db, now);
  if (scope === 'once' && ev.repeat && occurrenceDate) {
    const o = { ...(ev.overrides[occurrenceDate] ?? {}) };
    if (patch.start !== undefined) o.start = patch.start;
    if (patch.end !== undefined) o.end = patch.end;
    if ((o.end ?? 0) && (o.start ?? 0) && o.end! <= o.start!) return null;
    b.update('events', id, { overrides: { ...ev.overrides, [occurrenceDate]: o } });
    return b.build();
  }
  const next: Partial<CalEvent> = {};
  if (patch.title !== undefined) {
    const t = cleanTitle(patch.title);
    if (t) next.title = t;
  }
  if (patch.notes !== undefined) next.notes = patch.notes;
  if (patch.start !== undefined) next.start = patch.start;
  if (patch.end !== undefined) next.end = patch.end;
  if (patch.repeat !== undefined) next.repeat = normalizeRepeat(patch.repeat);
  const start = next.start ?? ev.start;
  const end = next.end ?? ev.end;
  if (end <= start) return null;
  b.update('events', id, next);
  return b.build();
}

/** ‘+15분’·‘+30분’: 진행 중이거나 지난 약속도 종료 시각을 늘린다. 반복 약속은 그 회차만. */
export function extendEvent(db: Db, id: string, occurrence: { date: ISODate; start: Millis; end: Millis }, minutes: number, now: Millis): Tx | null {
  const ev = db.events[id];
  if (!ev) return null;
  const end = occurrence.end + minutes * MINUTE;
  if (ev.repeat) return updateEvent(db, id, { start: occurrence.start, end }, 'once', occurrence.date, now);
  return updateEvent(db, id, { end }, 'all', null, now);
}

/** 약속 삭제. 반복 약속의 ‘이번만’은 그 회차를 취소한다. 직후 실행 취소로 되돌린다. */
export function deleteEvent(db: Db, id: string, scope: 'all' | 'once', occurrenceDate: ISODate | null, now: Millis): Tx | null {
  const ev = db.events[id];
  if (!ev) return null;
  const b = new TxBuilder(db, now);
  if (scope === 'once' && ev.repeat && occurrenceDate) {
    b.update('events', id, { overrides: { ...ev.overrides, [occurrenceDate]: { cancelled: true } } });
  } else {
    b.remove('events', id);
  }
  return b.build();
}

// ───────── 계획 시간 설정 ─────────

export type PlanningPatch = Partial<Pick<Settings, 'timeZone' | 'dayStart' | 'dayEnd' | 'workDays'>>;

function validTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** 계획 시간대·계획 가능 시간·요일 (동기화 대상, 명세 6.2). 잘못된 값이면 바꾸지 않는다. */
export function updatePlanning(db: Db, patch: PlanningPatch, now: Millis): Tx | null {
  const next: Settings = { ...db.settings, ...patch };
  const hm = /^([01]\d|2[0-3]):[0-5]\d$/;
  if (!hm.test(next.dayStart) || !hm.test(next.dayEnd) || next.dayEnd <= next.dayStart) return null;
  if (!validTimeZone(next.timeZone)) return null;
  const days = [...new Set(next.workDays)].filter((d) => Number.isInteger(d) && d >= 1 && d <= 7).sort();
  if (days.length === 0) return null;
  next.workDays = days;
  const s = db.settings;
  if (next.timeZone === s.timeZone && next.dayStart === s.dayStart && next.dayEnd === s.dayEnd && JSON.stringify(days) === JSON.stringify(s.workDays)) return null;
  const b = new TxBuilder(db, now);
  b.setSettings(next);
  return b.build();
}

// ───────── 충돌 사본 (명세 6.3) ─────────

/** 충돌 사본을 지우거나(useCopy=false) 그 글로 바꾼다(useCopy=true). 바꿔도 지금 글은 사본으로 남지 않는다. */
export function resolveConflict(db: Db, entity: 'tasks' | 'projects' | 'events', id: string, c: string, useCopy: boolean, now: Millis): Tx | null {
  const rec = db[entity][id] as Task | Project | CalEvent | undefined;
  const copy = rec?.conflicts?.find((x) => x.c === c);
  if (!rec || !copy) return null;
  const rest = rec.conflicts!.filter((x) => x.c !== c);
  const field = entity === 'projects' ? 'doc' : 'notes';
  const b = new TxBuilder(db, now);
  b.update(entity, id, { conflicts: rest.length ? rest : undefined, ...(useCopy ? { [field]: copy.text } : {}) } as never);
  return b.build();
}
