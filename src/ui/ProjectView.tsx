/** 프로젝트 화면: 목록/보드, ‘+’ 메뉴로 붙이는 문서·보드·담당자 (명세 3장) */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  addSection,
  completeProject,
  completeTask,
  deleteProject,
  deleteSection,
  moveOnBoard,
  openTasksOfProject,
  renameSection,
  reopenProject,
  setProjectFeature,
  updateProject,
} from '../domain/rules';
import type { Project, ProjectFeature, Task } from '../domain/types';
import * as V from '../domain/views';
import { getLocale, t, type MessageKey } from '../i18n';
import { useApp } from '../state/AppState';
import type { Route } from '../state/route';
import { AddInput } from './AddInput';
import { ChoiceDialog } from './Dialog';
import { relDate } from './format';
import { IconDown, IconFlag, IconMenu, IconNext, IconPlus, IconPrev, IconProject, IconUp } from './icons';
import { InlineName } from './InlineName';
import { Markdown } from './Markdown';
import { ConflictCopies } from './ConflictCopies';
import { TaskList } from './TaskRow';
import { useAutosave } from './useAutosave';
import { Empty, Header, useAdd, type ViewProps } from './Views';

const FEATURES: ProjectFeature[] = ['doc', 'board', 'assignees'];

/** 목록/보드 선택은 이 기기의 화면 설정으로만 둔다 */
const layoutKey = (id: string) => `creativetodo.layout.${id}`;
function loadLayout(id: string): 'list' | 'board' {
  try {
    return localStorage.getItem(layoutKey(id)) === 'list' ? 'list' : 'board';
  } catch {
    return 'board';
  }
}
function saveLayout(id: string, v: 'list' | 'board') {
  try {
    localStorage.setItem(layoutKey(id), v);
  } catch {
    /* 저장 공간을 쓸 수 없으면 이번 화면에서만 */
  }
}

/** 담당자 거르기: '' 전체, NONE 미지정, 그 밖은 이름 */
const NONE = '\u0000none';

export function ProjectView(props: ViewProps & { route: Route & { view: 'project' } }) {
  // 프로젝트가 바뀌면 화면 상태(거르기·보기 방식)를 새로 시작한다
  return <ProjectPage key={props.route.id} {...props} />;
}

