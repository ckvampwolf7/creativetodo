import { useEffect, useMemo, useRef, useState } from 'react';
import { fmtDate, fmtTime, todayYMD } from '../dates';
import { parseInput, splitInput } from '../parse';
import { describeRepeat } from '../repeat';
import { addTasks, findOrCreateCategory, newTask, templateToTask, useData } from '../store';
import type { Task, YMD } from '../types';
import { Icon, toast } from './common';

type SR = { lang: string; interimResults: boolean; continuous: boolean; start(): void; stop(): void; onresult: (e: any) => void; onend: () => void; onerror: (e: any) => void };
const SpeechRec: (new () => SR) | undefined = (window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition;

export function buildTasks(text: string, split: boolean, defaults: { date?: YMD; categoryId?: string | null }): Task[] {
  const today = todayYMD();
  const parts = split ? splitInput(text) : [text.trim()];
  let prevDate: YMD | undefined;
  return parts
    .filter(Boolean)
    .map((part) => {
      const p = parseInput(part, today);
      let date = p.date ?? (split ? prevDate : undefined) ?? defaults.date;
      if (!date && (p.time || p.reminder !== undefined)) date = today;
      prevDate = p.date ?? prevDate;
      return newTask({
        title: p.title || part,
        date,
        time: p.time,
        repeat: p.repeat ?? null,
        ...(p.reminder !== undefined ? { reminderOffset: p.reminder } : {}),
        categoryId: p.category ? findOrCreateCategory(p.category) : defaults.categoryId ?? null,
        flagged: p.flagged,
      });
    });
}

export function QuickAdd({ defaultDate, defaultCategoryId, placeholder, inputRef }: { defaultDate?: YMD; defaultCategoryId?: string | null; placeholder?: string; inputRef?: React.RefObject<HTMLInputElement | null> }) {
  const data = useData();
  const [text, setText] = useState('');
  const [split, setSplit] = useState(false);
  const [listening, setListening] = useState(false);
  const [tplOpen, setTplOpen] = useState(false);
  const recRef = useRef<SR | null>(null);
  const ownRef = useRef<HTMLInputElement>(null);
  const ref = inputRef ?? ownRef;

  const preview = useMemo(() => {
    if (!text.trim()) return [];
    const parts = split ? splitInput(text) : [text];
    // 나눠 넣을 때 날짜가 없는 항목은 앞 항목의 날짜를 이어받는다 (buildTasks 와 같은 규칙)
    let prev: YMD | undefined;
    return parts.slice(0, 6).map((part) => {
      const p = parseInput(part, todayYMD());
      const inherited = p.date ?? (split ? prev : undefined);
      prev = p.date ?? prev;
      return { ...p, date: inherited ?? (p.time || p.reminder !== undefined ? todayYMD() : undefined) };
    });
  }, [text, split]);

  useEffect(() => () => recRef.current?.stop(), []);

  const submit = () => {
    if (!text.trim()) return;
    const tasks = buildTasks(text, split, { date: defaultDate, categoryId: defaultCategoryId });
    addTasks(tasks);
    setText('');
    toast(tasks.length > 1 ? `할 일 ${tasks.length}개를 추가했어요` : `추가했어요${tasks[0].date ? ' · ' + fmtDate(tasks[0].date) : ''}`, { kind: 'ok' });
  };

  const toggleMic = () => {
    if (!SpeechRec) {
      toast('이 브라우저는 음성 입력을 지원하지 않아요 (Chrome·Edge 에서 돼요)', { kind: 'warn' });
      return;
    }
    if (listening) {
      recRef.current?.stop();
      return;
    }
    const rec = new SpeechRec();
    rec.lang = 'ko-KR';
    rec.interimResults = true;
    rec.continuous = false;
    const base = text ? text.trimEnd() + ' ' : '';
    rec.onresult = (e: any) => {
      let s = '';
      for (let i = 0; i < e.results.length; i++) s += e.results[i][0].transcript;
      setText(base + s);
    };
    rec.onend = () => {
      setListening(false);
      ref.current?.focus();
    };
    rec.onerror = (e: any) => {
      setListening(false);
      if (e.error === 'not-allowed') toast('마이크 권한을 허용해 주세요', { kind: 'warn' });
    };
    recRef.current = rec;
    rec.start();
    setListening(true);
  };

  const cat = (id?: string | null) => data.categories.find((c) => c.id === id);

  return (
    <div className="quickadd">
      <div className={'qa-box' + (listening ? ' listening' : '')}>
        <Icon name="plus" className="qa-plus" />
        <input
          ref={ref}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) submit();
            if (e.key === 'Escape') (e.target as HTMLInputElement).blur();
          }}
          placeholder={listening ? '듣고 있어요…' : placeholder ?? '할 일 추가 — 예) 내일 오후 3시 치과 #생활, 매주 월 수 운동'}
          aria-label="할 일 빠른 입력"
        />
        <button className={'icon-btn' + (split ? ' on' : '')} title="여러 할 일로 나누기 (쉼표·줄바꿈·그리고)" onClick={() => setSplit(!split)} aria-pressed={split}>
          <Icon name="sparkle" />
        </button>
        <div className="menu-wrap">
          <button className="icon-btn" title="템플릿으로 추가" onClick={() => setTplOpen(!tplOpen)}>
            <Icon name="template" />
          </button>
          {tplOpen && (
            <div className="menu" onMouseLeave={() => setTplOpen(false)}>
              <div className="menu-title">템플릿</div>
              {data.templates.length === 0 && <div className="menu-empty">할 일 상세 화면에서 ‘템플릿으로 저장’을 눌러 만들어요</div>}
              {data.templates.map((tp) => (
                <button
                  key={tp.id}
                  onClick={() => {
                    addTasks([templateToTask(tp, defaultDate)]);
                    setTplOpen(false);
                    toast(`‘${tp.name}’ 템플릿으로 추가했어요`, { kind: 'ok' });
                  }}
                >
                  <span>{tp.symbol ?? '📋'}</span> {tp.name}
                  {tp.subtasks.length > 0 && <small> · 하위 {tp.subtasks.length}</small>}
                </button>
              ))}
            </div>
          )}
        </div>
        <button className={'icon-btn mic' + (listening ? ' on' : '')} title="음성으로 입력" onClick={toggleMic} aria-pressed={listening}>
          <Icon name="mic" />
        </button>
        <button className="btn primary sm" onClick={submit} disabled={!text.trim()}>
          추가
        </button>
      </div>
      {preview.length > 0 && (
        <div className="qa-preview">
          {preview.map((p, i) => (
            <div key={i} className="qa-row">
              {split && <b className="qa-title">{p.title || '…'}</b>}
              {(p.date ?? defaultDate) && <span className="chip">📅 {fmtDate((p.date ?? defaultDate)!)}</span>}
              {p.time && <span className="chip">🕒 {fmtTime(p.time)}</span>}
              {p.repeat && <span className="chip">🔁 {describeRepeat(p.repeat)}</span>}
              {(p.reminder !== undefined || (p.time && data.settings.autoReminder)) && <span className="chip">🔔 {p.reminder ? `${p.reminder}분 전` : '정시'}</span>}
              {p.category && <span className="chip">#{p.category}{!data.categories.some((c) => c.name === p.category) && ' (새로)'}</span>}
              {!p.category && cat(defaultCategoryId) && <span className="chip">{cat(defaultCategoryId)!.emoji} {cat(defaultCategoryId)!.name}</span>}
              {p.flagged && <span className="chip">🚩 깃발</span>}
            </div>
          ))}
          {split && <div className="qa-hint">✨ {preview.length}개의 할 일로 나눠서 추가해요</div>}
        </div>
      )}
    </div>
  );
}
