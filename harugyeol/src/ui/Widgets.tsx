import { useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { addDays, fmtDate, fmtTime, fromYMD, startOfWeek, todayYMD, toYMD, WD_KO } from '../dates';
import { dayProgress } from '../stats';
import { addTasks, useData } from '../store';
import { buildTasks } from './QuickAdd';
import { Icon, toast } from './common';
import { sortTasks } from './sort';
import { Checkbox, dday } from './TaskItem';

export type WKind = 'list' | 'calendar' | 'countdown';
export type WSize = 's' | 'm' | 'l';
export type WStyle = 'paper' | 'theme' | 'dark' | 'glass' | 'pastel';
export const W_SIZES: Record<WSize, { w: number; h: number; name: string }> = { s: { w: 180, h: 180, name: '작게' }, m: { w: 370, h: 180, name: '보통' }, l: { w: 370, h: 390, name: '크게' } };
const KIND_NAME: Record<WKind, string> = { list: '할 일 목록', calendar: '캘린더', countdown: 'D-day 카운트다운' };
const STYLE_NAME: Record<WStyle, string> = { paper: '종이', theme: '테마 색', dark: '어둠', glass: '유리', pastel: '파스텔' };

export function Widget({ kind, size, style, fill }: { kind: WKind; size: WSize; style: WStyle; fill?: boolean }) {
  const dim = W_SIZES[size];
  return (
    <div className={`widget w-${size} ws-${style}` + (fill ? ' fill' : '')} style={fill ? undefined : { width: dim.w, height: dim.h }}>
      {kind === 'list' && <ListWidget size={size} />}
      {kind === 'calendar' && <CalWidget size={size} />}
      {kind === 'countdown' && <CountdownWidget size={size} />}
    </div>
  );
}

function ListWidget({ size }: { size: WSize }) {
  const data = useData();
  const today = todayYMD();
  const [text, setText] = useState('');
  const open = sortTasks(data.tasks.filter((t) => !t.done && t.date && t.date <= today), 'time');
  const p = dayProgress(data.tasks, today);
  const n = size === 's' ? 3 : size === 'm' ? 4 : 9;
  const d = fromYMD(today);
  return (
    <>
      <div className="w-head">
        <b>{size === 's' ? '오늘' : `${d.getMonth() + 1}월 ${d.getDate()}일 ${WD_KO[d.getDay()]}요일`}</b>
        <span className="w-prog">{p.done}/{p.total}</span>
      </div>
      <div className="w-bar"><i style={{ width: `${p.total ? (p.done / p.total) * 100 : 0}%` }} /></div>
      <ul className="w-list">
        {open.slice(0, n).map((t) => (
          <li key={t.id}>
            <Checkbox task={t} size="sm" />
            <span className="w-t">{t.symbol} {t.title}</span>
            {size !== 's' && t.time && <small>{fmtTime(t.time)}</small>}
          </li>
        ))}
        {open.length === 0 && <li className="w-empty">모두 끝냈어요 🎉</li>}
        {open.length > n && <li className="w-more">+{open.length - n}개 더</li>}
      </ul>
      {size === 'l' && (
        <input
          className="w-add"
          value={text}
          placeholder="+ 오늘 할 일"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing && text.trim()) {
              addTasks(buildTasks(text, false, { date: today }));
              setText('');
            }
          }}
        />
      )}
    </>
  );
}