function ProjectPage({ route, openTask, go, narrow }: ViewProps & { route: Route & { view: 'project' } }) {
  const { db, run } = useApp();
  const pv = V.projectView(db, route.id);
  const [completeAsk, setCompleteAsk] = useState(false);
  const [deleteAsk, setDeleteAsk] = useState(false);
  const [showDone, setShowDone] = useState(false);
  const [addingSection, setAddingSection] = useState(false);
  const [layout, setLayoutState] = useState<'list' | 'board'>(() => loadLayout(route.id));
  const [who, setWho] = useState('');
  const add = useAdd({ kind: 'project', projectId: route.id });
  if (!pv || pv.project.deletedAt) {
    return (
      <section className="view">
        <Header title={t('nav.anytime')} narrow={narrow} go={go} />
        <Empty k="empty.anytime" />
      </section>
    );
  }
  const p: Project = pv.project;
  const has = (f: ProjectFeature) => p.features.includes(f);
  const areas = Object.values(db.areas).sort((a, b) => a.order - b.order);
  const total = Object.values(db.tasks).filter((x) => x.projectId === p.id && !x.deletedAt).length;
  const progress = total ? pv.completed.length / total : 0;
  const open = openTasksOfProject(db, p.id).length;
  const board = has('board') && layout === 'board';
  const showAssignee = has('assignees');
  const names = showAssignee ? V.assigneesOf(db, p.id, getLocale()) : [];
  const filterOn = showAssignee && who !== '';
  const keep = (x: Task) => !filterOn || (who === NONE ? !x.assignee : x.assignee === who);
  const setLayout = (v: 'list' | 'board') => {
    setLayoutState(v);
    saveLayout(p.id, v);
  };

  const complete = () => {
    if (open === 0) run((d, now) => completeProject(d, p.id, now), { toast: t('toast.projectCompleted') });
    else setCompleteAsk(true);
  };

  const toggleFeature = (f: ProjectFeature, on: boolean) => {
    run((d, now) => setProjectFeature(d, p.id, f, on, now), on ? undefined : { toast: t('feature.hidden', { name: t(`feature.${f}` as MessageKey) }) });
    if (f === 'board' && on) setLayout('board');
    if (f === 'assignees' && !on) setWho('');
  };

  const columns = [{ id: null as string | null, name: t('detail.noSection'), tasks: pv.unsectioned }, ...pv.sections.map((s) => ({ id: s.section.id as string | null, name: s.section.name, tasks: s.tasks }))];

  return (
    <section className={`view view--project ${board ? 'view--board' : ''}`}>
      <header className="view-head">
        {narrow && (
          <button type="button" className="icon-btn view-head__menu" aria-label={t('nav.menu')} onClick={() => go({ view: 'nav' })}>
            <IconMenu />
          </button>
        )}
        <span className="view-head__icon" aria-hidden="true">
          <IconProject progress={progress} width={28} height={28} />
        </span>
        <div className="view-head__text">
          <h1 className="view-title">
            <InlineName value={p.name} label={t('project.name')} onSave={(name) => run((d, now) => updateProject(d, p.id, { name }, now))} className="view-title__input" />
          </h1>
        </div>
        <div className="view-head__tools">
          <FeatureMenu project={p} onToggle={toggleFeature} />
        </div>
      </header>

      <div className="project-meta">
        <label className="field field--inline">
          <span className="field__label">{t('project.area')}</span>
          <select value={p.areaId ?? ''} onChange={(e) => run((d, now) => updateProject(d, p.id, { areaId: e.target.value || null }, now))}>
            <option value="">{t('detail.none')}</option>
            {areas.map((a) => (
              <option key={a.id} value={a.id}>{a.name}</option>
            ))}
          </select>
        </label>
        <label className="field field--inline">
          <span className="field__label">{t('project.deadline')}</span>
          <input type="date" value={p.deadline ?? ''} onChange={(e) => run((d, now) => updateProject(d, p.id, { deadline: e.target.value || null }, now))} />
        </label>
        <span className="project-meta__actions">
          {p.completedAt ? (
            <button type="button" className="btn btn--small" onClick={() => run((d, now) => reopenProject(d, p.id, now))}>
              {t('project.reopen')}
            </button>
          ) : (
            <button type="button" className="btn btn--small" onClick={complete}>
              {t('project.complete')}
            </button>
          )}
          <button type="button" className="btn btn--small btn--danger" onClick={() => setDeleteAsk(true)}>
            {t('project.delete')}
          </button>
        </span>
      </div>

      {has('doc') && <ProjectDoc project={p} onHide={() => toggleFeature('doc', false)} />}

      {(has('board') || showAssignee) && (
        <div className="project-bar">
          {has('board') && (
            <div className="segmented" role="group" aria-label={t('project.layout')}>
              <button type="button" aria-pressed={!board} onClick={() => setLayout('list')}>
                {t('project.list')}
              </button>
              <button type="button" aria-pressed={board} onClick={() => setLayout('board')}>
                {t('feature.board')}
              </button>
            </div>
          )}
          {showAssignee && (
            <label className="field field--inline">
              <span className="field__label">{t('detail.assignee')}</span>
              <select value={who} onChange={(e) => setWho(e.target.value)}>
                <option value="">{t('assignee.all')}</option>
                {names.map((n) => (
                  <option key={n} value={n}>{n}</option>
                ))}
                <option value={NONE}>{t('assignee.none')}</option>
              </select>
            </label>
          )}
        </div>
      )}

      {!p.completedAt && <AddInput draftKey={`project:${p.id}`} label={t('add.here')} buttonLabel={t('add.here')} onSubmit={add} />}
      {total === 0 && <Empty k="empty.project" />}

      {board ? (
        <Board projectId={p.id} columns={columns.map((c) => ({ ...c, tasks: c.tasks.filter(keep) }))} filtered={filterOn} selectedId={route.task} onOpen={openTask} showAssignee={showAssignee} readOnly={!!p.completedAt} />
      ) : (
        <>
          <TaskList tasks={pv.unsectioned.filter(keep)} selectedId={route.task} onOpen={openTask} showProject={false} showAssignee={showAssignee} />
          {pv.sections.map(({ section, tasks }) => (
            <SectionBlock key={section.id} projectId={p.id} sectionId={section.id} name={section.name}>
              <TaskList tasks={tasks.filter(keep)} selectedId={route.task} onOpen={openTask} showProject={false} showAssignee={showAssignee} label={section.name} />
            </SectionBlock>
          ))}
        </>
      )}

      {!p.completedAt &&
        (addingSection ? (
          <AddInput
            draftKey={`section:${p.id}`}
            label={t('project.sectionName')}
            placeholder={t('project.sectionName')}
            buttonLabel={t('project.addSection')}
            autoFocus
            onCancel={() => setAddingSection(false)}
            onSubmit={(name) => {
              const ok = !!run((d, now) => addSection(d, p.id, name, now)?.tx);
              if (ok) setAddingSection(false);
              return ok;
            }}
          />
        ) : (
          <button type="button" className="btn btn--ghost" onClick={() => setAddingSection(true)}>
            + {t('project.addSection')}
          </button>
        ))}

      {pv.completed.length > 0 && (
        <div className="done-group">
          <button type="button" className="btn btn--ghost" aria-expanded={showDone} onClick={() => setShowDone(!showDone)}>
            {t('project.completed', { n: pv.completed.length })}
          </button>
          {showDone && <TaskList tasks={pv.completed.filter(keep)} selectedId={route.task} onOpen={openTask} showProject={false} showAssignee={showAssignee} />}
        </div>
      )}

      <ChoiceDialog
        open={completeAsk}
        title={t('project.complete')}
        message={t('project.completeAsk', { n: open })}
        onClose={() => setCompleteAsk(false)}
        cancelLabel={t('confirm.cancel')}
        choices={[
          { label: t('project.completeAll'), primary: true, onSelect: () => run((d, now) => completeProject(d, p.id, now, 'completeAll'), { toast: t('toast.projectCompleted') }) },
          { label: t('project.detach'), hint: t('project.detachHint'), onSelect: () => run((d, now) => completeProject(d, p.id, now, 'detach'), { toast: t('toast.projectCompleted') }) },
        ]}
      />
      <ChoiceDialog
        open={deleteAsk}
        title={t('project.delete')}
        message={t('confirm.deleteProject', { n: total })}
        onClose={() => setDeleteAsk(false)}
        cancelLabel={t('confirm.cancel')}
        choices={[
          {
            label: t('project.delete'),
            danger: true,
            onSelect: () => {
              run((d, now) => deleteProject(d, p.id, now), { toast: t('toast.deleted') });
              go({ view: p.areaId ? 'area' : 'anytime', ...(p.areaId ? { id: p.areaId } : {}) } as Route);
            },
          },
        ]}
      />
    </section>
  );
}

