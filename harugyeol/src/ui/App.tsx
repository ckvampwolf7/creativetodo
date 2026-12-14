import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { fmtDate, todayYMD } from '../dates';
import { dayProgress } from '../stats';
import { focusRemaining, newTask, saveCategory, uid, undo, useData } from '../store';
import { unlockAudio } from '../sound';
import { useSync } from '../sync/client';
import { tr } from '../i18n';
import type { Task } from '../types';
import { AlertLayer, useReminderEngine } from './Alerts';
import { CalendarView } from './CalendarView';
import { Icon, isTyping, Modal, toast, Toasts } from './common';
import { FocusView } from './FocusView';
import { useNow } from './hooks';
import { InsightsView } from './InsightsView';
import { ListView } from './ListView';
import { SettingsView, Shortcuts } from './SettingsView';
import { AccountModal, LoginGate, SyncChoice, SyncPill } from './SyncPanel';
import { TaskEditor } from './TaskEditor';
import { TodayView } from './TodayView';
import { PipHost, WidgetsView } from './Widgets';

const VIEWS = [
  { id: 'today', ko: '오늘', en: 'Today', icon: 'sun' },
  { id: 'list', ko: '전체 할 일', en: 'All tasks', icon: 'list' },
  { id: 'calendar', ko: '캘린더', en: 'Calendar', icon: 'cal' },
  { id: 'focus', ko: '집중 타이머', en: 'Focus timer', icon: 'timer' },
  { id: 'insights', ko: '진행 상황', en: 'Progress', icon: 'chart' },
  { id: 'widgets', ko: '위젯', en: 'Widgets', icon: 'widget' },
  { id: 'settings', ko: '설정', en: 'Settings', icon: 'gear' },
] as const;
const viewName = (v: (typeof VIEWS)[number]) => tr(v.ko, v.en);
type ViewId = (typeof VIEWS)[number]['id'];
const MAIN_VIEWS = VIEWS.filter((v) => v.id !== 'settings');

/** 주소 뒤 #list/카테고리id 처럼 화면과 그 화면의 인자를 둔다 */
const readHash = (): { view: ViewId; arg: string | null } => {
  const [h, arg] = location.hash.replace('#', '').split('/');
  const view = VIEWS.some((v) => v.id === h) ? (h as ViewId) : 'today';
  return { view, arg: arg ? decodeURIComponent(arg) : null };
};

export function useThemeAttrs() {
  const { theme, dark } = useData().settings;
  useEffect(() => {
    const mq = matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const isDark = dark === 'dark' || (dark === 'system' && mq.matches);
      document.documentElement.dataset.theme = theme;
      document.documentElement.dataset.dark = String(isDark);
      document.querySelector('meta[name=theme-color]')?.setAttribute('content', getComputedStyle(document.documentElement).getPropertyValue('--side').trim() || '#ffffff');
    };
    apply();
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [theme, dark]);
}

