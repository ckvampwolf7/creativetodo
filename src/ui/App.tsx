import { useCallback, useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { addTask, setInProgress } from '../domain/rules';
import type { ISODate } from '../domain/types';
import { t } from '../i18n';
import { useApp } from '../state/AppState';
import { parseHash, useRoute, type Route } from '../state/route';
import { listenQuickAdd, type QuickAddIntent } from '../platform/quickAdd';
import { listenNoticeActions, onPrefsChange, syncNotices, type NoticeAction } from '../platform/notifier';
import { EventDialog, type EventDialogTarget } from './EventDialog';
import { NoticeBar } from './NoticeBar';
import { QuickAddDialog } from './QuickAdd';
import { ReschedulePreview } from './ReschedulePreview';
import { SettingsView } from './Settings';
import { Sidebar } from './Sidebar';
import { TaskDetail } from './TaskDetail';
import { Toasts } from './Toasts';
import { IconPlus } from './icons';
import { useLayoutMode } from './layout';
import { AnytimeView, AreaView, DayView, InboxView, LogbookView, SomedayView, TodayView, TrashView, UpcomingView, type ScheduleActions, type ViewProps } from './Views';
import { ProjectView } from './ProjectView';
import { SearchView } from './SearchView';

function isTyping(el: Element | null): boolean {
  if (!el) return false;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (el as HTMLElement).isContentEditable;
}

export function App() {
  const { db, run, today, toast, toasts, undo } = useApp();
  const [route, go] = useRoute();
  const layout = useLayoutMode();
  const narrow = layout === 'narrow';
  const [quickAdd, setQuickAdd] = useState(false);
  const [eventTarget, setEventTarget] = useState<EventDialogTarget | null>(null);
  const [rescheduleDate, setRescheduleDate] = useState<ISODate | null>(null);
  const latest = useRef({ db, today });
  latest.current = { db, today };
  const pushedTask = useRef(false);
  const quickAddRef = useRef(quickAdd);
  quickAddRef.current = quickAdd;

  // 좁은 화면이 아닐 때 메뉴 화면은 오늘로
  useEffect(() => {
    if (!narrow && route.view === 'nav') go({ view: 'today' }, { replace: true });
  }, [narrow, route.view, go]);

  // 상세를 닫으면 열었던 행으로 초점을 돌려준다 (키보드 사용자)
  const returnFocus = useRef<HTMLElement | null>(null);
  const openTask = useCallback(
    (id: string) => {
      const el = document.activeElement as HTMLElement | null;
      if (el && el !== document.body && !el.closest('.detail')) returnFocus.current = el;
      pushedTask.current = !route.task;
      go({ ...route, task: id }, { replace: !!route.task });
    },
    [route, go],
  );

  const closeTask = useCallback(() => {
    const back = returnFocus.current;
    returnFocus.current = null;
    window.setTimeout(() => {
      if (back?.isConnected) back.focus({ preventScroll: false });
      else if (document.activeElement === document.body || !document.activeElement?.isConnected) document.getElementById('main')?.focus();
    }, 0);
    if (pushedTask.current) {
      pushedTask.current = false;
      window.history.back();
    } else {
      const { task: _drop, ...rest } = route;
      void _drop;
      go(rest as Route, { replace: true });
    }
  }, [route, go]);

  const pushedTaskReset = () => {
    pushedTask.current = false;
  };

  const navigate = useCallback(
    (r: Route) => {
      pushedTask.current = false;
      go(r);
    },
    [go],
  );

  // 웹 단축키 N(새 할 일)·/(검색): 글자를 입력하는 중에는 동작하지 않는다.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing || e.repeat) return;
      if (e.code !== 'KeyN' && e.key !== '/') return;
      if (isTyping(document.activeElement) || quickAddRef.current) return;
      if (document.querySelector('dialog[open]')) return;
      e.preventDefault();
      if (e.key === '/') {
        pushedTask.current = false;
        if (window.location.hash.startsWith('#/search')) document.getElementById('search-input')?.focus();
        else window.location.hash = '#/search';
      } else setQuickAdd(true);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Ctrl+Z(⌘Z): 마지막 알림의 ‘실행 취소’. 키보드만 쓰는 사용자가 알림 버튼까지 가지 않아도 된다. 입력 중에는 입력란의 되돌리기를 쓴다.
  const lastUndo = toasts.filter((x) => x.undo).at(-1)?.id;
  useEffect(() => {
    if (!lastUndo) return;
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.code !== 'KeyZ' || e.isComposing) return;
      if (isTyping(document.activeElement) || document.querySelector('dialog[open]')) return;
      e.preventDefault();
      undo(lastUndo);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [lastUndo, undo]);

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
        const openDialog = document.querySelector('dialog[open]');
        if (openDialog) openDialog.dispatchEvent(new Event('cancel', { cancelable: true }));
        else if (quickAddRef.current) setQuickAdd(false);
        else if (canGoBack) window.history.back();
        else void CapApp.exitApp();
      }).then((h) => (remove = () => void h.remove())),
    );
    return () => remove?.();
  }, []);

  const sched: ScheduleActions = {
    openEvent: (e) => setEventTarget({ mode: 'edit', ...e }),
    addEvent: (date) => setEventTarget({ mode: 'new', date }),
    reschedule: (date) => setRescheduleDate(date),
  };

  // 예약된 알림을 일정에 맞춘다: 변경·실행 취소·복원 직후, 날짜가 바뀔 때, 앱으로 돌아올 때, 알림 설정을 바꿀 때
  const [prefsTick, setPrefsTick] = useState(0);
  useEffect(() => onPrefsChange(() => setPrefsTick((x) => x + 1)), []);
  useEffect(() => {
    const id = window.setTimeout(() => void syncNotices(db, today), 300);
    return () => window.clearTimeout(id);
  }, [db, today, prefsTick]);
  useEffect(() => {
    const onVis = () => {
      if (document.visibilityState === 'visible') void syncNotices(latest.current.db, latest.current.today);
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);

  // 알림의 ‘시작’·‘재배치’·누르기 (A2)
  useEffect(
    () =>
      listenNoticeActions((a: NoticeAction) => {
        const { db: cur, today: tdy } = latest.current;
        const dayRoute = (date: ISODate, task?: string): Route => (date === tdy ? { view: 'today', task } : { view: 'day', date, task });
        const block = a.taskId ? cur.timeBlocks[a.taskId] : undefined;
        const changed = a.kind === 'block' && (!block || block.start !== a.start || !!cur.tasks[a.taskId!]?.completedAt);
        if (a.action === 'reschedule') {
          pushedTaskReset();
          go(dayRoute(a.date >= tdy ? a.date : tdy));
          setRescheduleDate(a.date >= tdy ? a.date : tdy);
          return;
        }
        if (changed) {
          // 그사이 일정이 바뀌었으면 최신 시간표를 보여 준다
          go(dayRoute(a.date));
          toast(t('notify.changed'));
          return;
        }
        if (a.action === 'start' && a.taskId) {
          const id = a.taskId;
          run((d, now) => setInProgress(d, id, true, now, tdy), { toast: t('toast.started') });
        }
        go(dayRoute(a.date, a.taskId));
      }),
    [go, run, toast], // eslint-disable-line react-hooks/exhaustive-deps
  );

  const selected = route.task ? db.tasks[route.task] : undefined;
  useEffect(() => {
    // 이미 다른 화면으로 이동 중이면(예: 프로젝트로 전환 직후) 그 이동을 덮어쓰지 않는다
    if (parseHash(window.location.hash).task !== route.task) return;
    if (route.task && (!selected || selected.deletedAt)) closeTask();
  }, [route.task, selected, closeTask]);

  const props: ViewProps = { route, openTask, go: navigate, narrow, sched };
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
    case 'search':
      view = <SearchView {...props} />;
      break;
    case 'project':
      view = <ProjectView {...props} route={route} />;
      break;
    case 'area':
      view = <AreaView {...props} route={route} />;
      break;
    case 'day':
      view = <DayView {...props} route={route} />;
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
    <div className={`app ${selected && !selected.deletedAt ? 'app--detail' : ''} app--${layout}`}>
      {showNav && showMain && (
        <button type="button" className="skip-link" onClick={() => document.getElementById('main')?.focus()}>
          {t('a11y.skipToMain')}
        </button>
      )}
      {showNav && <Sidebar route={route} go={navigate} />}
      {showMain && (
        <main className="main" id="main" tabIndex={-1}>
          {view}
        </main>
      )}
      {selected && !selected.deletedAt && (
        <div className="detail-wrap">
          <TaskDetail key={selected.id} task={selected} route={route} onClose={closeTask} go={navigate} />
        </div>
      )}
      {!(narrow && selected) && (
        <button type="button" className="fab" aria-label={t('add.fab')} title={`${t('add.fab')} (N)`} onClick={() => setQuickAdd(true)}>
          <IconPlus width={26} height={26} />
        </button>
      )}
      <QuickAddDialog open={quickAdd} onClose={() => setQuickAdd(false)} />
      <EventDialog target={eventTarget} onClose={() => setEventTarget(null)} />
      <ReschedulePreview date={rescheduleDate} onClose={() => setRescheduleDate(null)} />
      <NoticeBar />
      <Toasts />
    </div>
  );
}
