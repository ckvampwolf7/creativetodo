import { useEffect, useState } from 'react';
import { RINGTONES, playRingtone } from '../sound';
import { deleteCategory, deleteTemplate, exportJSON, importJSON, listBackups, moveCategory, resetAll, restoreBackup, saveCategory, saveTemplate, uid, undo, updateSettings, useData, useSaveStatus } from '../store';
import type { AlertStyle, Ringtone, Settings, ThemeName } from '../types';
import { COLORS, Icon, toast } from './common';
import { describeRepeat } from '../repeat';
import { SyncCard } from './SyncPanel';

export const THEMES: { id: ThemeName; name: string; color: string }[] = [
  { id: 'coral', name: '코랄', color: '#ff7a59' },
  { id: 'mint', name: '민트', color: '#2fb59a' },
  { id: 'lavender', name: '라벤더', color: '#8c6be8' },
  { id: 'sky', name: '하늘', color: '#3d8df5' },
  { id: 'lemon', name: '레몬', color: '#e0a800' },
  { id: 'mono', name: '모노', color: '#4a4f57' },
];

export function SettingsView({ onTestAlarm }: { onTestAlarm: () => void }) {
  const data = useData();
  const s = data.settings;
  const status = useSaveStatus();
  const [perm, setPerm] = useState<string>('Notification' in window ? Notification.permission : 'unsupported');
  const [backups, setBackups] = useState<{ key: string; tasks: number }[]>([]);
  const [newCat, setNewCat] = useState('');
  useEffect(() => {
    listBackups().then(setBackups).catch(() => {});
  }, [data]);
  const up = (p: Partial<Settings>) => updateSettings(p);

  const download = () => {
    const blob = new Blob([exportJSON()], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `haru-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <div className="view settings">
      <header className="view-head">
        <div>
          <h1>설정</h1>
          <p className="sub">나에게 맞게 꾸미기</p>
        </div>
      </header>

      <SyncCard />

      <div className="card">
        <h3>테마</h3>
        <div className="themes">
          {THEMES.map((t) => (
            <button key={t.id} className={'theme-sw' + (s.theme === t.id ? ' on' : '')} onClick={() => up({ theme: t.id })}>
              <i style={{ background: t.color }} />
              {t.name}
            </button>
          ))}
        </div>
        <div className="field inline">
          <span>화면 밝기</span>
          <div className="seg">
            {(['system', 'light', 'dark'] as const).map((m) => (
              <button key={m} className={s.dark === m ? 'on' : ''} onClick={() => up({ dark: m })}>{{ system: '시스템', light: '밝게', dark: '어둡게' }[m]}</button>
            ))}
          </div>
        </div>
      </div>

      <div className="card">
        <h3>알림</h3>
        <div className="field inline">
          <span>브라우저 알림</span>
          {perm === 'granted' && <b className="ok">켜짐 ✓</b>}
          {perm === 'denied' && <span className="muted">막혀 있어요 — 주소창 왼쪽 자물쇠 아이콘에서 알림을 허용해 주세요</span>}
          {perm === 'default' && <button className="btn sm primary" onClick={() => Notification.requestPermission().then(setPerm)}>알림 허용하기</button>}
          {perm === 'unsupported' && <span className="muted">이 브라우저는 알림을 지원하지 않아요</span>}
        </div>
        <div className="field inline">
          <span>알림음</span>
          <select value={s.ringtone} onChange={(e) => (up({ ringtone: e.target.value as Ringtone }), playRingtone(e.target.value as Ringtone))}>
            {RINGTONES.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
          <button className="btn sm" onClick={() => playRingtone(s.ringtone)}><Icon name="play" size={13} /> 들어보기</button>
          <button className="btn sm" onClick={onTestAlarm}>⏰ 전체 화면 알람 미리 보기</button>
        </div>
        <div className="field inline">
          <span>기본 알림 방식</span>
          <select value={s.defaultAlert} onChange={(e) => up({ defaultAlert: e.target.value as AlertStyle })}>
            <option value="notify">한 번 알림</option>
            <option value="persistent">처리할 때까지 계속 알림</option>
            <option value="alarm">전체 화면 알람</option>
          </select>
        </div>
        <label className="field inline check-line">
          <input type="checkbox" checked={s.autoReminder} onChange={(e) => up({ autoReminder: e.target.checked })} />
          <span>시간을 적으면 그 시각에 자동으로 알림 설정</span>
        </label>
        <div className="field inline">
          <span>시간 없는 할 일의 알림 시각</span>
          <input type="time" value={s.defaultReminderTime} onChange={(e) => e.target.value && up({ defaultReminderTime: e.target.value })} />
        </div>
        <p className="muted small">알림은 이 앱이 브라우저 탭(또는 설치한 앱 창)에 열려 있을 때 울려요. 탭을 닫으면 울리지 않아요.</p>
      </div>

      <div className="card">
        <h3>일반</h3>
        <div className="field inline">
          <span>한 주의 시작</span>
          <div className="seg">
            <button className={s.weekStart === 1 ? 'on' : ''} onClick={() => up({ weekStart: 1 })}>월요일</button>
            <button className={s.weekStart === 0 ? 'on' : ''} onClick={() => up({ weekStart: 0 })}>일요일</button>
          </div>
        </div>
      </div>

      <div className="card">
        <h3>카테고리</h3>
        <div className="cat-list">
          {data.categories.map((c, i) => (
            <div key={c.id} className="cat-edit">
              <input className="emoji-in" value={c.emoji} onChange={(e) => saveCategory({ ...c, emoji: e.target.value.slice(-2) || '🏷️' })} aria-label="이모지" />
              <input value={c.name} onChange={(e) => saveCategory({ ...c, name: e.target.value })} aria-label="카테고리 이름" />
              <div className="colors small">
                {COLORS.map((col) => (
                  <button key={col} className={'color-dot' + (c.color === col ? ' on' : '')} style={{ background: col }} onClick={() => saveCategory({ ...c, color: col })} aria-label={col} />
                ))}
              </div>
              <button className="icon-btn ghost" disabled={i === 0} onClick={() => moveCategory(c.id, -1)} aria-label="위로">↑</button>
              <button className="icon-btn ghost" disabled={i === data.categories.length - 1} onClick={() => moveCategory(c.id, 1)} aria-label="아래로">↓</button>
              <button
                className="icon-btn ghost"
                onClick={() => {
                  deleteCategory(c.id);
                  toast(`‘${c.name}’ 카테고리를 지웠어요 (할 일은 남아요)`, { action: { label: '되돌리기', run: () => undo() } });
                }}
                aria-label="삭제"
              >
                <Icon name="trash" size={15} />
              </button>
            </div>
          ))}
        </div>
        <div className="row gap">
          <input
            value={newCat}
            onChange={(e) => setNewCat(e.target.value)}
            placeholder="새 카테고리 이름"
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing && newCat.trim()) {
                saveCategory({ id: uid(), name: newCat.trim(), emoji: '🏷️', color: COLORS[data.categories.length % COLORS.length] });
                setNewCat('');
              }
            }}
          />
          <button
            className="btn"
            disabled={!newCat.trim()}
            onClick={() => {
              saveCategory({ id: uid(), name: newCat.trim(), emoji: '🏷️', color: COLORS[data.categories.length % COLORS.length] });
              setNewCat('');
            }}
          >
            추가
          </button>
        </div>
      </div>

      <div className="card">
        <h3>템플릿</h3>
        {data.templates.length === 0 && <p className="muted">할 일 상세 화면에서 ‘템플릿으로 저장’을 누르면 생겨요.</p>}
        {data.templates.map((t) => (
          <div key={t.id} className="tpl-row">
            <span>{t.symbol ?? '📋'}</span>
            <input value={t.name} onChange={(e) => saveTemplate({ ...t, name: e.target.value })} aria-label="템플릿 이름" />
            <small className="muted">{[t.subtasks.length ? `하위 ${t.subtasks.length}` : '', t.time ?? '', t.repeat ? describeRepeat(t.repeat) : ''].filter(Boolean).join(' · ')}</small>
            <button className="icon-btn ghost" onClick={() => deleteTemplate(t.id)} aria-label="템플릿 삭제"><Icon name="trash" size={15} /></button>
          </div>
        ))}
      </div>

      <div className="card">
        <h3>데이터 · 백업</h3>
        <p className="field inline">
          <span>저장 상태</span>
          <b className={status.state === 'error' ? 'bad' : 'ok'}>
            {status.state === 'saved' ? `이 기기에 저장됨 ✓ ${status.at ? new Date(status.at).toLocaleTimeString('ko-KR') : ''}` : status.state === 'saving' ? '저장 중…' : status.state === 'error' ? '저장 실패 — 백업 파일을 내려받아 두세요' : '불러오는 중'}
          </b>
        </p>
        <div className="row gap wrap">
          <button className="btn" onClick={download}>⬇️ 백업 파일 내려받기</button>
          <label className="btn">
            ⬆️ 백업 파일로 복원
            <input
              type="file"
              accept="application/json,.json"
              hidden
              onChange={async (e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (!f) return;
                if (!confirm('지금 데이터를 백업 파일 내용으로 바꿀까요?')) return;
                try {
                  importJSON(await f.text());
                  toast('복원했어요', { kind: 'ok', action: { label: '되돌리기', run: () => undo() } });
                } catch (err) {
                  toast((err as Error).message || '파일을 읽지 못했어요', { kind: 'warn' });
                }
              }}
            />
          </label>
        </div>
        <h4>자동 백업 (하루에 한 번, 최근 7일)</h4>
        <ul className="history">
          {backups.map((b) => (
            <li key={b.key}>
              <span>🗂️</span>
              <span className="grow">{b.key}</span>
              <span className="muted small">할 일 {b.tasks}개</span>
              <button
                className="btn sm"
                onClick={async () => {
                  if (!confirm(`${b.key} 백업으로 되돌릴까요?`)) return;
                  await restoreBackup(b.key);
                  toast('복원했어요', { kind: 'ok', action: { label: '되돌리기', run: () => undo() } });
                }}
              >
                복원
              </button>
            </li>
          ))}
        </ul>
        <p className="muted small">데이터는 이 브라우저 안(IndexedDB)에 저장되고, 로그인하면 계정에도 저장돼 다른 기기와 맞춰져요.</p>
        <button
          className="btn danger sm"
          onClick={() => {
            if (confirm('모든 할 일과 설정을 처음 상태로 지울까요? (되돌리기 가능)')) {
              resetAll();
              toast('처음 상태로 돌렸어요', { action: { label: '되돌리기', run: () => undo() } });
            }
          }}
        >
          모두 지우기
        </button>
      </div>

      <div className="card">
        <h3>단축키</h3>
        <Shortcuts />
      </div>
    </div>
  );
}

export function Shortcuts() {
  const rows: [string, string][] = [
    ['N  또는  /', '새 할 일 입력'],
    ['Alt + 1 ~ 6', '화면 이동 (할 일 · 캘린더 · 집중 · 통계 · 위젯 · 설정)'],
    ['Ctrl + Z', '되돌리기'],
    ['Space (할 일 위에서)', '완료'],
    ['Enter (할 일 위에서)', '자세히 보기'],
    ['Esc', '창 닫기'],
    ['캘린더: ← → ↑ ↓', '날짜 이동'],
    ['캘린더: [ ]  /  PageUp PageDown', '이전 · 다음 기간'],
    ['캘린더: T', '오늘로'],
    ['캘린더: 1 · 2 · 3', '주간 목록 · 3일 · 월'],
    ['캘린더: Enter', '선택한 날에 할 일 추가'],
  ];
  return (
    <table className="shortcuts">
      <tbody>
        {rows.map(([k, v]) => (
          <tr key={k}>
            <td><kbd>{k}</kbd></td>
            <td>{v}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
