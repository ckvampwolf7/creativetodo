import { useState, type ReactNode } from 'react';
import { addArea, addProject } from '../domain/rules';
import * as V from '../domain/views';
import { t } from '../i18n';
import { useApp } from '../state/AppState';
import { sameView, type ListView, type Route } from '../state/route';
import { AddInput } from './AddInput';
import { IconAnytime, IconArea, IconInbox, IconLogbook, IconProject, IconSearch, IconSettings, IconSomeday, IconToday, IconTrash, IconUpcoming } from './icons';

const MAIN: { view: Exclude<ListView, 'nav'>; icon: ReactNode }[] = [
  { view: 'search', icon: <IconSearch /> },
  { view: 'inbox', icon: <IconInbox /> },
  { view: 'today', icon: <IconToday /> },
  { view: 'upcoming', icon: <IconUpcoming /> },
  { view: 'anytime', icon: <IconAnytime /> },
  { view: 'someday', icon: <IconSomeday /> },
];

export function Sidebar({ route, go }: { route: Route; go: (r: Route) => void }) {
  const { db, today, run } = useApp();
  const counts = V.sidebarCounts(db, today);
  const [adding, setAdding] = useState<'project' | 'area' | null>(null);
  const areas = Object.values(db.areas).sort((a, b) => a.order - b.order || a.createdAt - b.createdAt);
  const projects = V.activeProjects(db);
  const loose = projects.filter((p) => !p.areaId || !db.areas[p.areaId]);

  const progressOf = (id: string) => {
    const ts = Object.values(db.tasks).filter((x) => x.projectId === id && !x.deletedAt);
    return ts.length ? ts.filter((x) => x.completedAt).length / ts.length : 0;
  };

  const item = (r: Route, icon: ReactNode, label: string, count?: number, depth = 0) => {
    const active = sameView(r, route);
    return (
      <li key={'id' in r ? r.id : r.view}>
        <button type="button" className={`nav-item ${active ? 'nav-item--active' : ''} ${depth ? 'nav-item--child' : ''}`} aria-current={active ? 'page' : undefined} onClick={() => go(r)}>
          <span className="nav-item__icon">{icon}</span>
          <span className="nav-item__label">{label}</span>
          {count ? <span className="nav-item__count">{count}</span> : null}
        </button>
      </li>
    );
  };

  return (
    <nav className="sidebar" aria-label={t('nav.menu')}>
      <ul className="nav-group">
        {MAIN.map((m) => item({ view: m.view }, m.icon, t(`nav.${m.view}` as const), m.view === 'inbox' ? counts.inbox : m.view === 'today' ? counts.today : undefined))}
        {item({ view: 'logbook' }, <IconLogbook />, t('nav.logbook'))}
      </ul>

      <h2 className="nav-heading">{t('nav.areasProjects')}</h2>
      <ul className="nav-group">
        {loose.map((p) => item({ view: 'project', id: p.id }, <IconProject progress={progressOf(p.id)} />, p.name))}
        {areas.map((a) => (
          <li key={a.id}>
            <ul className="nav-group">
              {item({ view: 'area', id: a.id }, <IconArea />, a.name)}
              {projects.filter((p) => p.areaId === a.id).map((p) => item({ view: 'project', id: p.id }, <IconProject progress={progressOf(p.id)} />, p.name, undefined, 1))}
            </ul>
          </li>
        ))}
      </ul>

      {adding ? (
        <div className="nav-add">
          <AddInput
            draftKey={`new-${adding}`}
            autoFocus
            label={adding === 'project' ? t('nav.newProject') : t('nav.newArea')}
            placeholder={adding === 'project' ? t('nav.newProject') : t('nav.newArea')}
            buttonLabel={t('add.here')}
            onCancel={() => setAdding(null)}
            onSubmit={(name) => {
              let target: Route | null = null;
              const ok = !!run((d, now) => {
                if (adding === 'project') {
                  const areaId = route.view === 'area' ? route.id : null;
                  const r = addProject(d, name, areaId, now);
                  if (r) target = { view: 'project', id: r.project.id };
                  return r?.tx;
                }
                const r = addArea(d, name, now);
                if (r) target = { view: 'area', id: r.area.id };
                return r?.tx;
              });
              setAdding(null);
              if (target) go(target);
              return ok;
            }}
          />
        </div>
      ) : (
        <div className="nav-new">
          <button type="button" className="btn btn--ghost btn--small" onClick={() => setAdding('project')}>
            + {t('nav.newProject')}
          </button>
          <button type="button" className="btn btn--ghost btn--small" onClick={() => setAdding('area')}>
            + {t('nav.newArea')}
          </button>
        </div>
      )}

      <ul className="nav-group nav-group--bottom">
        {item({ view: 'trash' }, <IconTrash />, t('nav.trash'))}
        {item({ view: 'settings' }, <IconSettings />, t('nav.settings'))}
      </ul>
    </nav>
  );
}
