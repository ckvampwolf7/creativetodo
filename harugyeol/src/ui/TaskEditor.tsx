import { useRef, useState } from 'react';
import { addDays, fmtDate, todayYMD, toYMD } from '../dates';
import { firstOnOrAfter } from '../repeat';
import { deleteTask, duplicateTask, saveTemplate, startFocus, uid, undo, updateTask, useData } from '../store';
import type { AlertStyle, Task } from '../types';
import { COLORS, fileToAttachment, Icon, Modal, openDataUrl, SYMBOLS, toast } from './common';
import { RepeatEditor } from './RepeatEditor';
import { Checkbox } from './TaskItem';

const REMINDERS: [string, number | null][] = [['알림 없음', null], ['정시에', 0], ['5분 전', 5], ['10분 전', 10], ['30분 전', 30], ['1시간 전', 60], ['하루 전', 1440]];

export function TaskEditor({ id, onClose, onNav }: { id: string; onClose: () => void; onNav: (v: string) => void }) {
  const data = useData();
  const task = data.tasks.find((t) => t.id === id);
  const [symOpen, setSymOpen] = useState(false);
  const [newSub, setNewSub] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  if (!task) return null;
  const up = (p: Partial<Task>) => updateTask(task.id, p);
  const today = todayYMD();

  const addFiles = async (files: FileList | null) => {
    if (!files) return;
    const out = [...task.attachments];
    for (const f of Array.from(files)) {
      try {
        out.push({ id: uid(), ...(await fileToAttachment(f)) });
      } catch (e) {
        toast((e as Error).message, { kind: 'warn' });
      }
    }
    up({ attachments: out });
  };

  return (
    <Modal onClose={onClose} label="할 일 상세" wide>
      <div className="editor" onPaste={(e) => e.clipboardData.files.length && addFiles(e.clipboardData.files)}>
        <div className="ed-head">
          <Checkbox task={task} />
          <div className="menu-wrap">
            <button className="sym-btn" onClick={() => setSymOpen(!symOpen)} title="기호 고르기">
              {task.symbol ?? '＋'}
            </button>
            {symOpen && (
              <div className="menu sym-grid">
                <button onClick={() => (up({ symbol: null }), setSymOpen(false))} title="없음">∅</button>
                {SYMBOLS.map((s) => (
                  <button key={s} onClick={() => (up({ symbol: s }), setSymOpen(false))}>{s}</button>
                ))}
              </div>
            )}
          </div>
          <input className="ed-title" value={task.title} onChange={(e) => up({ title: e.target.value })} placeholder="할 일 제목" aria-label="제목" autoFocus={!task.title} />
          <button className="icon-btn" onClick={onClose} aria-label="닫기">
            <Icon name="x" />
          </button>
        </div>

        <div className="ed-grid">
          <div className="ed-col">
            <div className="field">
              <label>날짜</label>
              <div className="row">
                <input type="date" value={task.date ?? ''} onChange={(e) => up({ date: e.target.value || undefined })} />
                {task.date && <button className="icon-btn ghost" onClick={() => up({ date: undefined, time: undefined })} title="날짜 지우기"><Icon name="x" size={14} /></button>}
              </div>
              <div className="quick-dates">
                <button onClick={() => up({ date: today })}>오늘</button>
                <button onClick={() => up({ date: addDays(today, 1) })}>내일</button>
                <button onClick={() => up({ date: addDays(today, ((8 - new Date().getDay()) % 7) || 7) })}>다음 주 월</button>
                <button onClick={() => up({ date: undefined, time: undefined })}>날짜 없음</button>
              </div>
            </div>
            <div className="field">
              <label>시간</label>
              <div className="row">
                <input type="time" value={task.time ?? ''} onChange={(e) => up({ time: e.target.value || undefined, ...(task.date ? {} : { date: today }) })} />
                {task.time && <button className="icon-btn ghost" onClick={() => up({ time: undefined })} title="시간 지우기"><Icon name="x" size={14} /></button>}
              </div>
            </div>
            <div className="field">
              <label>반복</label>
              <RepeatEditor
                value={task.repeat}
                date={task.date}
                onChange={(r) => up(r ? { repeat: r, date: firstOnOrAfter(r, task.date ?? today) } : { repeat: null })}
              />
            </div>
            <div className="field">
              <label>알림</label>
              <div className="row">
                <select
                  value={task.reminderOffset == null ? 'null' : String(task.reminderOffset)}
                  onChange={(e) => up({ reminderOffset: e.target.value === 'null' ? null : Number(e.target.value), ...(task.date ? {} : { date: today }) })}
                  aria-label="알림 시점"
                >
                  {REMINDERS.map(([l, v]) => (
                    <option key={l} value={String(v)}>{l}</option>
                  ))}
                </select>
                <select value={task.alertStyle} onChange={(e) => up({ alertStyle: e.target.value as AlertStyle })} aria-label="알림 방식" disabled={task.reminderOffset == null}>
                  <option value="notify">한 번 알림</option>
                  <option value="persistent">처리할 때까지 계속</option>
                  <option value="alarm">전체 화면 알람</option>
                </select>
              </div>
              {task.reminderOffset != null && !task.time && <small className="muted">시간이 없어서 {data.settings.defaultReminderTime} 기준으로 알려요</small>}
              {task.remindAt && !task.done && <small className="muted">🔔 {new Date(task.remindAt).toLocaleString('ko-KR', { month: 'long', day: 'numeric', weekday: 'short', hour: 'numeric', minute: '2-digit' })}</small>}
            </div>
          </div>

          <div className="ed-col">
            <div className="field">
              <label>카테고리</label>
              <div className="chips-row wrap">
                <button className={'cat-filter' + (!task.categoryId ? ' on' : '')} onClick={() => up({ categoryId: null })}>없음</button>
                {data.categories.map((c) => (
                  <button key={c.id} className={'cat-filter' + (task.categoryId === c.id ? ' on' : '')} style={{ '--c': c.color } as React.CSSProperties} onClick={() => up({ categoryId: c.id })}>
                    {c.emoji} {c.name}
                  </button>
                ))}
              </div>
            </div>
            <div className="field">
              <label>색</label>
              <div className="colors">
                <button className={'color-dot none' + (!task.color ? ' on' : '')} onClick={() => up({ color: null })} title="카테고리 색" />
                {COLORS.map((c) => (
                  <button key={c} className={'color-dot' + (task.color === c ? ' on' : '')} style={{ background: c }} onClick={() => up({ color: c })} aria-label={c} />
                ))}
              </div>
            </div>
            <div className="toggles">
              <button className={'toggle' + (task.flagged ? ' on' : '')} onClick={() => up({ flagged: !task.flagged })}><Icon name="flag" size={15} /> 깃발</button>
              <button className={'toggle' + (task.pinned ? ' on' : '')} onClick={() => up({ pinned: !task.pinned })}><Icon name="pin" size={15} /> 고정</button>
              <button className={'toggle' + (task.countdown ? ' on' : '')} onClick={() => up({ countdown: !task.countdown, ...(task.date ? {} : { date: addDays(today, 7) }) })} title="위젯에서 D-day 로 보여요">⏳ D-day</button>
            </div>

            <div className="field">
              <label>하위 할 일 {task.subtasks.length > 0 && <small>{task.subtasks.filter((s) => s.done).length}/{task.subtasks.length}</small>}</label>
              <div className="subtasks">
                {task.subtasks.map((s, i) => (
                  <div key={s.id} className={'subtask' + (s.done ? ' done' : '')}>
                    <button className={'check sm' + (s.done ? ' done' : '')} onClick={() => up({ subtasks: task.subtasks.map((x) => (x.id === s.id ? { ...x, done: !x.done } : x)) })} aria-label="하위 완료">
                      <Icon name="check" size={11} />
                    </button>
                    <input value={s.title} onChange={(e) => up({ subtasks: task.subtasks.map((x) => (x.id === s.id ? { ...x, title: e.target.value } : x)) })} aria-label={`하위 할 일 ${i + 1}`} />
                    <button className="icon-btn ghost" onClick={() => up({ subtasks: task.subtasks.filter((x) => x.id !== s.id) })} aria-label="하위 할 일 삭제"><Icon name="x" size={13} /></button>
                  </div>
                ))}
                <input
                  className="sub-add"
                  value={newSub}
                  onChange={(e) => setNewSub(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.nativeEvent.isComposing && newSub.trim()) {
                      up({ subtasks: [...task.subtasks, { id: uid(), title: newSub.trim(), done: false }] });
                      setNewSub('');
                    }
                  }}
                  placeholder="+ 하위 할 일 추가 (Enter)"
                />
              </div>
            </div>
          </div>
        </div>

        <div className="field">
          <label>메모</label>
          <textarea value={task.notes} onChange={(e) => up({ notes: e.target.value })} placeholder="자세한 내용, 링크, 생각을 적어 두세요" rows={4} />
        </div>

        <div className="field">
          <label>첨부 <small className="muted">이미지는 붙여넣기(Ctrl+V)도 돼요</small></label>
          <div className="attachments" onDragOver={(e) => e.preventDefault()} onDrop={(e) => (e.preventDefault(), addFiles(e.dataTransfer.files))}>
            {task.attachments.map((a) => (
              <div key={a.id} className="att">
                <button className="att-open" onClick={() => openDataUrl(a.dataUrl)} title={a.name}>
                  {a.type.startsWith('image/') ? <img src={a.dataUrl} alt={a.name} /> : <span className="file">📄<small>{a.name}</small></span>}
                </button>
                <button className="att-del" onClick={() => up({ attachments: task.attachments.filter((x) => x.id !== a.id) })} aria-label="첨부 삭제"><Icon name="x" size={12} /></button>
              </div>
            ))}
            <button className="att-add" onClick={() => fileRef.current?.click()}>
              <Icon name="clip" /> <span>파일 추가</span>
            </button>
            <input ref={fileRef} type="file" multiple hidden onChange={(e) => (addFiles(e.target.files), (e.target.value = ''))} />
          </div>
        </div>

        <div className="ed-foot">
          <small className="muted">
            {task.done && task.doneAt ? `완료 ${new Date(task.doneAt).toLocaleString('ko-KR')}` : `만든 날 ${fmtDate(toYMD(new Date(task.createdAt)))}`}
          </small>
          <div className="row">
            {!task.done && (
              <button className="btn" onClick={() => (startFocus(data.settings.focusMinutes, task), onClose(), onNav('focus'))}>
                <Icon name="timer" size={15} /> 집중
              </button>
            )}
            <button
              className="btn"
              onClick={() => {
                saveTemplate({ id: uid(), name: task.title || '템플릿', title: task.title, notes: task.notes, subtasks: task.subtasks.map((s) => s.title), categoryId: task.categoryId, symbol: task.symbol, color: task.color, time: task.time, repeat: task.repeat ?? null });
                toast('템플릿으로 저장했어요. 입력창의 템플릿 버튼에서 쓸 수 있어요', { kind: 'ok' });
              }}
            >
              <Icon name="template" size={15} /> 템플릿으로 저장
            </button>
            <button className="btn" onClick={() => (duplicateTask(task.id), toast('복제했어요', { kind: 'ok' }))}>
              <Icon name="copy" size={15} /> 복제
            </button>
            <button
              className="btn danger"
              onClick={() => {
                deleteTask(task.id);
                onClose();
                toast('삭제했어요', { action: { label: '되돌리기', run: () => undo() } });
              }}
            >
              <Icon name="trash" size={15} /> 삭제
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
