/** 날짜는 'YYYY-MM-DD', 시간은 'HH:mm' 문자열로 둔다 (시간대 문제를 피하려고 로컬 기준). */
export type YMD = string;

export interface Repeat {
  unit: 'day' | 'week' | 'month' | 'year';
  every: number;
  /** unit=week: 0(일)~6(토) */
  weekdays?: number[];
  /** unit=month: 'N번째 X요일' (nth: 1~4, -1 = 마지막) */
  nth?: { nth: number; weekday: number };
  /** unit=month(날짜 기준) / year: 기준 일(1~31) */
  monthDay?: number;
  /** unit=year: 기준 월(1~12) */
  month?: number;
}

export type AlertStyle = 'notify' | 'persistent' | 'alarm';

export interface Subtask { id: string; title: string; done: boolean }
export interface Attachment { id: string; name: string; type: string; dataUrl: string }

export interface Task {
  id: string;
  title: string;
  notes: string;
  done: boolean;
  doneAt?: number;
  createdAt: number;
  updatedAt: number;
  date?: YMD;
  time?: string;
  /** 알림: 시각 기준 몇 분 전 (0 = 정시). 시각이 없으면 기본 알림 시각 기준 */
  reminderOffset?: number | null;
  /** 실제 알림 시각(ms). 미루기를 하면 바뀐다 */
  remindAt?: number | null;
  reminded?: boolean;
  alertStyle: AlertStyle;
  repeat?: Repeat | null;
  seriesId?: string;
  categoryId?: string | null;
  color?: string | null;
  flagged: boolean;
  pinned: boolean;
  countdown: boolean;
  symbol?: string | null;
  subtasks: Subtask[];
  attachments: Attachment[];
  order: number;
}

export interface Category { id: string; name: string; color: string; emoji: string }

export interface Template {
  id: string;
  name: string;
  title: string;
  notes: string;
  subtasks: string[];
  categoryId?: string | null;
  symbol?: string | null;
  color?: string | null;
  time?: string;
  repeat?: Repeat | null;
}

export interface FocusSession {
  id: string;
  taskId?: string | null;
  title: string;
  startedAt: number;
  plannedSec: number;
  actualSec: number;
  completed: boolean;
}

export interface ActiveFocus {
  taskId?: string | null;
  title: string;
  plannedSec: number;
  startedAt: number;
  /** 진행 중이면 끝나는 시각, 멈춤이면 null */
  endAt: number | null;
  /** 멈췄을 때 남은 초 */
  remainingSec: number;
}

export type ThemeName = 'coral' | 'mint' | 'lavender' | 'sky' | 'lemon' | 'mono';
export type Ringtone = 'chime' | 'bell' | 'digital' | 'marimba' | 'soft';

export interface Settings {
  theme: ThemeName;
  dark: 'system' | 'light' | 'dark';
  ringtone: Ringtone;
  defaultAlert: AlertStyle;
  autoReminder: boolean;
  defaultReminderTime: string;
  weekStart: 0 | 1;
  focusMinutes: number;
  sortMode: 'manual' | 'time' | 'flag' | 'created';
}

export interface Data {
  version: 1;
  tasks: Task[];
  categories: Category[];
  templates: Template[];
  sessions: FocusSession[];
  focus: ActiveFocus | null;
  settings: Settings;
}