function CalWidget({ size }: { size: WSize }) {
  const data = useData();
  const today = todayYMD();
  const d = fromYMD(today);
  const count = (day: string) => data.tasks.filter((t) => t.date === day && !t.done).length;
  const todays = sortTasks(data.tasks.filter((t) => t.date === today && !t.done), 'time');
  if (size === 's') {
    return (
      <div className="w-cal-s">
        <small>{WD_KO[d.getDay()]}요일</small>
        <b>{d.getDate()}</b>
        <span>{d.getMonth() + 1}월 · 할 일 {todays.length}개</span>
      </div>
    );
  }
  if (size === 'm') {
    const ws = startOfWeek(today, data.settings.weekStart);
    return (
      <>
        <div className="w-head"><b>{d.getMonth() + 1}월</b><span className="w-prog">이번 주</span></div>
        <div className="w-week">
          {Array.from({ length: 7 }, (_, i) => {
            const day = addDays(ws, i);
            const n = count(day);
            return (
              <div key={day} className={day === today ? 'today' : ''}>
                <small>{WD_KO[fromYMD(day).getDay()]}</small>
                <b>{fromYMD(day).getDate()}</b>
                <span className="dots">{'•'.repeat(Math.min(n, 3))}</span>
              </div>
            );
          })}
        </div>
        <ul className="w-list tight">
          {todays.slice(0, 2).map((t) => (
            <li key={t.id}><span className="w-t">{t.time ? fmtTime(t.time) + ' · ' : ''}{t.title}</span></li>
          ))}
        </ul>
      </>
    );
  }
  const first = toYMD(new Date(d.getFullYear(), d.getMonth(), 1));
  const s = startOfWeek(first, data.settings.weekStart);
  return (
    <>
      <div className="w-head"><b>{d.getFullYear()}년 {d.getMonth() + 1}월</b></div>
      <div className="w-month">
        {Array.from({ length: 7 }, (_, i) => <small key={i}>{WD_KO[(data.settings.weekStart + i) % 7]}</small>)}
        {Array.from({ length: 42 }, (_, i) => {
          const day = addDays(s, i);
          const n = count(day);
          return (
            <span key={day} className={(fromYMD(day).getMonth() !== d.getMonth() ? 'other ' : '') + (day === today ? 'today' : '')}>
              {fromYMD(day).getDate()}
              {n > 0 && <i />}
            </span>
          );
        })}
      </div>
      <ul className="w-list tight">
        {todays.slice(0, 3).map((t) => (
          <li key={t.id}><Checkbox task={t} size="sm" /><span className="w-t">{t.time ? fmtTime(t.time) + ' · ' : ''}{t.title}</span></li>
        ))}
      </ul>
    </>
  );
}

function CountdownWidget({ size }: { size: WSize }) {
  const data = useData();
  const today = todayYMD();
  let list = data.tasks.filter((t) => !t.done && t.countdown && t.date && t.date >= today);
  if (list.length === 0) list = data.tasks.filter((t) => !t.done && t.flagged && t.date && t.date >= today);
  list = list.sort((a, b) => a.date!.localeCompare(b.date!));
  if (list.length === 0)
    return (
      <div className="w-empty center">
        ⏳<br />할 일 상세에서 ‘D-day’를 켜면 여기에 보여요
      </div>
    );
  if (size === 's') {
    const t = list[0];
    return (
      <div className="w-cd-s">
        <span>{t.symbol ?? '⏳'}</span>
        <b>D{dday(t.date!, today)}</b>
        <small>{t.title}</small>
      </div>
    );
  }
  return (
    <>
      <div className="w-head"><b>D-day</b></div>
      <ul className="w-cd">
        {list.slice(0, size === 'm' ? 3 : 8).map((t) => (
          <li key={t.id}>
            <span className="w-t">{t.symbol} {t.title}<small>{fmtDate(t.date!, today)}</small></span>
            <b>D{dday(t.date!, today)}</b>
          </li>
        ))}
      </ul>
    </>
  );
}

// ───── 항상 위에 떠 있는 위젯 (Document Picture-in-Picture) ─────
interface PipState { win: Window; kind: WKind; size: WSize; style: WStyle }
let pip: PipState | null = null;
const pl = new Set<() => void>();
const setPip = (p: PipState | null) => {
  pip = p;
  pl.forEach((l) => l());
};
const pipSupported = () => 'documentPictureInPicture' in window;

