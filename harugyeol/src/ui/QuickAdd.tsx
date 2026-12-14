import { locale, tr } from '../i18n';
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
    toast(tasks.length > 1 ? tr(`할 일 ${tasks.length}개를 추가했어요`, `Added ${tasks.length} tasks`) : `${tr('추가했어요', 'Added')}${tasks[0].date ? ' · ' + fmtDate(tasks[0].date) : ''}`, { kind: 'ok' });
  };

  const toggleMic = () => {
    if (!SpeechRec) {
      toast(tr('이 브라우저는 음성 입력을 지원하지 않아요 (Chrome·Edge 에서 돼요)', "This browser doesn't support voice input (try Chrome or Edge)"), { kind: 'warn' });
      return;
    }
    if (listening) {
      recRef.current?.stop();
      return;
    }
    const rec = new SpeechRec();
    rec.lang = locale();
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
      if (e.error === 'not-allowed') toast(tr('마이크 권한을 허용해 주세요', 'Please allow microphone access'), { kind: 'warn' });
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
          placeholder={listening ? tr('듣고 있어요…', 'Listening…') : placeholder ?? tr('할 일 추가 — 예) 내일 오후 3시 치과 #생활, 매주 월 수 운동', 'Add a task — e.g. Dentist tomorrow 3pm #Personal, Gym every Mon Wed')}
          aria-label={tr('할 일 빠른 입력', 'Quick add task')}
        />
        <button className={'icon-btn' + (split ? ' on' : '')} title={tr('여러 할 일로 나누기 (쉼표·줄바꿈·그리고)', 'Split into several tasks (commas, new lines, "and then")')} onClick={() => setSplit(!split)} aria-pressed={split}>
          <Icon name="sparkle" />
        </button>
        <div className="menu-wrap">
          <button className="icon-btn" title={tr('템플릿으로 추가', 'Add from template')} onClick={() => setTplOpen(!tplOpen)}>
            <Icon name="template" />
          </button>
          {tplOpen && (
            <div className="menu" onMouseLeave={() => setTplOpen(false)}>
              <div className="menu-title">{tr('템플릿', 'Templates')}</div>
              {data.templates.length === 0 && <div className="menu-empty">{tr('할 일 상세 화면에서 ‘템플릿으로 저장’을 눌러 만들어요', 'Open a task and choose “Save as template” to make one')}</div>}
              {data.templates.map((tp) => (
                <button
                  key={tp.id}
                  onClick={() => {
                    addTasks([templateToTask(tp, defaultDate)]);
                    setTplOpen(false);
                    toast(tr(`‘${tp.name}’ 템플릿으로 추가했어요`, `Added from template “${tp.name}”`), { kind: 'ok' });
                  }}
                >
                  <span>{tp.symbol ?? '📋'}</span> {tp.name}
                  {tp.subtasks.length > 0 && <small> · {tr('하위', 'subtasks')} {tp.subtasks.length}</small>}
                </button>
              ))}
            </div>
          )}
        </div>
        <button className={'icon-btn mic' + (listening ? ' on' : '')} title={tr('음성으로 입력', 'Voice input')} onClick={toggleMic} aria-pressed={listening}>
          <Icon name="mic" />
        </button>
        <button className="btn primary sm" onClick={submit} disabled={!text.trim()}>
          {tr('추가', 'Add')}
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
              {(p.reminder !== undefined || (p.time && data.settings.autoReminder)) && <span className="chip">🔔 {p.reminder ? tr(`${p.reminder}분 전`, `${p.reminder} min before`) : tr('정시', 'At time')}</span>}
              {p.category && <span className="chip">#{p.category}{!data.categories.some((c) => c.name === p.category) && tr(' (새로)', ' (new)')}</span>}
              {!p.category && cat(defaultCategoryId) && <span className="chip">{cat(defaultCategoryId)!.emoji} {cat(defaultCategoryId)!.name}</span>}
              {p.flagged && <span className="chip">🚩 {tr('깃발', 'Flag')}</span>}
            </div>
          ))}
          {split && <div className="qa-hint">✨ {tr(`${preview.length}개의 할 일로 나눠서 추가해요`, `Will add ${preview.length} separate tasks`)}</div>}
        </div>
      )}
    </div>
  );
}
