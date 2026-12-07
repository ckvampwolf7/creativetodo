/** 검색: 작업·프로젝트·약속의 제목과 메모 (명세 2장) */
import { useEffect, useMemo, useRef, useState } from 'react';
import { nextOccurrence } from '../domain/schedule';
import * as V from '../domain/views';
import { clock } from '../domain/zoned';
import { t } from '../i18n';
import { useApp } from '../state/AppState';
import { fullDate } from './format';
import { IconProject, IconRepeat } from './icons';
import { TaskRow } from './TaskRow';
import { Header, type ViewProps } from './Views';

const KEY = 'creativetodo.search';

function loadQuery(): string {
  try {
    return sessionStorage.getItem(KEY) ?? '';
  } catch {
    return '';
  }
}

export function SearchView({ route, openTask, go, narrow, sched }: ViewProps) {
  const { db, today } = useApp();
  const [q, setQ] = useState(loadQuery);
  const [deferred, setDeferred] = useState(q);
  const input = useRef<HTMLInputElement>(null);

  // 작업을 열고 닫아도 검색어와 결과를 유지한다 (이 탭 안에서만)
  useEffect(() => {
    try {
      sessionStorage.setItem(KEY, q);
    } catch {
      /* 무시 */
    }
    const id = window.setTimeout(() => setDeferred(q), 120);
    return () => window.clearTimeout(id);
  }, [q]);

  useEffect(() => {
    if (!route.task) input.current?.focus();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const hits = useMemo(() => V.search(db, deferred), [db, deferred]);
  const tasks = hits.flatMap((h) => (h.kind === 'task' ? [h.task] : []));
  const projects = hits.flatMap((h) => (h.kind === 'project' ? [h.project] : []));
  const events = hits.flatMap((h) => (h.kind === 'event' ? [h.event] : []));
  const tz = db.settings.timeZone;
  const searched = V.normalizeQuery(deferred).length > 0;

  return (
    <section className="view">
      <Header title={t('nav.search')} narrow={narrow} go={go} />
      <form
        role="search"
        className="search-box"
        onSubmit={(e) => {
          e.preventDefault();
          setDeferred(q);
        }}
      >
        <label className="sr-only" htmlFor="search-input">{t('search.label')}</label>
        <input
          ref={input}
          id="search-input"
          type="search"
          value={q}
          placeholder={t('search.placeholder')}
          autoComplete="off"
          enterKeyHint="search"
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape' && q) {
              e.preventDefault();
              setQ('');
            }
          }}
        />
      </form>

      <p className="sr-only" aria-live="polite">
        {searched ? t('search.count', { n: hits.length }) : ''}
      </p>

      {!searched && <p className="empty">{t('search.hint')}</p>}
      {searched && hits.length === 0 && <p className="empty">{t('search.none')}</p>}

      {projects.length > 0 && (
        <>
          <h2 className="group-title">{t('detail.projectGroup')}</h2>
          <ul className="project-links">
            {projects.map((p) => (
              <li key={p.id}>
                <button type="button" className="project-link" onClick={() => go({ view: 'project', id: p.id })}>
                  <IconProject />
                  {p.name}
                  {p.completedAt && <span className="tag">{t('task.complete')}</span>}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}

      {tasks.length > 0 && (
        <>
          <h2 className="group-title">{t('search.tasks')}</h2>
          <ul className="tasks">
            {tasks.map((task) => (
              <TaskRow key={task.id} task={task} selected={task.id === route.task} onOpen={openTask} />
            ))}
          </ul>
        </>
      )}

      {events.length > 0 && (
        <>
          <h2 className="group-title">{t('upcoming.event')}</h2>
          <ul className="tasks">
            {events.map((ev) => {
              const o = nextOccurrence(ev, today, tz);
              return (
                <li key={ev.id} className="task">
                  <span className="check" aria-hidden="true" />
                  <button type="button" className="task__body" onClick={() => sched.openEvent({ eventId: ev.id, date: o.date })}>
                    <span className="task__title">
                      {ev.title}
                      {ev.repeat && <IconRepeat width={16} height={16} aria-label={t('schedule.repeat')} />}
                    </span>
                    <span className="task__meta">
                      <span className="tag tag--event">
                        {fullDate(o.date)} {clock(o.start, tz)}–{clock(o.end, tz)}
                      </span>
                      {ev.notes && <span className="task__note">{ev.notes.split('\n')[0]}</span>}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </section>
  );
}
