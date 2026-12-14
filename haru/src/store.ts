import { useSyncExternalStore } from 'react';
import { todayYMD, toMs } from './dates';
import { idbDel, idbGet, idbKeys, idbPut } from './idb';
import { nextOccurrence } from './repeat';
import type { ActiveFocus, Category, Data, FocusSession, Settings, Task, Template } from './types';

export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

export const DEFAULT_SETTINGS: Settings = {
  theme: 'coral',
  dark: 'system',
  ringtone: 'chime',
  defaultAlert: 'notify',
  autoReminder: true,
  defaultReminderTime: '09:00',
  weekStart: 1,
  focusMinutes: 25,
  sortMode: 'manual',
};

function seed(): Data {
  const cats: Category[] = [
    { id: 'c-work', name: '업무', color: '#5b8def', emoji: '💼' },
    { id: 'c-life', name: '생활', color: '#3fb58f', emoji: '🏠' },
    { id: 'c-study', name: '공부', color: '#a46ee8', emoji: '📚' },
    { id: 'c-health', name: '건강', color: '#f0795b', emoji: '💪' },
  ];
  const templates: Template[] = [
    { id: uid(), name: '아침 루틴', title: '아침 루틴', notes: '', subtasks: ['물 한 잔', '스트레칭 5분', '오늘 할 일 확인'], categoryId: 'c-health', symbol: '🌅', time: '07:30', repeat: { unit: 'day', every: 1 } },
    { id: uid(), name: '장보기', title: '장보기', notes: '', subtasks: ['우유', '계란', '과일'], categoryId: 'c-life', symbol: '🛒' },
    { id: uid(), name: '시험 준비', title: '시험 준비', notes: '', subtasks: ['범위 정리', '오답 노트', '모의 문제 풀기'], categoryId: 'c-study', symbol: '📝' },
  ];
  const now = Date.now();
  const t = todayYMD();
  const base = { notes: '', done: false, createdAt: now, updatedAt: now, alertStyle: 'notify' as const, flagged: false, pinned: false, countdown: false, subtasks: [], attachments: [] };
  return {
    version: 1,
    tasks: [
      { ...base, id: uid(), title: '하루에 오신 걸 환영해요 — 위 입력창에 "내일 오후 3시 치과"처럼 적어 보세요', date: t, order: 0, symbol: '👋', pinned: true },
      { ...base, id: uid(), title: '물 마시기', date: t, time: '10:00', order: 1, symbol: '💧', categoryId: 'c-health', repeat: { unit: 'day', every: 1 }, seriesId: uid() },
    ],
    categories: cats,
    templates,
    sessions: [],
    focus: null,
    settings: { ...DEFAULT_SETTINGS },
  };
}

// ───────────────────────── 상태 ─────────────────────────
let data: Data = seed();
let loaded = false;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
export function useData(): Data {
  return useSyncExternalStore(subscribe, () => data);
}
export const getData = () => data;

export type SaveStatus = { state: 'loading' | 'saving' | 'saved' | 'error'; at?: number };
let status: SaveStatus = { state: 'loading' };
const statusListeners = new Set<() => void>();
function setStatus(s: SaveStatus) {
  status = s;
  statusListeners.forEach((l) => l());
}
export function useSaveStatus(): SaveStatus {
  return useSyncExternalStore(
    (l) => {
      statusListeners.add(l);
      return () => statusListeners.delete(l);
    },
    () => status,
  );
}

const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('haru') : null;
let saveTimer: number | undefined;
function persist() {
  setStatus({ state: 'saving' });
  clearTimeout(saveTimer);
  saveTimer = window.setTimeout(async () => {
    try {
      await idbPut('kv', 'data', data);
      setStatus({ state: 'saved', at: Date.now() });
      channel?.postMessage('changed');
    } catch (e) {
      console.error(e);
      setStatus({ state: 'error' });
    }
  }, 250);
}

// 동기화가 변경을 알 수 있게 한다: isRemote = 다른 탭·서버에서 온 변경
type ChangeListener = (next: Data, isRemote: boolean) => void;
let changeListener: ChangeListener | null = null;
export function setChangeListener(l: ChangeListener | null) {
  changeListener = l;
}

