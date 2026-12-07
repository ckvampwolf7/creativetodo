import { useCallback, useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { addTask } from '../domain/rules';
import { t } from '../i18n';
import { useApp } from '../state/AppState';
import { useRoute, type Route } from '../state/route';
import { listenQuickAdd, type QuickAddIntent } from '../platform/quickAdd';
import { QuickAddDialog } from './QuickAdd';
import { SettingsView } from './Settings';
import { Sidebar } from './Sidebar';
import { TaskDetail } from './TaskDetail';
import { Toasts } from './Toasts';
import { IconPlus } from './icons';
import { AnytimeView, AreaView, InboxView, LogbookView, ProjectView, SomedayView, TodayView, TrashView, UpcomingView, type ViewProps } from './Views';

function useMedia(q: string): boolean {
  const [m, setM] = useState(() => window.matchMedia(q).matches);
  useEffect(() => {
    const mq = window.matchMedia(q);
    const on = () => setM(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, [q]);
  return m;
}

function isTyping(el: Element | null): boolean {
  if (!el) return false;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (el as HTMLElement).isContentEditable;
}

export function App() {
  const { db, run } = useApp();
  const [route, go] = useRoute();
  const narrow = useMedia('(max-width: 759px)');
  const [quickAdd, setQuickAdd] = useState(false);
  const pushedTask = useRef(false);
  const quickAddRef = useRef(quickAdd);
  quickAddRef.current = quickAdd;

  // 좁은 화면이 아닐 때 메뉴 화면은 오늘로
  useEffect(() => {
    if (!narrow && route.view === 'nav') go({ view: 'today' }, { replace: true });
  }, [narrow, route.view, go]);

  const openTask = useCallback(
    (id: string) => {
      pushedTask.current = !route.task;
      go({ ...route, task: id }, { replace: !!route.task });
    },
    [route, go],
  );

  const closeTask = useCallback(() => {
    if (pushedTask.current) {
      pushedTask.current = false;
      window.history.back();
    } else {
      const { task: _drop, ...rest } = route;
      void _drop;
      go(rest as Route, { replace: true });
    }
  }, [route, go]);

  const navigate = useCallback(
    (r: Route) => {
      pushedTask.current = false;
      go(r);
    },
    [go],
  );

  // 웹 단축키 N: 글자를 입력하는 중에는 동작하지 않는다.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== 'KeyN' || e.ctrlKey || e.metaKey || e.altKey || e.isComposing || e.repeat) return;
      if (isTyping(document.activeElement) || quickAddRef.current) return;
      if (document.querySelector('dialog[open]')) return;
      e.preventDefault();
      setQuickAdd(true);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Android 앱 아이콘 바로가기·공유 메뉴, 웹 PWA 바로가기
  useEffect(() => {
    let stop: (() => void) | undefined;
    const handle = (i: QuickAddIntent) => {
      if (i.action === 'quickAdd') {
        setQuickAdd(true);
        return;
      }
      const text = (i.text ?? '').trim();
      const subject = (i.subject ?? '').trim();
      const lines = text.split('\n');
      const title = (subject || lines[0] || '').slice(0, 200);
      const notes = subject ? text : lines.slice(1).join('\n').trim();
      if (!title) return;
      run((d, now) => addTask(d, title, { kind: 'inbox' }, now, notes)?.tx, { toast: t('toast.addedInbox') });
    };
    void listenQuickAdd(handle).then((s) => (stop = s));
    return () => stop?.();
  }, [run]);

  // Android 뒤로 버튼
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    let remove: (() => void) | undefined;
    void import('@capacitor/app').then(({ App: CapApp }) =>
      CapApp.addListener('backButton', ({ canGoBack }) => {
        if (quickAddRef.current) setQuickAdd(false);
        else if (canGoBack) window.history.back();
        else void CapApp.exitApp();
      }).then((h) => (remove = () => void h.remove())),
    );
    return () => remove?.();
  }, []);

  const selected = route.task ? db.tasks[route.task] : undefined;
  useEffect(() => {
    if (route.task && (!selected || selected.deletedAt)) closeTask();
  }, [route.task, selected, closeTask]);

  const props: ViewProps = { route, openTask, go: navigate, narrow };
  let view;
  switch (route.view) {
    case 'inbox':
      view = <InboxView {...props} />;
      break;
    case 'upcoming':
      view = <UpcomingView {...props} />;
      break;
    case 'anytime':
      view = <AnytimeView {...props} />;
      break;
    case 'someday':
      view = <SomedayView {...props} />;
      break;
    case 'logbook':
      view = <LogbookView {...props} />;
      break;
    case 'trash':
      view = <TrashView {...props} />;
      break;
    case 'settings':
      view = <SettingsView {...props} />;
      break;
    case 'project':
      view = <ProjectView {...props} route={route} />;
      break;
    case 'area':
      view = <AreaView {...props} route={route} />;
      break;
    case 'nav':
      view = null;
      break;
    default:
      view = <TodayView {...props} />;
  }

  const showNav = !narrow || route.view === 'nav';
  const showMain = !narrow || route.view !== 'nav';

  return (
    <div className={`app ${selected && !selected.deletedAt ? 'app--detail' : ''} ${narrow ? 'app--narrow' : ''}`}>
      {showNav && <Sidebar route={route} go={navigate} />}
      {showMain && (
        <main className="main" id="main">
          {view}
        </main>
      )}
      {selected && !selected.deletedAt && (
        <div className="detail-wrap">
          <TaskDetail key={selected.id} task={selected} route={route} onClose={closeTask} />
        </div>
      )}
      {!(narrow && selected) && (
        <button type="button" className="fab" aria-label={t('add.fab')} title={`${t('add.fab')} (N)`} onClick={() => setQuickAdd(true)}>
          <IconPlus width={26} height={26} />
        </button>
      )}
      <QuickAddDialog open={quickAdd} onClose={() => setQuickAdd(false)} />
      <Toasts />
    </div>
  );
}