/** ‘+’ 메뉴: 기능을 붙이거나 숨긴다. 숨겨도 내용은 남는다. */
function FeatureMenu({ project, onToggle }: { project: Project; onToggle: (f: ProjectFeature, on: boolean) => void }) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
        btn.current?.focus();
      }
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey, true);
    };
  }, [open]);
  return (
    <div className="menu-wrap" ref={wrap}>
      <button
        ref={btn}
        type="button"
        className="btn btn--small"
        aria-expanded={open}
        aria-controls={`features-${project.id}`}
        onClick={() => setOpen(!open)}
      >
        <IconPlus width={18} height={18} />
        {t('feature.menu')}
      </button>
      {open && (
        <div className="menu" id={`features-${project.id}`} role="group" aria-label={t('feature.menu')}>
          {FEATURES.map((f) => {
            const on = project.features.includes(f);
            return (
              <label key={f} className="menu__item">
                <input type="checkbox" checked={on} onChange={() => onToggle(f, !on)} />
                <span>
                  <span className="menu__label">{t(`feature.${f}` as MessageKey)}</span>
                  <span className="menu__hint">{t(`feature.${f}Hint` as MessageKey)}</span>
                </span>
              </label>
            );
          })}
          <p className="menu__note">{t('feature.keepNote')}</p>
        </div>
      )}
    </div>
  );
}