const history: Data[] = [];
function commit(next: Data, undoable = false) {
  if (undoable) {
    history.push(data);
    if (history.length > 30) history.shift();
  }
  data = next;
  emit();
  persist();
  changeListener?.(data, false);
}
export function undo(): boolean {
  const prev = history.pop();
  if (!prev) return false;
  data = prev;
  emit();
  persist();
  changeListener?.(data, false);
  return true;
}
/** 서버에서 받은 변경을 적용한다 (실행 취소 기록에 남기지 않고, 다시 보낼 것으로 표시하지 않는다) */
export function applyRemote(fn: (d: Data) => Data) {
  data = normalize(fn(data));
  // 받아 온 데이터 전과 후가 섞이지 않게 실행 취소 기록은 비운다
  history.length = 0;
  emit();
  persist();
}

function normalize(d: Partial<Data>): Data {
  return {
    version: 1,
    tasks: (d.tasks ?? []).map((t) => {
      const raw = t as Partial<Task>;
      return { ...t, subtasks: raw.subtasks ?? [], attachments: raw.attachments ?? [], flagged: !!raw.flagged, pinned: !!raw.pinned, countdown: !!raw.countdown, alertStyle: raw.alertStyle ?? 'notify', notes: raw.notes ?? '' };
    }),
    categories: d.categories ?? [],
    templates: d.templates ?? [],
    sessions: d.sessions ?? [],
    focus: d.focus ?? null,
    settings: { ...DEFAULT_SETTINGS, ...(d.settings ?? {}) },
  };
}

export async function loadData() {
  if (loaded) return;
  loaded = true;
  try {
    const stored = await idbGet<Data>('kv', 'data');
    if (stored) data = normalize(stored);
    else await idbPut('kv', 'data', data);
    setStatus({ state: 'saved', at: Date.now() });
    emit();
    await autoBackup();
  } catch (e) {
    console.error(e);
    setStatus({ state: 'error' });
  }
  channel?.addEventListener('message', async () => {
    const stored = await idbGet<Data>('kv', 'data');
    if (stored) {
      data = normalize(stored);
      emit();
      changeListener?.(data, true);
    }
  });
}

// ───────────────────────── 자동 백업 ─────────────────────────
const KEEP_BACKUPS = 7;
async function autoBackup() {
  const key = todayYMD();
  const keys = (await idbKeys('backups')).map(String).sort();
  if (!keys.includes(key)) await idbPut('backups', key, data);
  const all = [...new Set([...keys, key])].sort();
  for (const old of all.slice(0, Math.max(0, all.length - KEEP_BACKUPS))) await idbDel('backups', old);
}
export async function listBackups(): Promise<{ key: string; tasks: number }[]> {
  const keys = (await idbKeys('backups')).map(String).sort().reverse();
  const out = [];
  for (const k of keys) {
    const d = await idbGet<Data>('backups', k);
    out.push({ key: k, tasks: d?.tasks.length ?? 0 });
  }
  return out;
}
export async function restoreBackup(key: string) {
  const d = await idbGet<Data>('backups', key);
  if (d) commit(normalize(d), true);
}
export function exportJSON(): string {
  return JSON.stringify({ format: 'haru-backup', exportedAt: new Date().toISOString(), data }, null, 1);
}
export function importJSON(text: string) {
  const parsed = JSON.parse(text);
  const d = parsed?.format === 'haru-backup' ? parsed.data : parsed;
  if (!d || !Array.isArray(d.tasks)) throw new Error('하루 백업 파일이 아니에요');
  commit(normalize(d), true);
}
export function resetAll() {
  commit(seed(), true);
}

// ───────────────────────── 할 일 ─────────────────────────
export function computeRemindAt(t: Pick<Task, 'date' | 'time' | 'reminderOffset'>, s = data.settings): number | null {
  if (t.reminderOffset == null || !t.date) return null;
  return toMs(t.date, t.time ?? s.defaultReminderTime) - t.reminderOffset * 60000;
}

