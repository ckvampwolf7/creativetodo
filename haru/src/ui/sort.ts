import type { Settings, Task } from '../types';

export function sortTasks(list: Task[], mode: Settings['sortMode']): Task[] {
  const key = (t: Task) => (t.date ?? '9999') + (t.time ?? '99:99');
  const by: Record<Settings['sortMode'], (a: Task, b: Task) => number> = {
    manual: (a, b) => a.order - b.order,
    time: (a, b) => key(a).localeCompare(key(b)) || a.order - b.order,
    flag: (a, b) => Number(b.flagged) - Number(a.flagged) || key(a).localeCompare(key(b)),
    created: (a, b) => b.createdAt - a.createdAt,
  };
  return [...list].sort((a, b) => Number(b.pinned) - Number(a.pinned) || by[mode](a, b));
}