export function App() {
  const data = useData();
  const sync = useSync();
  const [{ view, arg }, setRoute] = useState(readHash);
  const [openId, setOpenId] = useState<string | null>(null);
  const [help, setHelp] = useState(false);
  const [search, setSearch] = useState(false);
  const [account, setAccount] = useState(false);
  const [addingCat, setAddingCat] = useState(false);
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
    const f = () => setRoute(readHash());
    window.addEventListener('hashchange', f);
    return () => window.removeEventListener('hashchange', f);
  }, []);

  // 탭이 여러 개면 한 탭만 알림을 울린다
  useEffect(() => {
    if (!('locks' in navigator)) return;
    navigator.locks.request('harugyeol-reminder-leader', () => {
      setLeader(true);
      return new Promise(() => {});
    });
  }, []);
  const open = useCallback((id: string) => setOpenId(id), []);
  useReminderEngine(leader, open);

  /** 할 일 추가: 오늘·전체 할 일 화면의 입력창으로 */
  const focusAdd = useCallback(() => {
    if (view !== 'today' && view !== 'list') nav('today');
    setTimeout(() => (document.querySelector('.view .quickadd input') as HTMLInputElement | null)?.focus(), 40);
  }, [view, nav]);

  useEffect(() => {
    const unlock = () => unlockAudio();
    window.addEventListener('pointerdown', unlock, { once: true });
    const k = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !isTyping(e)) {
        e.preventDefault();
        toast(undo() ? tr('되돌렸어요', 'Undone') : tr('되돌릴 것이 없어요', 'Nothing to undo'));
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearch(true);
        return;
      }
      if (e.altKey && /^[1-7]$/.test(e.key)) {
        e.preventDefault();
        nav(VIEWS[Number(e.key) - 1].id);
        return;
      }
      if (isTyping(e) || e.ctrlKey || e.metaKey || e.altKey || document.querySelector('.modal, .gate')) return;
      if (e.key === 'n' || e.key === '/') {
        e.preventDefault();
        focusAdd();
      }
      if (e.key === '?') setHelp(true);
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [nav, focusAdd]);

  const today = todayYMD();
  const prog = dayProgress(data.tasks, today);
  const cur = VIEWS.find((v) => v.id === view)!;
  const catName = view === 'list' && arg ? data.categories.find((c) => c.id === arg)?.name : null;
  const who = sync.email ?? null;

  return (
    <div className="app">
      <aside className="sidebar">
        <a className="brand" href="#today">
          <span className="logo">
            <Icon name="check" size={16} />
          </span>
          <b>{tr('하루결', 'Harugyeol')}</b>
        </a>
        <div className="side-label">{tr('워크스페이스', 'Workspace')}</div>
        <nav>
          {MAIN_VIEWS.map((v, i) => (
            <a key={v.id} href={'#' + v.id} className={view === v.id && !(v.id === 'list' && arg) ? 'on' : ''} title={`${viewName(v)} (Alt+${i + 1})`} aria-current={view === v.id ? 'page' : undefined}>
              <Icon name={v.icon} size={17} />
              <span>{viewName(v)}</span>
              {v.id === 'today' && <small className="badge-n">{prog.total - prog.done}</small>}
            </a>
          ))}
        </nav>
        <FocusMini onClick={() => nav('focus')} />

        <div className="side-label row between">
          <span>{tr('카테고리', 'Categories')}</span>
          <button className="icon-btn ghost xs" onClick={() => setAddingCat(true)} aria-label={tr('카테고리 추가', 'Add category')} title={tr('카테고리 추가', 'Add category')}>
            <Icon name="plus" size={14} />
          </button>
        </div>
        <div className="cat-nav">
          {data.categories.map((c) => {
            const n = data.tasks.filter((t) => !t.done && t.categoryId === c.id).length;
            return (
              <a key={c.id} href={'#list/' + encodeURIComponent(c.id)} className={view === 'list' && arg === c.id ? 'on' : ''}>
                <i style={{ background: c.color }} />
                <span className="grow">{c.name}</span>
                {n > 0 && <small>{n}</small>}
              </a>
            );
          })}
          {addingCat && (
            <form
              className="cat-add"
              onSubmit={(e) => {
                e.preventDefault();
                const name = String(new FormData(e.currentTarget).get('name') ?? '').trim();
                if (name) {
                  const palette = ['#d9667a', '#6b6fbf', '#2a9d8f', '#e0a040', '#5b8def', '#a46ee8', '#4cb8c4'];
                  saveCategory({ id: uid(), name, color: palette[data.categories.length % palette.length], emoji: '🏷️' });
                }
                setAddingCat(false);
              }}
            >
              <input name="name" autoFocus placeholder={tr('새 카테고리 이름', 'New category name')} onBlur={(e) => !e.currentTarget.value && setAddingCat(false)} onKeyDown={(e) => e.key === 'Escape' && setAddingCat(false)} />
            </form>
          )}
        </div>

        <div className="side-foot">
          <nav>
            <a href="#settings" className={view === 'settings' ? 'on' : ''} title={tr('설정 (Alt+7)', 'Settings (Alt+7)')}>
              <Icon name="gear" size={17} />
              <span>{tr('설정', 'Settings')}</span>
            </a>
          </nav>
          <button className="who" onClick={() => setAccount(true)}>
            <span className="avatar">{who ? who[0].toUpperCase() : '?'}</span>
            <span className="grow">
              <b>{who ? who.split('@')[0] : tr('로그인하지 않음', 'Not signed in')}</b>
              <small>{who ? tr('개인 워크스페이스 · 동기화', 'Personal workspace · synced') : tr('눌러서 로그인 · 동기화', 'Click to sign in and sync')}</small>
            </span>
          </button>
        </div>
      </aside>

      <div className="main-col">
        <header className="topbar">
          <div className="crumbs">
            <Icon name="widget" size={15} />
            <span>{tr('워크스페이스', 'Workspace')}</span>
            <span className="sep">/</span>
            <b>{catName ?? viewName(cur)}</b>
          </div>
          <div className="row">
            <SyncPill onClick={() => setAccount(true)} />
            <button className="icon-btn" onClick={() => setSearch(true)} aria-label={tr('검색 (Ctrl+K)', 'Search (Ctrl+K)')} title={tr('검색 (Ctrl+K)', 'Search (Ctrl+K)')}>
              <Icon name="search" size={17} />
            </button>
            <button className="btn add-btn" onClick={focusAdd}>
              <Icon name="plus" size={15} /> {tr('할 일 추가', 'Add task')}
            </button>
          </div>
        </header>
        <main className="main" ref={mainRef}>
          {view === 'today' && <TodayView onOpen={open} onNav={nav} inputRef={inputRef} />}
          {view === 'list' && <ListView onOpen={open} onNav={nav} inputRef={inputRef} category={arg} />}
          {view === 'calendar' && <CalendarView onOpen={open} onNav={nav} />}
          {view === 'focus' && <FocusView />}
          {view === 'insights' && <InsightsView onOpen={open} />}
          {view === 'widgets' && <WidgetsView />}
          {view === 'settings' && <SettingsView onTestAlarm={() => setDemo(newTask({ title: tr('알람 미리 보기', 'Alarm preview'), symbol: '🔔', notes: tr('알람은 이렇게 울려요. 완료·미루기·끄기를 눌러 보세요.', 'This is how alarms ring. Try Done, Snooze or Dismiss.') }))} />}
        </main>
      </div>

      {openId && <TaskEditor id={openId} onClose={() => setOpenId(null)} onNav={nav} />}
      {search && (
        <SearchModal
          onClose={() => setSearch(false)}
          onPick={(id) => {
            setSearch(false);
            setOpenId(id);
          }}
        />
      )}
      {account && <AccountModal onClose={() => setAccount(false)} />}
      {help && (
        <Modal onClose={() => setHelp(false)} label={tr('단축키', 'Keyboard shortcuts')}>
          <div className="pad">
            <div className="row between">
              <h2>{tr('단축키', 'Keyboard shortcuts')}</h2>
              <button className="icon-btn" onClick={() => setHelp(false)} aria-label={tr('닫기', 'Close')}><Icon name="x" /></button>
            </div>
            <Shortcuts />
          </div>
        </Modal>
      )}
      <AlertLayer onOpen={open} demo={demo} onDemoClose={() => setDemo(null)} />
      <SyncChoice />
      <LoginGate />
      <PipHost />
      <Toasts />
    </div>
  );
}

