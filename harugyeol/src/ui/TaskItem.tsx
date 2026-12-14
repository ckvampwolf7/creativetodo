import { tr } from '../i18n';
import { useRef } from 'react';
import { fmtDate, fmtTime, todayYMD } from '../dates';
import { describeRepeat } from '../repeat';
import { startFocus, updateTask, useData } from '../store';
import type { Task } from '../types';
import { completeTask } from './actions';
import { Icon } from './common';

export function Checkbox({ task, size }: { task: Task; size?: 'sm' }) {
  const ref = useRef<HTMLButtonElement>(null);
  const data = useData();
  const color = task.color ?? data.categories.find((c) => c.id === task.categoryId)?.color;
  return (
    <button
      ref={ref}
      className={'check' + (task.done ? ' done' : '') + (size ? ' ' + size : '')}
      style={color ? ({ '--c': color } as React.CSSProperties) : undefined}
      onClick={(e) => {
        e.stopPropagation();
        completeTask(task.id, ref.current);
      }}
      aria-label={task.done ? tr('완료 취소', 'Mark not done') : tr('완료', 'Mark done')}
      aria-pressed={task.done}
    >
      <Icon name="check" size={size ? 12 : 14} />
    </button>
  );
}

export function TaskItem({
  task,
  onOpen,
  showDate = true,
  drag,
  onFocusNav,
}: {
  task: Task;
  onOpen: (id: string) => void;
  showDate?: boolean;
  drag?: { onDragStart: () => void; onDragOver: (e: React.DragEvent) => void; onDrop: () => void; over: boolean };
  onFocusNav?: () => void;
}) {
  const data = useData();
  const cat = data.categories.find((c) => c.id === task.categoryId);
  const today = todayYMD();
  const overdue = !task.done && task.date && task.date < today;
  const subDone = task.subtasks.filter((s) => s.done).length;
  const color = task.color ?? cat?.color;
  return (
    <div
      className={'task' + (task.done ? ' is-done' : '') + (drag?.over ? ' drag-over' : '')}
      style={color ? ({ '--c': color } as React.CSSProperties) : undefined}
      onClick={() => onOpen(task.id)}
      draggable={!!drag}
      onDragStart={(e) => {
        e.dataTransfer.setData('text/task-id', task.id);
        e.dataTransfer.effectAllowed = 'move';
        drag?.onDragStart();
      }}
      onDragOver={drag?.onDragOver}
      onDrop={(e) => {
        e.preventDefault();
        drag?.onDrop();
      }}
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter') onOpen(task.id);
        if (e.key === ' ') {
          e.preventDefault();
          completeTask(task.id, e.currentTarget.querySelector('.check'));
        }
      }}
    >
      {color && <span className="task-bar" />}
      <Checkbox task={task} />
      <div className="task-main">
        <div className="task-title">
          {task.symbol && <span className="sym">{task.symbol}</span>}
          <span className="t">{task.title || tr('(제목 없음)', '(untitled)')}</span>
        </div>
        <div className="task-meta">
          {showDate && task.date && <span className={overdue ? 'overdue' : ''}>{fmtDate(task.date, today)}</span>}
          {task.time && <span className={overdue ? 'overdue' : ''}>{fmtTime(task.time)}</span>}
          {task.repeat && (
            <span title={describeRepeat(task.repeat)}>
              <Icon name="repeat" size={12} /> {describeRepeat(task.repeat)}
            </span>
          )}
          {task.remindAt && !task.reminded && !task.done && <Icon name="bell" size={12} />}
          {task.subtasks.length > 0 && (
            <span>
              ☑ {subDone}/{task.subtasks.length}
            </span>
          )}
          {task.attachments.length > 0 && (
            <span>
              <Icon name="clip" size={12} /> {task.attachments.length}
            </span>
          )}
          {task.notes && <span>📝</span>}
          {cat && (
            <span className="cat-chip" style={{ '--c': cat.color } as React.CSSProperties}>
              {cat.emoji} {cat.name}
            </span>
          )}
          {task.countdown && task.date && !task.done && <span className="dday">D{dday(task.date, today)}</span>}
        </div>
      </div>
      <div className="task-actions" onClick={(e) => e.stopPropagation()}>
        {!task.done && (
          <button
            className="icon-btn ghost"
            title={tr('이 할 일에 집중하기', 'Focus on this task')}
            onClick={() => {
              startFocus(data.settings.focusMinutes, task);
              onFocusNav?.();
            }}
          >
            <Icon name="timer" size={16} />
          </button>
        )}
        <button className={'icon-btn ghost' + (task.pinned ? ' on' : '')} title={task.pinned ? tr('고정 해제', 'Unpin') : tr('위에 고정', 'Pin to top')} onClick={() => updateTask(task.id, { pinned: !task.pinned })}>
          <Icon name="pin" size={16} />
        </button>
        <button className={'icon-btn ghost flag' + (task.flagged ? ' on' : '')} title={task.flagged ? tr('깃발 해제', 'Remove flag') : tr('깃발', 'Flag')} onClick={() => updateTask(task.id, { flagged: !task.flagged })}>
          <Icon name="flag" size={16} />
        </button>
      </div>
      {(task.flagged || task.pinned) && (
        <div className="task-marks">
          {task.pinned && <Icon name="pin" size={13} className="mark-pin" />}
          {task.flagged && <Icon name="flag" size={13} className="mark-flag" />}
        </div>
      )}
    </div>
  );
}

export function dday(date: string, today: string): string {
  const d = Math.round((new Date(date).getTime() - new Date(today).getTime()) / 86400000);
  return d === 0 ? '-DAY' : d > 0 ? `-${d}` : `+${-d}`;
}
