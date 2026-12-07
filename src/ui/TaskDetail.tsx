import { useEffect, useRef, useState } from 'react';
import { completeTask, deleteTask, moveInList, reopenTask, sendToAnytime, sendToSomeday, updateTask, type TaskPatch } from '../domain/rules';
import type { Task } from '../domain/types';
import { activeProjects, sectionsOf } from '../domain/views';
import { t } from '../i18n';
import { useApp } from '../state/AppState';
import type { Route } from '../state/route';
import { IconClose, IconDown, IconUp } from './icons';
import { TaskTime } from './TaskTime';
import { siblingIds } from './visible';

interface Props {
  task: Task;
  route: Route;
  onClose: () => void;
}

/** 텍스트는 입력을 멈추면 자동 저장하고, 패널을 닫거나 다른 칸으로 옮겨도 저장한다 */
function useAutosave(initial: string, save: (v: string) => void, delay = 500) {
  const [value, setValue] = useState(initial);
  const timer = useRef<number | undefined>(undefined);
  const latest = useRef(initial);
  const saveRef = useRef(save);
  saveRef.current = save;
  const flush = () => {
    window.clearTimeout(timer.current);
    timer.current = undefined;
    saveRef.current(latest.current);
  };
  useEffect(() => () => {
    if (timer.current !== undefined) flush();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return {
    value,
    set: (v: string) => {
      setValue(v);
      latest.current = v;
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(flush, delay);
    },
    flush,
    reset: (v: string) => {
      setValue(v);
      latest.current = v;
    },
  };
}

export function TaskDetail({ task, route, onClose }: Props) {
  const { db, run, today } = useApp();
  const patch = (p: TaskPatch, toast?: string) => run((d, now) => updateTask(d, task.id, p, now), toast ? { toast } : undefined);

  const title = useAutosave(task.title, (v) => v.trim() && v !== task.title && patch({ title: v }));
  const notes = useAutosave(task.notes, (v) => v !== task.notes && patch({ notes: v }));

  // 다른 탭·기기에서 바뀐 값 반영 (입력 중이 아닐 때)
  useEffect(() => {
    if (document.activeElement?.id !== 'detail-title') title.reset(task.title);
    if (document.activeElement?.id !== 'detail-notes') notes.reset(task.notes);
  }, [task.title, task.notes]); // eslint-disable-line react-hooks/exhaustive-deps

  const project = task.projectId ? db.projects[task.projectId] : undefined;
  const sections = project ? sectionsOf(db, project.id) : [];
  const areas = Object.values(db.areas).sort((a, b) => a.order - b.order);
  const projects = activeProjects(db);
  const where = task.projectId ? `project:${task.projectId}` : task.areaId ? `area:${task.areaId}` : '';
  const siblings = siblingIds(db, route, today, task);
  const idx = siblings.indexOf(task.id);
  const done = !!task.completedAt;

  const setWhere = (v: string) => {
    if (v.startsWith('project:')) patch({ projectId: v.slice(8) }, t('toast.moved'));
    else if (v.startsWith('area:')) patch({ projectId: null, areaId: v.slice(5) }, t('toast.moved'));
    else patch({ projectId: null, areaId: null }, t('toast.moved'));
  };

  const move = (dir: -1 | 1) => run((d, now) => moveInList(d, siblings, task.id, dir, now));

  return (
    <aside className="detail" aria-label={task.title}>
      <div className="detail__bar">
        <span className="detail__status">{t(`detail.status.${task.status}`)}</span>
        {idx >= 0 && (
          <>
            <button type="button" className="icon-btn" aria-label={t('detail.moveUp')} disabled={idx <= 0} onClick={() => move(-1)}>
              <IconUp />
            </button>
            <button type="button" className="icon-btn" aria-label={t('detail.moveDown')} disabled={idx >= siblings.length - 1} onClick={() => move(1)}>
              <IconDown />
            </button>
          </>
        )}
        <button type="button" className="icon-btn" aria-label={t('detail.close')} onClick={() => { title.flush(); notes.flush(); onClose(); }}>
          <IconClose />
        </button>
      </div>

      <label className="sr-only" htmlFor="detail-title">{t('detail.title')}</label>
      <textarea
        id="detail-title"
        className="detail__title"
        rows={1}
        value={title.value}
        maxLength={500}
        enterKeyHint="done"
        onChange={(e) => title.set(e.target.value.replace(/\n/g, ' '))}
        onBlur={title.flush}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.keyCode !== 229) {
            e.preventDefault();
            title.flush();
            (e.target as HTMLTextAreaElement).blur();
          }
        }}
      />

      <label className="field">
        <span className="field__label">{t('detail.notes')}</span>
        <textarea id="detail-notes" className="detail__notes" rows={5} value={notes.value} onChange={(e) => notes.set(e.target.value)} onBlur={notes.flush} />
      </label>

      <div className="field-grid">
        <label className="field">
          <span className="field__label">{t('detail.doDate')}</span>
          <span className="field__row">
            <input type="date" value={task.doDate ?? ''} onChange={(e) => patch({ doDate: e.target.value || null })} />
            {task.doDate !== today && (
              <button type="button" className="btn btn--small" onClick={() => patch({ doDate: today })}>
                {t('detail.toToday')}
              </button>
            )}
          </span>
        </label>
        <label className="field">
          <span className="field__label">{t('detail.deadline')}</span>
          <input type="date" value={task.deadline ?? ''} onChange={(e) => patch({ deadline: e.target.value || null })} />
        </label>
        <label className="field">
          <span className="field__label">{t('detail.duration')}</span>
          <input
            type="number"
            inputMode="numeric"
            min={1}
            max={1440}
            step={5}
            value={task.durationMin ?? ''}
            onChange={(e) => patch({ durationMin: e.target.value ? Number(e.target.value) : null })}
          />
        </label>
        <label className="field">
          <span className="field__label">{t('detail.where')}</span>
          <select value={where} onChange={(e) => setWhere(e.target.value)}>
            <option value="">{t('detail.none')}</option>
            {areas.length > 0 && (
              <optgroup label={t('detail.areaGroup')}>
                {areas.map((a) => (
                  <option key={a.id} value={`area:${a.id}`}>{a.name}</option>
                ))}
              </optgroup>
            )}
            {projects.length > 0 && (
              <optgroup label={t('detail.projectGroup')}>
                {projects.map((p) => (
                  <option key={p.id} value={`project:${p.id}`}>
                    {p.areaId && db.areas[p.areaId] ? `${db.areas[p.areaId].name} / ${p.name}` : p.name}
                  </option>
                ))}
              </optgroup>
            )}
          </select>
        </label>
        {project && sections.length > 0 && (
          <label className="field">
            <span className="field__label">{t('detail.section')}</span>
            <select value={task.sectionId ?? ''} onChange={(e) => patch({ sectionId: e.target.value || null })}>
              <option value="">{t('detail.noSection')}</option>
              {sections.map((s) => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </select>
          </label>
        )}
      </div>

      <TaskTime task={task} />

      <div className="detail__actions">
        {done ? (
          <button type="button" className="btn" onClick={() => run((d, now) => reopenTask(d, task.id, now))}>
            {t('task.reopen')}
          </button>
        ) : (
          <button type="button" className="btn btn--primary" onClick={() => run((d, now) => completeTask(d, task.id, now), { toast: t('toast.completed') })}>
            {t('task.complete')}
          </button>
        )}
        {task.status === 'inbox' && !done && (
          <button type="button" className="btn" onClick={() => run((d, now) => sendToAnytime(d, task.id, now), { toast: t('toast.moved') })}>
            {t('detail.toAnytime')}
          </button>
        )}
        {task.status !== 'someday' && !done && (
          <button type="button" className="btn" onClick={() => run((d, now) => sendToSomeday(d, task.id, now), { toast: t('toast.moved') })}>
            {t('detail.toSomeday')}
          </button>
        )}
        <button
          type="button"
          className="btn btn--danger"
          onClick={() => {
            run((d, now) => deleteTask(d, task.id, now), { toast: t('toast.deleted') });
            onClose();
          }}
        >
          {t('detail.delete')}
        </button>
      </div>
    </aside>
  );
}
