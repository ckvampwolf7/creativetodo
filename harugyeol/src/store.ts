import { useSyncExternalStore } from 'react';
import { todayYMD, toMs } from './dates';
import { tr } from './i18n';
import { idbDel, idbGet, idbKeys, idbPut } from './idb';
import { nextOccurrence } from './repeat';
import type { ActiveFocus, Category, Data, FocusSession, Settings, Task, Template } from './types';

export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

export const DEFAULT_SETTINGS: Settings = {
  theme: 'aqua',
  dark: 'system',
  ringtone: 'chime',
  defaultAlert: 'notify',
  autoReminder: true,
  defaultReminderTime: '09:00',
  weekStart: 1,
  focusMinutes: 25,
  sortMode: 'manual',
};

/** 처음 열 때의 예시 데이터 (지금 화면 언어로 만든다) */
export function seed(): Data {
  const cats: Category[] = [
    { id: 'c-personal', name: tr('개인', 'Personal'), color: '#d9667a', emoji: '🙂' },
    { id: 'c-work', name: tr('업무', 'Work'), color: '#6b6fbf', emoji: '💼' },
    { id: 'c-routine', name: tr('루틴', 'Routine'), color: '#2a9d8f', emoji: '🔁' },
  ];
  const templates: Template[] = [
    { id: uid(), name: tr('하루 계획하기', 'Plan my day'), title: tr('하루 계획하기', 'Plan my day'), notes: '', subtasks: [tr('가장 중요한 일 세 가지 고르기', 'Pick the three most important things'), tr('시간 블록 나누기', 'Block out time')], categoryId: 'c-routine', symbol: '☀️' },
    { id: uid(), name: tr('주간 돌아보기', 'Weekly review'), title: tr('주간 돌아보기', 'Weekly review'), notes: '', subtasks: [tr('이번 주 잘한 일 적기', 'Write down this week’s wins'), tr('다음 주 목표 정하기', 'Set goals for next week')], categoryId: 'c-work', symbol: '📖' },
    { id: uid(), name: tr('저녁 루틴', 'Evening routine'), title: tr('저녁 루틴', 'Evening routine'), notes: '', subtasks: [tr('내일 할 일 확인', 'Check tomorrow’s tasks'), tr('스트레칭 10분', 'Stretch for 10 minutes')], categoryId: 'c-routine', symbol: '🌙' },
  ];
  const now = Date.now();
  const t = todayYMD();
  const base = { notes: '', done: false, createdAt: now, updatedAt: now, alertStyle: 'notify' as const, flagged: false, pinned: false, countdown: false, subtasks: [], attachments: [] };
  return {
    version: 1,
    tasks: [
      { ...base, id: uid(), title: tr('하루결에 오신 걸 환영해요 — 입력창에 "내일 오후 3시 치과 #개인"처럼 적어 보세요', 'Welcome to Harugyeol — try typing "Dentist tomorrow 3pm #Personal" in the box'), date: t, order: 0, symbol: '👋', categoryId: 'c-personal' },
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

const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('harugyeol') : null;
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

const THEME_IDS = ['aqua', 'baja', 'fruit'];
function fixSettings(s: Settings): Settings {
  return THEME_IDS.includes(s.theme) ? s : { ...s, theme: 'aqua' };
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
    settings: fixSettings({ ...DEFAULT_SETTINGS, ...(d.settings ?? {}) }),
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
  return JSON.stringify({ format: 'harugyeol-backup', exportedAt: new Date().toISOString(), data }, null, 1);
}
export function importJSON(text: string): number {
  const parsed = JSON.parse(text);
  const d = parsed?.format === 'harugyeol-backup' || parsed?.format === 'haru-backup' ? parsed.data : parsed;
  if (d && Array.isArray(d.tasks) && d.tasks.every((t: Partial<Task>) => typeof t?.id === 'string' && typeof t?.title === 'string' && 'alertStyle' in t)) {
    commit(normalize(d), true);
    return d.tasks.length;
  }
  // 다른 플래너(예: 예전 ChatGPT 버전)의 백업: 할 일만 골라 지금 데이터에 더한다
  const foreign = fromForeignBackup(parsed);
  if (!foreign.tasks.length) throw new Error(tr('할 일을 찾지 못했어요. 하루결·하루 백업 파일이나 할 일 목록이 든 JSON 파일인지 확인하세요.', 'No tasks found. Check that this is a Harugyeol/Haru backup or a JSON file with a task list.'));
  const names = new Map(data.categories.map((c) => [c.name.toLowerCase(), c.id]));
  const cats = [...data.categories];
  const catId = (name?: string) => {
    if (!name) return null;
    const key = name.toLowerCase();
    if (!names.has(key)) {
      const c: Category = { id: uid(), name, color: ['#d9667a', '#6b6fbf', '#2a9d8f', '#e0a040', '#5b8def'][cats.length % 5], emoji: '🏷️' };
      cats.push(c);
      names.set(key, c.id);
    }
    return names.get(key)!;
  };
  const tasks = foreign.tasks.map((f) => newTask({ ...f.task, categoryId: catId(f.category) }));
  commit({ ...data, categories: cats, tasks: [...tasks, ...data.tasks] }, true);
  return tasks.length;
}

/** 모양을 모르는 JSON 에서 할 일처럼 보이는 것들을 찾아 바꾼다 */
export function fromForeignBackup(root: unknown): { tasks: { task: Partial<Task>; category?: string }[] } {
  const found: Record<string, unknown>[] = [];
  const seen = new Set<unknown>();
  const looksLikeTask = (o: Record<string, unknown>) => typeof (o.title ?? o.name ?? o.text) === 'string' && ('done' in o || 'completed' in o || 'date' in o || 'dueDate' in o || 'due' in o || 'status' in o);
  const walk = (v: unknown, depth: number) => {
    if (!v || typeof v !== 'object' || seen.has(v) || depth > 6) return;
    seen.add(v);
    if (Array.isArray(v)) {
      const objs = v.filter((x) => x && typeof x === 'object' && !Array.isArray(x)) as Record<string, unknown>[];
      if (objs.length && objs.filter(looksLikeTask).length >= Math.ceil(objs.length / 2)) {
        found.push(...objs.filter(looksLikeTask));
        return;
      }
      v.forEach((x) => walk(x, depth + 1));
      return;
    }
    Object.values(v).forEach((x) => walk(x, depth + 1));
  };
  walk(root, 0);
  const str = (x: unknown) => (typeof x === 'string' ? x : undefined);
  const ymd = (x: unknown): string | undefined => {
    const s = str(x) ?? (typeof x === 'number' ? new Date(x).toISOString() : undefined);
    if (!s) return undefined;
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
    if (m) return `${m[1]}-${m[2]}-${m[3]}`;
    const d = new Date(s);
    return isNaN(d.getTime()) ? undefined : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };
  const hhmm = (x: unknown) => {
    const m = /(\d{1,2}):(\d{2})/.exec(str(x) ?? '');
    return m ? `${m[1].padStart(2, '0')}:${m[2]}` : undefined;
  };
  return {
    tasks: found.map((o) => {
      const done = !!(o.done ?? o.completed ?? (o.status === 'done' || o.status === 'completed'));
      const subs = Array.isArray(o.subtasks) ? (o.subtasks as unknown[]) : [];
      const catRaw = o.category ?? o.categoryName ?? o.list;
      const category = str(catRaw) ?? str((catRaw as Record<string, unknown> | undefined)?.name);
      const doneAtRaw = o.doneAt ?? o.completedAt;
      return {
        category,
        task: {
          title: String(o.title ?? o.name ?? o.text).slice(0, 500),
          notes: str(o.notes ?? o.note ?? o.description) ?? '',
          done,
          doneAt: done ? (typeof doneAtRaw === 'number' ? doneAtRaw : Date.parse(str(doneAtRaw) ?? '') || Date.now()) : undefined,
          date: ymd(o.date ?? o.dueDate ?? o.due),
          time: hhmm(o.time ?? o.dueTime),
          pinned: !!o.pinned,
          flagged: !!(o.flagged ?? o.important),
          symbol: str(o.symbol ?? o.emoji) ?? null,
          subtasks: subs.map((x) => {
            const so = (x && typeof x === 'object' ? x : { title: String(x) }) as Record<string, unknown>;
            return { id: uid(), title: String(so.title ?? so.name ?? so.text ?? ''), done: !!(so.done ?? so.completed) };
          }),
        },
      };
    }),
  };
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
  addTasks([newTask({ ...t, id: uid(), title: t.title + tr(' (복사본)', ' (copy)'), done: false, doneAt: undefined, seriesId: undefined, subtasks: t.subtasks.map((s) => ({ ...s, id: uid() })) })]);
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
  const f: ActiveFocus = { taskId: task?.id ?? null, title: task?.title ?? tr('집중 시간', 'Focus time'), plannedSec: sec, startedAt: Date.now(), endAt: Date.now() + sec * 1000, remainingSec: sec };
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
