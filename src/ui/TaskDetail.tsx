import { useEffect, useRef } from 'react';
import { completeTask, convertToProject, deleteTask, moveInList, reopenTask, sendToAnytime, sendToSomeday, setAssignee, updateTask, type TaskPatch } from '../domain/rules';
import type { Task } from '../domain/types';
import { activeProjects, assigneesOf, sectionsOf } from '../domain/views';
import { getLocale, t } from '../i18n';
import { useApp } from '../state/AppState';
import type { Route } from '../state/route';
import { Checklist } from './Checklist';
import { ConflictCopies } from './ConflictCopies';
import { useAutosave } from './useAutosave';
import { IconClose, IconDown, IconUp } from './icons';
import { TaskTime } from './TaskTime';
import { siblingIds } from './visible';

interface Props {
  task: Task;
  route: Route;
  onClose: () => void;
  go: (r: Route) => void;
}

export function TaskDetail({ task, route, onClose, go }: Props) {
  const { db, run, today } = useApp();
  const patch = (p: TaskPatch, toast?: string) => run((d, now) => updateTask(d, task.id, p, now), toast ? { toast } : undefined);

  const title = useAutosave(task.title, (v) => v.trim() && v !== task.title && patch({ title: v }));
  const notes = useAutosave(task.notes, (v) => v !== task.notes && patch({ notes: v }));
  const assignee = useAutosave(task.assignee ?? '', (v) => v.trim() !== (task.assignee ?? '') && run((d, now) => setAssignee(d, task.id, v, now)));

  // 다른 탭·기기에서 바뀐 값 반영 (입력 중이 아닐 때)
  useEffect(() => {
    if (document.activeElement?.id !== 'detail-title') title.reset(task.title);
    if (document.activeElement?.id !== 'detail-notes') notes.reset(task.notes);
    if (document.activeElement?.id !== 'detail-assignee') assignee.reset(task.assignee ?? '');
  }, [task.title, task.notes, task.assignee]); // eslint-disable-line react-hooks/exhaustive-deps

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
  const showAssignee = !!project?.features.includes('assignees');
  const knownAssignees = project && showAssignee ? assigneesOf(db, project.id, getLocale()) : [];

  // 프로젝트로 전환: 입력 중인 제목·메모를 먼저 저장하고 한 트랜잭션으로 바꾼 뒤 새 프로젝트로 간다.
  // 실행 취소하면 원래 화면과 작업으로 돌아온다.
  const convert = () => {
    title.flush();
    notes.flush();
    const back = route;
    let projectId: string | undefined;
    const tx = run(
      (d, now) => {
        const r = convertToProject(d, task.id, now);
        projectId = r?.project.id;
        return r?.tx;
      },
      { toast: t('toast.converted'), onUndo: () => go(back) },
    );
    if (tx && projectId) go({ view: 'project', id: projectId });
  };

  // 열리면 키보드·화면 읽기 사용자가 바로 패널 안에 있도록 초점을 옮긴다 (명세 7장 B6)
  const panel = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!panel.current?.contains(document.activeElement)) panel.current?.focus({ preventScroll: true });
  }, []);
  const close = () => {
    title.flush();
    notes.flush();
    assignee.flush();
    onClose();
  };

  return (
    <aside
      ref={panel}
      className="detail"
      aria-label={task.title}
      tabIndex={-1}
      onKeyDown={(e) => {
        // Esc: 패널을 닫는다 (입력 중인 내용은 저장). 한글 조합 중이거나 안쪽 대화상자가 처리한 경우는 제외.
        if (e.key !== 'Escape' || e.nativeEvent.isComposing || e.defaultPrevented || document.querySelector('dialog[open]')) return;
        e.preventDefault();
        close();
      }}
    >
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
        <button type="button" className="icon-btn" aria-label={t('detail.close')} onClick={close}>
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
      <ConflictCopies entity="tasks" id={task.id} current={notes.value} copies={task.conflicts} beforeChange={notes.flush} onUse={notes.reset} />

      <Checklist task={task} />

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

      {showAssignee && (
        <label className="field">
          <span className="field__label">{t('detail.assignee')}</span>
          <input
            id="detail-assignee"
            value={assignee.value}
            maxLength={60}
            list={`assignees-${task.id}`}
            placeholder={t('detail.assigneeHint')}
            autoComplete="off"
            enterKeyHint="done"
            onChange={(e) => assignee.set(e.target.value)}
            onBlur={assignee.flush}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.keyCode !== 229) (e.target as HTMLInputElement).blur();
            }}
          />
          <datalist id={`assignees-${task.id}`}>
            {knownAssignees.map((n) => (
              <option key={n} value={n} />
            ))}
          </datalist>
        </label>
      )}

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
        {!done && (
          <button type="button" className="btn" onClick={convert} title={t('detail.convertHint')}>
            {t('detail.convert')}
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
