import { useState, type ReactNode } from 'react';
import { addTask, deleteArea, renameArea, reopenProject, restoreProject, restoreTask, type AddTarget } from '../domain/rules';
import * as V from '../domain/views';
import { t, type MessageKey } from '../i18n';
import { useApp } from '../state/AppState';
import type { Route } from '../state/route';
import { AddInput } from './AddInput';
import { InlineName } from './InlineName';
import { ChoiceDialog } from './Dialog';
import { durationText, fullDate, relDate, shortDateTime } from './format';
import { addDays } from '../domain/dates';
import type { ISODate } from '../domain/types';
import { clock, MINUTE } from '../domain/zoned';
import { DaySchedule, type EventRef } from './DaySchedule';
import { IconMenu, IconNext, IconPrev, IconProject, IconRepeat, IconTrash } from './icons';
import { TaskList, TaskRow } from './TaskRow';

/** 시간표에서 여는 대화상자 (App 이 가지고 있다) */
export interface ScheduleActions {
  openEvent: (e: EventRef) => void;
  addEvent: (date: ISODate) => void;
  reschedule: (date: ISODate) => void;
}

export interface ViewProps {
  route: Route;
  openTask: (id: string) => void;
  go: (r: Route) => void;
  /** 좁은 화면에서 메뉴 버튼 표시 */
  narrow: boolean;
  sched: ScheduleActions;
}

export function Header({ title, sub, narrow, go, children, big }: { title: ReactNode; sub?: ReactNode; narrow: boolean; go: (r: Route) => void; children?: ReactNode; big?: boolean }) {
  return (
    <header className={`view-head ${big ? 'view-head--big' : ''}`}>
      {narrow && (
        <button type="button" className="icon-btn view-head__menu" aria-label={t('nav.menu')} onClick={() => go({ view: 'nav' })}>
          <IconMenu />
        </button>
      )}
      <div className="view-head__text">
        <h1 className="view-title">{title}</h1>
        {sub && <p className="view-sub">{sub}</p>}
      </div>
      {children && <div className="view-head__tools">{children}</div>}
    </header>
  );
}

export function Empty({ k }: { k: MessageKey }) {
  return <p className="empty">{t(k)}</p>;
}

export function useAdd(target: AddTarget, toastKey: MessageKey = 'toast.added') {
  const { run } = useApp();
  return (title: string) => !!run((d, now) => addTask(d, title, target, now)?.tx, { toast: t(toastKey) });
}

export function InboxView({ route, openTask, go, narrow }: ViewProps) {
  const { db } = useApp();
  const tasks = V.inboxTasks(db);
  const add = useAdd({ kind: 'inbox' });
  return (
    <section className="view">
      <Header title={t('nav.inbox')} narrow={narrow} go={go} />
      <AddInput draftKey="inbox" label={t('add.inbox')} buttonLabel={t('add.here')} onSubmit={add} />
      {tasks.length === 0 ? <Empty k="empty.inbox" /> : <TaskList tasks={tasks} selectedId={route.task} onOpen={openTask} />}
    </section>
  );
}

function DayNav({ date, go }: { date: ISODate; go: (r: Route) => void }) {
  const { today } = useApp();
  const to = (d: ISODate) => go(d === today ? { view: 'today' } : { view: 'day', date: d });
  return (
    <span className="day-nav">
      <button type="button" className="icon-btn" aria-label={t('schedule.prevDay')} onClick={() => to(addDays(date, -1))}>
        <IconPrev />
      </button>
      {date !== today && (
        <button type="button" className="btn btn--small" onClick={() => to(today)}>
          {t('schedule.goToday')}
        </button>
      )}
      <button type="button" className="icon-btn" aria-label={t('schedule.nextDay')} onClick={() => to(addDays(date, 1))}>
        <IconNext />
      </button>
    </span>
  );
}

/** 오늘과 날짜 화면 공통: 시간표 + 그날의 시간 미정 */
function DayBody({ date, route, openTask, sched }: { date: ISODate; route: Route; openTask: (id: string) => void; sched: ScheduleActions }) {
  const { db, today } = useApp();
  const entries = V.untimedEntries(db, date, today);
  return (
    <>
      <DaySchedule date={date} selectedTask={route.task} onOpenTask={openTask} onOpenEvent={sched.openEvent} onAddEvent={sched.addEvent} onReschedule={sched.reschedule} />
      {entries.length > 0 && (
        <>
          <h2 className="group-title">{date === today ? t('task.timeUndecided') : t('schedule.untimedFor', { date: relDate(date, today) })}</h2>
          <ul className="tasks">
            {entries.map((e) => (
              <TaskRow key={e.task.id} task={e.task} selected={e.task.id === route.task} onOpen={openTask} carriedDays={e.carriedDays} />
            ))}
          </ul>
        </>
      )}
    </>
  );
}