/** 프로젝트 문서: 마크다운 메모, 자동 저장 */
function ProjectDoc({ project, onHide }: { project: Project; onHide: () => void }) {
  const { run } = useApp();
  const doc = useAutosave(project.doc, (v) => v !== project.doc && run((d, now) => updateProject(d, project.id, { doc: v }, now)));
  const [editing, setEditing] = useState(() => !project.doc.trim());
  const id = `doc-${project.id}`;
  useEffect(() => {
    if (document.activeElement?.id !== id) doc.reset(project.doc);
  }, [project.doc]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <section className="doc" aria-labelledby={`${id}-h`}>
      <div className="doc__head">
        <h2 id={`${id}-h`} className="doc__title">{t('feature.doc')}</h2>
        <button
          type="button"
          className="btn btn--small btn--ghost"
          onClick={() => {
            if (editing) doc.flush();
            setEditing(!editing);
          }}
        >
          {editing ? t('doc.done') : t('doc.edit')}
        </button>
        <button type="button" className="btn btn--small btn--ghost" onClick={onHide}>
          {t('feature.hide')}
        </button>
      </div>
      {editing ? (
        <>
          <label className="sr-only" htmlFor={id}>{t('feature.doc')}</label>
          <textarea
            id={id}
            className="doc__input"
            rows={8}
            value={doc.value}
            placeholder={t('doc.placeholder')}
            onChange={(e) => doc.set(e.target.value)}
            onBlur={doc.flush}
          />
        </>
      ) : doc.value.trim() ? (
        <div className="doc__view">
          <Markdown source={doc.value} />
        </div>
      ) : (
        <p className="doc__empty">{t('doc.empty')}</p>
      )}
      <ConflictCopies entity="projects" id={project.id} current={doc.value} copies={project.conflicts} beforeChange={doc.flush} onUse={doc.reset} />
    </section>
  );
}

interface Column {
  id: string | null;
  name: string;
  tasks: Task[];
}