export function newTask(p: Partial<Task>): Task {
  const now = Date.now();
  const t: Task = {
    id: uid(),
    title: '',
    notes: '',
    done: false,
    createdAt: now,
    updatedAt: now,
    alertStyle: data.settings.defaultAlert,
    flagged: false,
    pinned: false,
    countdown: false,
    subtasks: [],
    attachments: [],
    order: Math.min(0, ...data.tasks.map((x) => x.order)) - 1,
    ...p,
  };
  if (t.repeat && !t.seriesId) t.seriesId = uid();
  if (t.reminderOffset === undefined) t.reminderOffset = data.settings.autoReminder && t.time && t.date ? 0 : null;
  t.remindAt = computeRemindAt(t);
  t.reminded = false;
  return t;
}

export function addTasks(tasks: Task[]) {
  commit({ ...data, tasks: [...tasks, ...data.tasks] });
}

export function updateTask(id: string, patch: Partial<Task>) {
  commit({
    ...data,
    tasks: data.tasks.map((t) => {
      if (t.id !== id) return t;
      const n: Task = { ...t, ...patch, updatedAt: Date.now() };
      if ('date' in patch || 'time' in patch || 'reminderOffset' in patch) {
        n.remindAt = computeRemindAt(n);
        n.reminded = false;
      }
      if (n.repeat && !n.seriesId) n.seriesId = uid();
      return n;
    }),
  });
}

/** 완료/되돌리기. 반복 할 일을 완료하면 다음 회차를 바로 만든다 */
export function toggleDone(id: string): Task | null {
  const t = data.tasks.find((x) => x.id === id);
  if (!t) return null;
  if (t.done) {
    commit({ ...data, tasks: data.tasks.map((x) => (x.id === id ? { ...x, done: false, doneAt: undefined, updatedAt: Date.now() } : x)) }, true);
    return null;
  }
  const now = Date.now();
  const tasks = data.tasks.map((x) => (x.id === id ? { ...x, done: true, doneAt: now, updatedAt: now, remindAt: null } : x));
  let next: Task | null = null;
  if (t.repeat && t.date) {
    const date = nextOccurrence(t.repeat, t.date, todayYMD());
    next = newTask({
      ...t,
      id: uid(),
      done: false,
      doneAt: undefined,
      date,
      createdAt: now,
      updatedAt: now,
      subtasks: t.subtasks.map((s) => ({ ...s, id: uid(), done: false })),
      reminderOffset: t.reminderOffset ?? null,
      order: t.order,
    });
    tasks.unshift(next);
  }
  commit({ ...data, tasks }, true);
  return next;
}

export function deleteTask(id: string) {
  commit({ ...data, tasks: data.tasks.filter((t) => t.id !== id) }, true);
}
export function duplicateTask(id: string) {
  const t = data.tasks.find((x) => x.id === id);
  if (!t) return;
  addTasks([newTask({ ...t, id: uid(), title: t.title + ' (복사본)', done: false, doneAt: undefined, seriesId: undefined, subtasks: t.subtasks.map((s) => ({ ...s, id: uid() })) })]);
}

/** 수동 정렬: ids 순서대로 order 를 다시 매긴다 */
export function reorder(ids: string[]) {
  const pos = new Map(ids.map((id, i) => [id, i]));
  const orders = ids.map((id) => data.tasks.find((t) => t.id === id)!.order).sort((a, b) => a - b);
  commit({ ...data, tasks: data.tasks.map((t) => (pos.has(t.id) ? { ...t, order: orders[pos.get(t.id)!] } : t)), settings: { ...data.settings, sortMode: 'manual' } });
}

export function snooze(id: string, minutes: number) {
  commit({ ...data, tasks: data.tasks.map((t) => (t.id === id ? { ...t, remindAt: Date.now() + minutes * 60000, reminded: false } : t)) });
}
export function markReminded(ids: string[]) {
  const set = new Set(ids);
  commit({ ...data, tasks: data.tasks.map((t) => (set.has(t.id) ? { ...t, reminded: true } : t)) });
}