export function TodayView({ route, openTask, go, narrow, sched }: ViewProps) {
  const { db, today } = useApp();
  const empty = V.todayEntries(db, today).length === 0;
  const add = useAdd({ kind: 'today', today });
  return (
    <section className="view view--today">
      <Header title={fullDate(today)} narrow={narrow} go={go} big>
        <DayNav date={today} go={go} />
      </Header>
      <AddInput draftKey="today" label={t('add.today')} buttonLabel={t('add.today')} onSubmit={add} autoFocus={!narrow && empty} />
      <DayBody date={today} route={route} openTask={openTask} sched={sched} />
    </section>
  );
}

export function DayView({ route, openTask, go, narrow, sched }: ViewProps & { route: Route & { view: 'day' } }) {
  const { today } = useApp();
  const date = route.date;
  const add = useAdd({ kind: 'today', today: date });
  return (
    <section className="view view--day">
      <Header title={fullDate(date)} sub={date === addDays(today, 1) || date === addDays(today, -1) ? relDate(date, today) : undefined} narrow={narrow} go={go}>
        <DayNav date={date} go={go} />
      </Header>
      <AddInput draftKey={`day:${date}`} label={t('add.here')} buttonLabel={t('add.here')} onSubmit={add} />
      <DayBody date={date} route={route} openTask={openTask} sched={sched} />
    </section>
  );
}

export function UpcomingView({ route, openTask, go, narrow, sched }: ViewProps) {
  const { db, today } = useApp();
  const days = V.upcomingDays(db, today);
  const tz = db.settings.timeZone;
  return (
    <section className="view">
      <Header title={t('nav.upcoming')} narrow={narrow} go={go} />
      {days.length === 0 && <Empty k="empty.upcoming" />}
      {days.map((day) => (
        <div key={day.date} className="day">
          <h2 className="day__head">
            <button type="button" className="day__link" onClick={() => go({ view: 'day', date: day.date })} aria-label={t('schedule.openDay', { date: fullDate(day.date) })}>
              <span className="day__date">{fullDate(day.date)}</span>
              {day.date === addDays(today, 1) && <span className="day__rel">{t('date.tomorrow')}</span>}
            </button>
          </h2>
          {day.events.length > 0 && (
            <ul className="day-events">
              {day.events.map((o) => (
                <li key={`${o.eventId}-${o.date}`}>
                  <button type="button" className="day-event" onClick={() => sched.openEvent({ eventId: o.eventId, date: o.date })}>
                    <span className="day-event__time">
                      {clock(o.start, tz)}–{clock(o.end, tz)}
                    </span>
                    <span className="day-event__title">{o.title}</span>
                    <span className="tag tag--event">{t('upcoming.event')}</span>
                    {o.recurring && <IconRepeat width={14} height={14} aria-label={t('schedule.repeat')} />}
                  </button>
                </li>
              ))}
            </ul>
          )}
          <ul className="tasks">
            {day.entries.map((e) => {
              const b = db.timeBlocks[e.task.id];
              const timed = e.isDo && b ? `${clock(b.start, tz)} · ${durationText(Math.round((b.end - b.start) / MINUTE))}` : null;
              const kind = e.isDo && e.isDeadline ? `${t('upcoming.do')}, ${t('upcoming.deadline')}` : e.isDo ? t('upcoming.do') : t('upcoming.deadline');
              return (
                <TaskRow
                  key={`${e.task.id}-${e.isDo}-${e.isDeadline}`}
                  task={e.task}
                  selected={e.task.id === route.task}
                  onOpen={openTask}
                  extra={timed ? `${kind} ${timed}` : kind}
                />
              );
            })}
          </ul>
        </div>
      ))}
    </section>
  );
}

export function AnytimeView({ route, openTask, go, narrow }: ViewProps) {
  const { db, today } = useApp();
  const tasks = V.anytimeTasks(db, today);
  const add = useAdd({ kind: 'anytime' });
  return (
    <section className="view">
      <Header title={t('nav.anytime')} narrow={narrow} go={go} />
      <AddInput draftKey="anytime" label={t('add.here')} buttonLabel={t('add.here')} onSubmit={add} />
      {tasks.length === 0 ? <Empty k="empty.anytime" /> : <TaskList tasks={tasks} selectedId={route.task} onOpen={openTask} />}
    </section>
  );
}

export function SomedayView({ route, openTask, go, narrow }: ViewProps) {
  const { db } = useApp();
  const tasks = V.somedayTasks(db);
  const add = useAdd({ kind: 'someday' });
  return (
    <section className="view">
      <Header title={t('nav.someday')} narrow={narrow} go={go} />
      <AddInput draftKey="someday" label={t('add.here')} buttonLabel={t('add.here')} onSubmit={add} />
      {tasks.length === 0 ? <Empty k="empty.someday" /> : <TaskList tasks={tasks} selectedId={route.task} onOpen={openTask} />}
    </section>
  );
}