/** 보드: 섹션별 열. 카드는 버튼으로(드래그 없이) 또는 끌어서 옮긴다. 섹션과 순서만 바뀐다. */
function Board({
  projectId,
  columns,
  filtered,
  selectedId,
  onOpen,
  showAssignee,
  readOnly,
}: {
  projectId: string;
  columns: Column[];
  filtered: boolean;
  selectedId?: string;
  onOpen: (id: string) => void;
  showAssignee: boolean;
  readOnly: boolean;
}) {
  const { run } = useApp();
  const [dragId, setDragId] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const move = (taskId: string, sectionId: string | null, beforeId: string | null, name: string) =>
    run((d, now) => moveOnBoard(d, taskId, sectionId, beforeId, now), { toast: t('board.moved', { name }) });

  const drop = (col: Column, beforeId: string | null) => {
    if (dragId && !readOnly) move(dragId, col.id, beforeId === dragId ? null : beforeId, col.name);
    setDragId(null);
    setOver(null);
  };

  return (
    <div className="board" role="list" aria-label={t('feature.board')}>
      {columns.map((col, ci) => {
        const colKey = col.id ?? '';
        return (
          <section
            key={colKey}
            role="listitem"
            className={`board__col ${over === `col:${colKey}` ? 'is-over' : ''}`}
            aria-labelledby={`col-${projectId}-${colKey}`}
            onDragOver={(e) => {
              if (!dragId) return;
              e.preventDefault();
              setOver(`col:${colKey}`);
            }}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(null);
            }}
            onDrop={(e) => {
              e.preventDefault();
              drop(col, null);
            }}
          >
            <h2 className="board__head" id={`col-${projectId}-${colKey}`}>
              <span className="board__name">{col.name}</span>
              <span className="board__count">{col.tasks.length}</span>
            </h2>
            <ul className="board__cards">
              {col.tasks.map((task, i) => (
                <Card
                  key={task.id}
                  task={task}
                  selected={task.id === selectedId}
                  onOpen={onOpen}
                  showAssignee={showAssignee}
                  readOnly={readOnly}
                  // 거르기 중에는 보이는 카드 기준 위아래가 실제 순서와 다를 수 있어 열 이동만 허용한다
                  canUp={!filtered && i > 0}
                  canDown={!filtered && i < col.tasks.length - 1}
                  prevCol={columns[ci - 1]}
                  nextCol={columns[ci + 1]}
                  onUp={() => move(task.id, col.id, col.tasks[i - 1].id, col.name)}
                  onDown={() => move(task.id, col.id, col.tasks[i + 2]?.id ?? null, col.name)}
                  onLeft={() => move(task.id, columns[ci - 1].id, null, columns[ci - 1].name)}
                  onRight={() => move(task.id, columns[ci + 1].id, null, columns[ci + 1].name)}
                  dragging={dragId === task.id}
                  dropBefore={over === `card:${task.id}`}
                  onDragStart={() => setDragId(task.id)}
                  onDragEnd={() => {
                    setDragId(null);
                    setOver(null);
                  }}
                  onDragOverCard={() => setOver(`card:${task.id}`)}
                  onDropCard={() => drop(col, task.id)}
                />
              ))}
            </ul>
            {!readOnly && <ColumnAdd projectId={projectId} sectionId={col.id} name={col.name} />}
          </section>
        );
      })}
    </div>
  );
}

function ColumnAdd({ projectId, sectionId, name }: { projectId: string; sectionId: string | null; name: string }) {
  const [adding, setAdding] = useState(false);
  const add = useAdd({ kind: 'project', projectId, sectionId });
  if (!adding) {
    return (
      <button type="button" className="btn btn--small btn--ghost board__add" onClick={() => setAdding(true)} aria-label={t('board.addTo', { name })}>
        + {t('add.here')}
      </button>
    );
  }
  return (
    <AddInput
      className="add-input--compact"
      draftKey={`board:${projectId}:${sectionId ?? ''}`}
      label={t('board.addTo', { name })}
      buttonLabel={t('add.here')}
      autoFocus
      onCancel={() => setAdding(false)}
      onSubmit={add}
    />
  );
}