// ───────────────────────── 카테고리 · 템플릿 · 설정 ─────────────────────────
export function saveCategory(c: Category) {
  const exists = data.categories.some((x) => x.id === c.id);
  commit({ ...data, categories: exists ? data.categories.map((x) => (x.id === c.id ? c : x)) : [...data.categories, c] });
}
export function deleteCategory(id: string) {
  commit({ ...data, categories: data.categories.filter((c) => c.id !== id), tasks: data.tasks.map((t) => (t.categoryId === id ? { ...t, categoryId: null } : t)) }, true);
}
export function moveCategory(id: string, dir: -1 | 1) {
  const list = [...data.categories];
  const i = list.findIndex((c) => c.id === id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= list.length) return;
  [list[i], list[j]] = [list[j], list[i]];
  commit({ ...data, categories: list });
}
export function findOrCreateCategory(name: string): string {
  const hit = data.categories.find((c) => c.name.toLowerCase() === name.toLowerCase());
  if (hit) return hit.id;
  const palette = ['#5b8def', '#3fb58f', '#a46ee8', '#f0795b', '#e8b33c', '#e66aa0', '#4cb8c4'];
  const c: Category = { id: uid(), name, color: palette[data.categories.length % palette.length], emoji: '🏷️' };
  data = { ...data, categories: [...data.categories, c] };
  return c.id;
}
export function saveTemplate(t: Template) {
  const exists = data.templates.some((x) => x.id === t.id);
  commit({ ...data, templates: exists ? data.templates.map((x) => (x.id === t.id ? t : x)) : [...data.templates, t] });
}
export function deleteTemplate(id: string) {
  commit({ ...data, templates: data.templates.filter((t) => t.id !== id) });
}
export function templateToTask(tp: Template, date?: string): Task {
  return newTask({
    title: tp.title,
    notes: tp.notes,
    subtasks: tp.subtasks.map((s) => ({ id: uid(), title: s, done: false })),
    categoryId: tp.categoryId,
    symbol: tp.symbol,
    color: tp.color,
    time: tp.time,
    repeat: tp.repeat ? { ...tp.repeat } : null,
    date: date ?? todayYMD(),
  });
}
export function updateSettings(p: Partial<Settings>) {
  commit({ ...data, settings: { ...data.settings, ...p } });
}

// ───────────────────────── 집중 타이머 ─────────────────────────
export function startFocus(minutes: number, task?: Task | null) {
  const sec = Math.round(minutes * 60);
  const f: ActiveFocus = { taskId: task?.id ?? null, title: task?.title ?? '집중 시간', plannedSec: sec, startedAt: Date.now(), endAt: Date.now() + sec * 1000, remainingSec: sec };
  commit({ ...data, focus: f });
}
export function focusRemaining(f: ActiveFocus, now = Date.now()): number {
  return f.endAt ? Math.max(0, Math.round((f.endAt - now) / 1000)) : f.remainingSec;
}
export function pauseFocus() {
  const f = data.focus;
  if (!f || !f.endAt) return;
  commit({ ...data, focus: { ...f, endAt: null, remainingSec: focusRemaining(f) } });
}
export function resumeFocus() {
  const f = data.focus;
  if (!f || f.endAt) return;
  commit({ ...data, focus: { ...f, endAt: Date.now() + f.remainingSec * 1000 } });
}
export function endFocus(completed: boolean) {
  const f = data.focus;
  if (!f) return;
  const actual = f.plannedSec - focusRemaining(f);
  const s: FocusSession = { id: uid(), taskId: f.taskId, title: f.title, startedAt: f.startedAt, plannedSec: f.plannedSec, actualSec: completed ? f.plannedSec : actual, completed };
  commit({ ...data, focus: null, sessions: actual >= 60 || completed ? [s, ...data.sessions] : data.sessions });
}
export function extendFocus(min: number) {
  const f = data.focus;
  if (!f) return;
  commit({ ...data, focus: { ...f, plannedSec: f.plannedSec + min * 60, endAt: f.endAt ? f.endAt + min * 60000 : null, remainingSec: f.remainingSec + min * 60 } });
}
/** 계속 알림·전체 화면 알람을 '확인'으로 끝낸다 */
export function dismissAlert(id: string) {
  commit({ ...data, tasks: data.tasks.map((t) => (t.id === id ? { ...t, remindAt: null } : t)) });
}