export function LogbookView({ route, openTask, go, narrow }: ViewProps) {
  const { db, run } = useApp();
  const entries = V.logbook(db);
  return (
    <section className="view">
      <Header title={t('nav.logbook')} narrow={narrow} go={go} />
      {entries.length === 0 && <Empty k="empty.logbook" />}
      <ul className="tasks">
        {entries.map((e) =>
          e.kind === 'task' ? (
            <TaskRow key={e.task.id} task={e.task} selected={e.task.id === route.task} onOpen={openTask} extra={shortDateTime(e.at)} />
          ) : (
            <li key={e.project.id} className="task task--done task--project">
              <button type="button" className="task__body" onClick={() => go({ view: 'project', id: e.project.id })}>
                <span className="task__title">
                  <IconProject progress={1} /> {e.project.name}
                </span>
                <span className="task__meta">
                  <span className="tag">{shortDateTime(e.at)}</span>
                </span>
              </button>
              <button type="button" className="btn btn--small" onClick={() => run((d, now) => reopenProject(d, e.project.id, now))}>
                {t('task.reopen')}
              </button>
            </li>
          ),
        )}
      </ul>
    </section>
  );
}

export function TrashView({ go, narrow }: ViewProps) {
  const { db, run } = useApp();
  const entries = V.trashEntries(db);
  return (
    <section className="view">
      <Header title={t('nav.trash')} sub={entries.length > 0 ? t('trash.hint') : undefined} narrow={narrow} go={go} />
      {entries.length === 0 && <Empty k="empty.trash" />}
      <ul className="trash">
        {entries.map((e) => (
          <li key={e.kind === 'task' ? e.task.id : e.project.id} className="trash__item">
            <span className="trash__icon">{e.kind === 'project' ? <IconProject /> : <IconTrash />}</span>
            <span className="trash__text">
              <span className="trash__title">{e.kind === 'task' ? e.task.title : e.project.name}</span>
              <span className="trash__meta">
                {t('trash.deletedAt', { date: shortDateTime(e.at) })}
                {e.kind === 'project' && e.tasks.length > 0 && `, ${t('trash.withTasks', { n: e.tasks.length })}`}
              </span>
            </span>
            <button
              type="button"
              className="btn btn--small"
              onClick={() =>
                run((d, now) => (e.kind === 'task' ? restoreTask(d, e.task.id, now) : restoreProject(d, e.project.id, now)), { toast: t('toast.restored') })
              }
            >
              {t('trash.restore')}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function AreaView({ route, openTask, go, narrow }: ViewProps & { route: Route & { view: 'area' } }) {
  const { db, run } = useApp();
  const area = db.areas[route.id];
  const [deleteAsk, setDeleteAsk] = useState(false);
  const add = useAdd({ kind: 'area', areaId: route.id });
  if (!area) {
    return (
      <section className="view">
        <Header title={t('nav.anytime')} narrow={narrow} go={go} />
      </section>
    );
  }
  const av = V.areaView(db, area.id);
  return (
    <section className="view">
      <header className="view-head">
        {narrow && (
          <button type="button" className="icon-btn view-head__menu" aria-label={t('nav.menu')} onClick={() => go({ view: 'nav' })}>
            <IconMenu />
          </button>
        )}
        <div className="view-head__text">
          <h1 className="view-title">
            <InlineName value={area.name} label={t('area.rename')} onSave={(v) => run((d, now) => renameArea(d, area.id, v, now))} className="view-title__input" />
          </h1>
        </div>
        <div className="view-head__tools">
          <button type="button" className="btn btn--small btn--danger" onClick={() => setDeleteAsk(true)}>
            {t('area.delete')}
          </button>
        </div>
      </header>
      {av.projects.length > 0 && (
        <ul className="project-links" aria-label={t('area.projects')}>
          {av.projects.map((p) => (
            <li key={p.id}>
              <button type="button" className="project-link" onClick={() => go({ view: 'project', id: p.id })}>
                <IconProject /> {p.name}
              </button>
            </li>
          ))}
        </ul>
      )}
      <AddInput draftKey={`area:${area.id}`} label={t('add.here')} buttonLabel={t('add.here')} onSubmit={add} />
      {av.tasks.length === 0 && av.projects.length === 0 ? <Empty k="empty.area" /> : <TaskList tasks={av.tasks} selectedId={route.task} onOpen={openTask} showProject={false} />}
      <ChoiceDialog
        open={deleteAsk}
        title={t('area.delete')}
        message={t('confirm.deleteArea', { name: area.name })}
        onClose={() => setDeleteAsk(false)}
        cancelLabel={t('confirm.cancel')}
        choices={[
          {
            label: t('area.delete'),
            danger: true,
            onSelect: () => {
              run((d, now) => deleteArea(d, area.id, now), { toast: t('toast.areaDeleted') });
              go({ view: 'anytime' });
            },
          },
        ]}
      />
    </section>
  );
}