function Card(props: {
  task: Task;
  selected: boolean;
  onOpen: (id: string) => void;
  showAssignee: boolean;
  readOnly: boolean;
  canUp: boolean;
  canDown: boolean;
  prevCol?: Column;
  nextCol?: Column;
  onUp: () => void;
  onDown: () => void;
  onLeft: () => void;
  onRight: () => void;
  dragging: boolean;
  dropBefore: boolean;
  onDragStart: () => void;
  onDragEnd: () => void;
  onDragOverCard: () => void;
  onDropCard: () => void;
}) {
  const { task, readOnly } = props;
  const { db, run, today } = useApp();
  const title = task.title || t('task.untitled');
  const dl = V.effectiveDeadline(db, task);
  const tags: { text: string; due?: boolean }[] = [];
  if (task.doDate) tags.push({ text: t('task.doDate', { date: relDate(task.doDate, today) }) });
  if (dl) tags.push({ text: dl < today ? t('task.overdue', { date: relDate(dl, today) }) : dl === today ? t('task.dueToday') : t('task.due', { date: relDate(dl, today) }), due: dl <= today });
  if (props.showAssignee && task.assignee) tags.push({ text: t('task.assignee', { name: task.assignee }) });
  if (task.checklist.length) tags.push({ text: t('checklist.count', { done: task.checklist.filter((c) => c.done).length, total: task.checklist.length }) });
  return (
    <li
      className={`card ${props.selected ? 'card--selected' : ''} ${props.dragging ? 'is-dragging' : ''} ${props.dropBefore ? 'is-drop-before' : ''}`}
      draggable={!readOnly}
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', task.id);
        props.onDragStart();
      }}
      onDragEnd={props.onDragEnd}
      onDragOver={(e) => {
        e.preventDefault();
        e.stopPropagation();
        props.onDragOverCard();
      }}
      onDrop={(e) => {
        e.preventDefault();
        e.stopPropagation();
        props.onDropCard();
      }}
    >
      <div className="card__main">
        <button
          type="button"
          role="checkbox"
          aria-checked={false}
          aria-label={t('task.completeLabel', { title })}
          className="check"
          disabled={readOnly}
          onClick={() => run((d, now) => completeTask(d, task.id, now), { toast: t('toast.completed') })}
        >
          <svg viewBox="0 0 20 20" aria-hidden="true">
            <path d="M5 10.4 8.4 13.8 15 6.6" />
          </svg>
        </button>
        <button type="button" className="card__body" onClick={() => props.onOpen(task.id)} aria-current={props.selected ? 'true' : undefined}>
          <span className="card__title">{title}</span>
          {tags.length > 0 && (
            <span className="task__meta">
              {tags.map((g) => (
                <span key={g.text} className={`tag ${g.due ? 'tag--due' : ''}`}>
                  {g.due && <IconFlag />}
                  {g.text}
                </span>
              ))}
            </span>
          )}
        </button>
      </div>
      {!readOnly && (
        <div className="card__move" role="group" aria-label={t('board.moveGroup', { title })}>
          <MoveBtn label={props.prevCol ? t('board.toColumn', { title, name: props.prevCol.name }) : ''} disabled={!props.prevCol} onClick={props.onLeft}>
            <IconPrev width={16} height={16} />
          </MoveBtn>
          <MoveBtn label={t('board.up', { title })} disabled={!props.canUp} onClick={props.onUp}>
            <IconUp width={16} height={16} />
          </MoveBtn>
          <MoveBtn label={t('board.down', { title })} disabled={!props.canDown} onClick={props.onDown}>
            <IconDown width={16} height={16} />
          </MoveBtn>
          <MoveBtn label={props.nextCol ? t('board.toColumn', { title, name: props.nextCol.name }) : ''} disabled={!props.nextCol} onClick={props.onRight}>
            <IconNext width={16} height={16} />
          </MoveBtn>
        </div>
      )}
    </li>
  );
}

function MoveBtn({ label, disabled, onClick, children }: { label: string; disabled: boolean; onClick: () => void; children: ReactNode }) {
  if (disabled) return <span className="icon-btn icon-btn--small card__gap" aria-hidden="true" />;
  return (
    <button type="button" className="icon-btn icon-btn--small" aria-label={label} title={label} onClick={onClick}>
      {children}
    </button>
  );
}

function SectionBlock({ projectId, sectionId, name, children }: { projectId: string; sectionId: string; name: string; children: ReactNode }) {
  const { run } = useApp();
  const add = useAdd({ kind: 'project', projectId, sectionId });
  const [adding, setAdding] = useState(false);
  return (
    <div className="section">
      <div className="section__head">
        <InlineName value={name} label={t('project.sectionName')} className="section__name" onSave={(v) => run((d, now) => renameSection(d, sectionId, v, now))} />
        <button type="button" className="btn btn--small btn--ghost" onClick={() => setAdding(!adding)} aria-expanded={adding}>
          + {t('add.here')}
        </button>
        <button type="button" className="btn btn--small btn--ghost" onClick={() => run((d, now) => deleteSection(d, sectionId, now), { toast: t('toast.sectionDeleted') })}>
          {t('project.deleteSection')}
        </button>
      </div>
      {adding && <AddInput draftKey={`sec:${sectionId}`} label={t('add.here')} buttonLabel={t('add.here')} onSubmit={add} autoFocus onCancel={() => setAdding(false)} />}
      {children}
    </div>
  );
}
