import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { fmtDate, todayYMD } from '../dates';
import { dayProgress } from '../stats';
import { focusRemaining, newTask, saveCategory, uid, undo, useData } from '../store';
import { unlockAudio } from '../sound';
import { useSync } from '../sync/client';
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
  { id: 'today', name: '오늘', icon: 'sun' },
  { id: 'list', name: '전체 할 일', icon: 'list' },
  { id: 'calendar', name: '캘린더', icon: 'cal' },
  { id: 'focus', name: '집중 타이머', icon: 'timer' },
  { id: 'insights', name: '진행 상황', icon: 'chart' },
  { id: 'widgets', name: '위젯', icon: 'widget' },
  { id: 'settings', name: '설정', icon: 'gear' },
] as const;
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
        toast(undo() ? '되돌렸어요' : '되돌릴 것이 없어요');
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
          <b>하루결</b>
        </a>
        <div className="side-label">워크스페이스</div>
        <nav>
          {MAIN_VIEWS.map((v, i) => (
            <a key={v.id} href={'#' + v.id} className={view === v.id && !(v.id === 'list' && arg) ? 'on' : ''} title={`${v.name} (Alt+${i + 1})`} aria-current={view === v.id ? 'page' : undefined}>
              <Icon name={v.icon} size={17} />
              <span>{v.name}</span>
              {v.id === 'today' && <small className="badge-n">{prog.total - prog.done}</small>}
            </a>
          ))}
        </nav>
        <FocusMini onClick={() => nav('focus')} />

        <div className="side-label row between">
          <span>카테고리</span>
          <button className="icon-btn ghost xs" onClick={() => setAddingCat(true)} aria-label="카테고리 추가" title="카테고리 추가">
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
              <input name="name" autoFocus placeholder="새 카테고리 이름" onBlur={(e) => !e.currentTarget.value && setAddingCat(false)} onKeyDown={(e) => e.key === 'Escape' && setAddingCat(false)} />
            </form>
          )}
        </div>

        <div className="side-foot">
          <nav>
            <a href="#settings" className={view === 'settings' ? 'on' : ''} title="설정 (Alt+7)">
              <Icon name="gear" size={17} />
              <span>설정</span>
            </a>
          </nav>
          <button className="who" onClick={() => setAccount(true)}>
            <span className="avatar">{who ? who[0].toUpperCase() : '?'}</span>
            <span className="grow">
              <b>{who ? who.split('@')[0] : '로그인하지 않음'}</b>
              <small>{who ? '개인 워크스페이스 · 동기화' : '눌러서 로그인 · 동기화'}</small>
            </span>
          </button>
        </div>
      </aside>

      <div className="main-col">
        <header className="topbar">
          <div className="crumbs">
            <Icon name="widget" size={15} />
            <span>워크스페이스</span>
            <span className="sep">/</span>
            <b>{catName ?? cur.name}</b>
          </div>
          <div className="row">
            <SyncPill onClick={() => setAccount(true)} />
            <button className="icon-btn" onClick={() => setSearch(true)} aria-label="검색 (Ctrl+K)" title="검색 (Ctrl+K)">
              <Icon name="search" size={17} />
            </button>
            <button className="btn add-btn" onClick={focusAdd}>
              <Icon name="plus" size={15} /> 할 일 추가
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
          {view === 'settings' && <SettingsView onTestAlarm={() => setDemo(newTask({ title: '알람 미리 보기', symbol: '🔔', notes: '알람은 이렇게 울려요. 완료·미루기·끄기를 눌러 보세요.' }))} />}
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
    <Modal onClose={onClose} label="검색">
      <div className="search-modal">
        <label className="search-box">
          <Icon name="search" size={18} />
          <input
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="할 일, 메모, 카테고리 검색"
            onKeyDown={(e) => e.key === 'Enter' && hits[0] && onPick(hits[0].id)}
          />
        </label>
        <ul className="search-hits">
          {q.trim() && hits.length === 0 && <li className="muted small pad">찾는 할 일이 없어요.</li>}
          {hits.map((t) => (
            <li key={t.id}>
              <button onClick={() => onPick(t.id)} className={t.done ? 'is-done' : ''}>
                <span className="grow">
                  {t.symbol ? t.symbol + ' ' : ''}
                  {t.title}
                </span>
                <small className="muted">{t.done ? '완료' : t.date ? fmtDate(t.date) : '날짜 없음'}</small>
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