function SearchModal({ onClose, onPick }: { onClose: () => void; onPick: (id: string) => void }) {
  const data = useData();
  const [q, setQ] = useState('');
  const hits = useMemo(() => {
    const ql = q.trim().toLowerCase();
    if (!ql) return [];
    const tag = (t: Task) => `${t.title} ${t.notes} ${t.subtasks.map((s) => s.title).join(' ')} ${data.categories.find((c) => c.id === t.categoryId)?.name ?? ''}`.toLowerCase();
    return data.tasks
      .filter((t) => tag(t).includes(ql))
      .sort((a, b) => Number(a.done) - Number(b.done) || (a.date ?? '9').localeCompare(b.date ?? '9'))
      .slice(0, 30);
  }, [q, data.tasks, data.categories]);
  return (
    <Modal onClose={onClose} label={tr('검색', 'Search')}>
      <div className="search-modal">
        <label className="search-box">
          <Icon name="search" size={18} />
          <input
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={tr('할 일, 메모, 카테고리 검색', 'Search tasks, notes, categories')}
            onKeyDown={(e) => e.key === 'Enter' && hits[0] && onPick(hits[0].id)}
          />
        </label>
        <ul className="search-hits">
          {q.trim() && hits.length === 0 && <li className="muted small pad">{tr('찾는 할 일이 없어요.', 'No matching tasks.')}</li>}
          {hits.map((t) => (
            <li key={t.id}>
              <button onClick={() => onPick(t.id)} className={t.done ? 'is-done' : ''}>
                <span className="grow">
                  {t.symbol ? t.symbol + ' ' : ''}
                  {t.title}
                </span>
                <small className="muted">{t.done ? tr('완료', 'Done') : t.date ? fmtDate(t.date) : tr('날짜 없음', 'No date')}</small>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </Modal>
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