async function openPip(kind: WKind, size: WSize, style: WStyle) {
  const dim = W_SIZES[size];
  pip?.win.close();
  const win: Window = await (window as any).documentPictureInPicture.requestWindow({ width: dim.w + 16, height: dim.h + 16 });
  for (const ss of Array.from(document.styleSheets)) {
    try {
      const el = win.document.createElement('style');
      el.textContent = Array.from(ss.cssRules).map((r) => r.cssText).join('\n');
      win.document.head.appendChild(el);
    } catch {
      if (ss.href) {
        const l = win.document.createElement('link');
        l.rel = 'stylesheet';
        l.href = ss.href;
        win.document.head.appendChild(l);
      }
    }
  }
  for (const a of Array.from(document.documentElement.attributes)) win.document.documentElement.setAttribute(a.name, a.value);
  win.document.body.className = 'pip-body';
  win.addEventListener('pagehide', () => setPip(null));
  setPip({ win, kind, size, style });
}

export function PipHost() {
  const p = useSyncExternalStore(
    (l) => {
      pl.add(l);
      return () => pl.delete(l);
    },
    () => pip,
  );
  if (!p) return null;
  return createPortal(<Widget kind={p.kind} size={p.size} style={p.style} fill />, p.win.document.body);
}

export function WidgetsView() {
  const [size, setSize] = useState<WSize>('m');
  const [style, setStyle] = useState<WStyle>('paper');
  const openWindow = (kind: WKind) => {
    const dim = W_SIZES[size];
    const url = `${location.pathname}?widget=${kind}&size=${size}&style=${style}`;
    const w = window.open(url, 'harugyeol-widget-' + kind, `popup=yes,width=${dim.w + 20},height=${dim.h + 20}`);
    if (!w) toast('팝업이 막혔어요. 주소창에서 팝업을 허용해 주세요', { kind: 'warn' });
  };
  return (
    <div className="view widgets-view">
      <header className="view-head">
        <div>
          <h1>위젯</h1>
          <p className="sub">작은 창으로 띄워 두고 바탕화면 위젯처럼 쓰세요. 체크하면 앱과 바로 맞춰져요.</p>
        </div>
      </header>
      <div className="card row wrap gap">
        <div className="field inline">
          <span>크기</span>
          <div className="seg">
            {(Object.keys(W_SIZES) as WSize[]).map((s) => (
              <button key={s} className={size === s ? 'on' : ''} onClick={() => setSize(s)}>{W_SIZES[s].name}</button>
            ))}
          </div>
        </div>
        <div className="field inline">
          <span>스타일</span>
          <div className="seg">
            {(Object.keys(STYLE_NAME) as WStyle[]).map((s) => (
              <button key={s} className={style === s ? 'on' : ''} onClick={() => setStyle(s)}>{STYLE_NAME[s]}</button>
            ))}
          </div>
        </div>
      </div>
      <div className="widget-gallery">
        {(Object.keys(KIND_NAME) as WKind[]).map((k) => (
          <div key={k} className="wg-item">
            <h3>{KIND_NAME[k]}</h3>
            <div className="wg-stage">
              <Widget kind={k} size={size} style={style} />
            </div>
            <div className="row gap">
              {pipSupported() && (
                <button className="btn primary sm" onClick={() => openPip(k, size, style).catch(() => toast('항상 위 창을 열지 못했어요', { kind: 'warn' }))}>
                  <Icon name="pin" size={14} /> 항상 위에 띄우기
                </button>
              )}
              <button className="btn sm" onClick={() => openWindow(k)}>
                <Icon name="external" size={14} /> 새 창으로
              </button>
            </div>
          </div>
        ))}
      </div>
      <p className="hint-line">‘항상 위에 띄우기’는 Chrome·Edge 에서 다른 프로그램 위에 떠 있어요 (앱 탭이 열려 있어야 해요). ‘새 창으로’는 어느 브라우저에서나 돼요.</p>
    </div>
  );
}

export function WidgetWindow() {
  const q = new URLSearchParams(location.search);
  const kind = (q.get('widget') as WKind) || 'list';
  const size = (q.get('size') as WSize) || 'm';
  const style = (q.get('style') as WStyle) || 'paper';
  document.title = `하루결 · ${KIND_NAME[kind] ?? '위젯'}`;
  return (
    <div className="widget-window">
      <Widget kind={kind} size={size} style={style} fill />
    </div>
  );
}
