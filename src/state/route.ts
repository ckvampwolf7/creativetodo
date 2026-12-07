import { useCallback, useEffect, useState } from 'react';
import { isISODate } from '../domain/dates';
import type { ISODate } from '../domain/types';

export type ListView = 'inbox' | 'today' | 'upcoming' | 'anytime' | 'someday' | 'logbook' | 'trash' | 'settings' | 'search' | 'nav';
export type Route = ({ view: ListView } | { view: 'project'; id: string } | { view: 'area'; id: string } | { view: 'day'; date: ISODate }) & { task?: string };

const LIST_VIEWS: ListView[] = ['inbox', 'today', 'upcoming', 'anytime', 'someday', 'logbook', 'trash', 'settings', 'search', 'nav'];

export function parseHash(hash: string): Route {
  const [path, query = ''] = hash.replace(/^#\/?/, '').split('?');
  const parts = path.split('/').filter(Boolean);
  const task = new URLSearchParams(query).get('task') ?? undefined;
  if ((parts[0] === 'project' || parts[0] === 'area') && parts[1]) return { view: parts[0], id: decodeURIComponent(parts[1]), task };
  if (parts[0] === 'day' && isISODate(parts[1])) return { view: 'day', date: parts[1], task };
  if (LIST_VIEWS.includes(parts[0] as ListView)) return { view: parts[0] as ListView, task };
  // 첫 실행은 ‘오늘’로 연다.
  return { view: 'today', task };
}

export function toHash(r: Route): string {
  const base = r.view === 'project' || r.view === 'area' ? `#/${r.view}/${encodeURIComponent(r.id)}` : r.view === 'day' ? `#/day/${r.date}` : `#/${r.view}`;
  return r.task ? `${base}?task=${encodeURIComponent(r.task)}` : base;
}

export function sameView(a: Route, b: Route): boolean {
  return a.view === b.view && ('id' in a ? a.id : '') === ('id' in b ? b.id : '') && ('date' in a ? a.date : '') === ('date' in b ? b.date : '');
}

export function useRoute(): [Route, (r: Route, opts?: { replace?: boolean }) => void] {
  const [route, setRoute] = useState<Route>(() => parseHash(window.location.hash));
  useEffect(() => {
    const on = () => setRoute(parseHash(window.location.hash));
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  const go = useCallback((r: Route, opts?: { replace?: boolean }) => {
    const h = toHash(r);
    if (h === window.location.hash) return;
    if (opts?.replace) {
      window.history.replaceState(null, '', h);
      setRoute(parseHash(h));
    } else window.location.hash = h;
  }, []);
  return [route, go];
}
