import type { Task } from '../domain/types';
import { effectiveDeadline } from '../domain/views';
import { t } from '../i18n';
import { useApp } from '../state/AppState';
import { completeTask, reopenTask } from '../domain/rules';
import { relDate } from './format';
import { IconFlag } from './icons';

interface Props {
  task: Task;
  selected: boolean;
  onOpen: (id: string) => void;
  carriedDays?: number;
  /** 목록 맥락에 따라 덧붙일 표시 (예정의 ‘실행’/‘마감’) */
  extra?: string;
  showProject?: boolean;
  /** 프로젝트에 담당자 기능이 켜져 있으면 이름표 표시 */
  showAssignee?: boolean;
}

export function TaskRow({ task, selected, onOpen, carriedDays = 0, extra, showProject = true, showAssignee = false }: Props) {
  const { db, run, today } = useApp();
  const done = !!task.completedAt;
  const dl = effectiveDeadline(db, task);
  const project = task.projectId ? db.projects[task.projectId] : undefined;
  const area = !project && task.areaId ? db.areas[task.areaId] : undefined;
  const title = task.title || t('task.untitled');

  const toggle = () => {
    if (done) run((d, now) => reopenTask(d, task.id, now), { toast: undefined });
    else run((d, now) => completeTask(d, task.id, now), { toast: t('toast.completed') });
  };

  const meta: { text: string; tone?: 'warn' | 'due' }[] = [];
  if (extra) meta.push({ text: extra });
  if (carriedDays > 0) meta.push({ text: t('task.carried', { n: carriedDays }), tone: 'warn' });
  if (dl && !done) {
    if (dl < today) meta.push({ text: t('task.overdue', { date: relDate(dl, today) }), tone: 'due' });
    else if (dl === today) meta.push({ text: t('task.dueToday'), tone: 'due' });
    else meta.push({ text: t('task.due', { date: relDate(dl, today) }) });
  }
  if (showAssignee && task.assignee) meta.push({ text: t('task.assignee', { name: task.assignee }) });
  if (task.checklist.length > 0 && !done) meta.push({ text: t('checklist.count', { done: task.checklist.filter((c) => c.done).length, total: task.checklist.length }) });
  if (showProject && project) meta.push({ text: project.name });
  else if (showProject && area) meta.push({ text: area.name });

  return (
    <li className={`task ${done ? 'task--done' : ''} ${selected ? 'task--selected' : ''}`}>
      <button
        type="button"
        role="checkbox"
        aria-checked={done}
        aria-label={t('task.completeLabel', { title })}
        className="check"
        onClick={toggle}
      >
        <svg viewBox="0 0 20 20" aria-hidden="true">
          <path d="M5 10.4 8.4 13.8 15 6.6" />
        </svg>
      </button>
      <button type="button" className="task__body" onClick={() => onOpen(task.id)} aria-current={selected ? 'true' : undefined}>
        <span className="task__title">{title}</span>
        {(meta.length > 0 || task.notes) && (
          <span className="task__meta">
            {meta.map((m) => (
              <span key={m.text} className={`tag ${m.tone ? `tag--${m.tone}` : ''}`}>
                {m.tone === 'due' && <IconFlag />}
                {m.text}
              </span>
            ))}
            {task.notes && <span className="task__note" aria-hidden="true">{task.notes.split('\n')[0]}</span>}
          </span>
        )}
      </button>
    </li>
  );
}

export function TaskList({ tasks, selectedId, onOpen, showProject, showAssignee, label }: { tasks: Task[]; selectedId?: string; onOpen: (id: string) => void; showProject?: boolean; showAssignee?: boolean; label?: string }) {
  if (tasks.length === 0) return null;
  return (
    <ul className="tasks" aria-label={label}>
      {tasks.map((task) => (
        <TaskRow key={task.id} task={task} selected={task.id === selectedId} onOpen={onOpen} showProject={showProject} showAssignee={showAssignee} />
      ))}
    </ul>
  );
}
