import { useCallback, useEffect, useRef, useState } from 'react';
import { todayYMD } from '../dates';
import { dayProgress } from '../stats';
import { focusRemaining, newTask, undo, useData, useSaveStatus } from '../store';
import { unlockAudio } from '../sound';
import type { Task } from '../types';
import { AlertLayer, useReminderEngine } from './Alerts';
import { CalendarView } from './CalendarView';
import { Icon, isTyping, Modal, toast, Toasts } from './common';
import { FocusView } from './FocusView';
import { useNow } from './hooks';
import { InsightsView } from './InsightsView';
import { ListView } from './ListView';
import { SettingsView, Shortcuts } from './SettingsView';
import { TaskEditor } from './TaskEditor';
import { PipHost, WidgetsView } from './Widgets';

const VIEWS = [
  { id: 'list', name: '할 일', icon: 'list' },
  { id: 'calendar', name: '캘린더', icon: 'cal' },
  { id: 'focus', name: '집중', icon: 'timer' },
  { id: 'insights', name: '통계', icon: 'chart' },
  { id: 'widgets', name: '위젯', icon: 'widget' },
  { id: 'settings', name: '설정', icon: 'gear' },
] as const;
type ViewId = (typeof VIEWS)[number]['id'];

const readHash = (): ViewId => {
  const h = location.hash.replace('#', '') as ViewId;
  return VIEWS.some((v) => v.id === h) ? h : 'list';
};

export function useThemeAttrs() {
  const { theme, dark } = useData().settings;
  useEffect(() => {
    const mq = matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const isDark = dark === 'dark' || (dark === 'system' && mq.matches);
      document.documentElement.dataset.theme = theme;
      document.documentElement.dataset.dark = String(isDark);
      document.querySelector('meta[name=theme-color]')?.setAttribute('content', getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#ff7a59');
    };
    apply();
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [theme, dark]);
}

export function App() {
  const data = useData();
  const [view, setView] = useState<ViewId>(readHash);
  const [openId, setOpenId] = useState<string | null>(null);
  const [help, setHelp] = useState(false);
  const [leader, setLeader] = useState(!('locks' in navigator));
  const [demo, setDemo] = useState<Task | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const mainRef = useRef<HTMLElement>(null);
  useEffect(() => {
    // 최신 브라우저에서는 scrollTo 가 Promise 를 돌려주므로 반환하지 않는다
    if (mainRef.current) mainRef.current.scrollTop = 0;
  }, [view]);
  useThemeAttrs();

  const nav = useCallback((v: string) => {
    location.hash = v;
  }, []);
  useEffect(() => {
    const f = () => setView(readHash());
    window.addEventListener('hashchange', f);
    return () => window.removeEventListener('hashchange', f);
  }, []);

  // 탭이 여러 개면 한 탭만 알림을 울린다
  useEffect(() => {
    if (!('locks' in navigator)) return;
    navigator.locks.request('haru-reminder-leader', () => {
      setLeader(true);
      return new Promise(() => {});
    });
  }, []);
  const open = useCallback((id: string) => setOpenId(id), []);
  useReminderEngine(leader, open);

  useEffect(() => {
    const unlock = () => unlockAudio();
    window.addEventListener('pointerdown', unlock, { once: true });
    const k = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !isTyping(e)) {
        e.preventDefault();
        toast(undo() ? '되돌렸어요' : '되돌릴 것이 없어요');
        return;
      }
      if (e.altKey && /^[1-6]$/.test(e.key)) {
        e.preventDefault();
        nav(VIEWS[Number(e.key) - 1].id);
        return;
      }
      if (isTyping(e) || e.ctrlKey || e.metaKey || e.altKey || document.querySelector('.modal')) return;
      if (e.key === 'n' || e.key === '/') {
        e.preventDefault();
        if (view !== 'list' && view !== 'calendar') nav('list');
        setTimeout(() => (document.querySelector('.view .quickadd input') as HTMLInputElement | null)?.focus(), 30);
      }
      if (e.key === '?') setHelp(true);
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [view, nav]);

  const today = todayYMD();
  const prog = dayProgress(data.tasks, today);

  return (
    <div className="app">
      <aside className="sidebar">
        <div className="brand">
          <span className="logo">
            <Icon name="check" size={18} />
          </span>
          <b>하루</b>
        </div>
        <nav>
          {VIEWS.map((v, i) => (
            <a key={v.id} href={'#' + v.id} className={view === v.id ? 'on' : ''} title={`${v.name} (Alt+${i + 1})`} aria-current={view === v.id ? 'page' : undefined}>
              <Icon name={v.icon} />
              <span>{v.name}</span>
              {v.id === 'list' && prog.total - prog.done > 0 && <small className="badge-n">{prog.total - prog.done}</small>}
            </a>
          ))}
        </nav>
        <FocusMini onClick={() => nav('focus')} />
        <div className="side-foot">
          <div className="today-card">
            <small>오늘의 진행</small>
            <div className="w-bar"><i style={{ width: `${prog.total ? (prog.done / prog.total) * 100 : 0}%` }} /></div>
            <span>{prog.done}/{prog.total} 완료</span>
          </div>
          <SaveBadge />
        </div>
      </aside>

      <main className="main" ref={mainRef}>
        {view === 'list' && <ListView onOpen={open} onNav={nav} inputRef={inputRef} />}
        {view === 'calendar' && <CalendarView onOpen={open} onNav={nav} />}
        {view === 'focus' && <FocusView />}
        {view === 'insights' && <InsightsView onOpen={open} />}
        {view === 'widgets' && <WidgetsView />}
        {view === 'settings' && <SettingsView onTestAlarm={() => setDemo(newTask({ title: '알람 미리 보기', symbol: '🔔', notes: '알람은 이렇게 울려요. 완료·미루기·끄기를 눌러 보세요.' }))} />}
      </main>

      {openId && <TaskEditor id={openId} onClose={() => setOpenId(null)} onNav={nav} />}
      {help && (
        <Modal onClose={() => setHelp(false)} label="단축키">
          <div className="pad">
            <div className="row between">
              <h2>단축키</h2>
              <button className="icon-btn" onClick={() => setHelp(false)} aria-label="닫기"><Icon name="x" /></button>
            </div>
            <Shortcuts />
          </div>
        </Modal>
      )}
      <AlertLayer onOpen={open} demo={demo} onDemoClose={() => setDemo(null)} />
      <PipHost />
      <Toasts />
    </div>
  );
}

function FocusMini({ onClick }: { onClick: () => void }) {
  const f = useData().focus;
  useNow(1000);
  if (!f) return null;
  const r = focusRemaining(f);
  return (
    <button className="focus-mini" onClick={onClick}>
      <Icon name="timer" />
      <span className="grow">{f.title}</span>
      <b>{String(Math.floor(r / 60)).padStart(2, '0')}:{String(r % 60).padStart(2, '0')}</b>
    </button>
  );
}

function SaveBadge() {
  const s = useSaveStatus();
  const label = s.state === 'saved' ? '이 기기에 저장됨' : s.state === 'saving' ? '저장 중…' : s.state === 'error' ? '저장 실패' : '불러오는 중';
  return (
    <a href="#settings" className={'save-badge ' + s.state} title={s.at ? `마지막 저장 ${new Date(s.at).toLocaleTimeString('ko-KR')}` : ''}>
      <i /> {label}
    </a>
  );
}
