import { locale, tr } from '../i18n';
import { useEffect, useState } from 'react';
import { RINGTONES, playRingtone, ringtoneName } from '../sound';
import { deleteCategory, deleteTemplate, exportJSON, importJSON, listBackups, moveCategory, resetAll, restoreBackup, saveCategory, saveTemplate, uid, undo, updateSettings, useData, useSaveStatus } from '../store';
import type { AlertStyle, Ringtone, Settings, ThemeName } from '../types';
import { COLORS, Icon, toast } from './common';
import { describeRepeat } from '../repeat';
import { LangPicker, SyncCard } from './SyncPanel';

export const THEMES: { id: ThemeName; name: string; en: string; color: string }[] = [
  { id: 'aqua', name: '아쿠아 스플래시', en: 'Aqua Splash', color: '#7cc8c8' },
  { id: 'baja', name: '바하 블루', en: 'Baja Blue', color: '#6a6fc0' },
  { id: 'fruit', name: '프루트 도브', en: 'Fruit Dove', color: '#d16a80' },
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
    a.download = `harugyeol-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <div className="view settings">
      <header className="view-head">
        <div>
          <h1>{tr('설정', 'Settings')}</h1>
          <p className="sub">{tr('나에게 맞게 꾸미기', 'Make it yours')}</p>
        </div>
      </header>

      <SyncCard />

      <div className="card">
        <h3>언어 · Language</h3>
        <LangPicker />
        <p className="muted small">{tr('이 기기에서 보이는 화면 언어예요. 할 일 내용은 바뀌지 않아요.', 'Display language on this device. Your task text is not changed.')}</p>
      </div>

      <div className="card">
        <h3>{tr('테마', 'Theme')}</h3>
        <div className="themes">
          {THEMES.map((t) => (
            <button key={t.id} className={'theme-sw' + (s.theme === t.id ? ' on' : '')} onClick={() => up({ theme: t.id })}>
              <i style={{ background: t.color }} />
              {tr(t.name, t.en)}
            </button>
          ))}
        </div>
        <div className="field inline">
          <span>{tr('화면 밝기', 'Appearance')}</span>
          <div className="seg">
            {(['system', 'light', 'dark'] as const).map((m) => (
              <button key={m} className={s.dark === m ? 'on' : ''} onClick={() => up({ dark: m })}>{tr({ system: '시스템', light: '밝게', dark: '어둡게' }[m], { system: 'System', light: 'Light', dark: 'Dark' }[m])}</button>
            ))}
          </div>
        </div>
      </div>

      <div className="card">
        <h3>{tr('알림', 'Reminders')}</h3>
        <div className="field inline">
          <span>{tr('브라우저 알림', 'Browser notifications')}</span>
          {perm === 'granted' && <b className="ok">{tr('켜짐 ✓', 'On ✓')}</b>}
          {perm === 'denied' && <span className="muted">{tr('막혀 있어요 — 주소창 왼쪽 자물쇠 아이콘에서 알림을 허용해 주세요', 'Blocked — allow notifications from the lock icon left of the address bar')}</span>}
          {perm === 'default' && <button className="btn sm primary" onClick={() => Notification.requestPermission().then(setPerm)}>{tr('알림 허용하기', 'Allow notifications')}</button>}
          {perm === 'unsupported' && <span className="muted">{tr('이 브라우저는 알림을 지원하지 않아요', "This browser doesn't support notifications")}</span>}
        </div>
        <div className="field inline">
          <span>{tr('알림음', 'Sound')}</span>
          <select value={s.ringtone} onChange={(e) => (up({ ringtone: e.target.value as Ringtone }), playRingtone(e.target.value as Ringtone))}>
            {RINGTONES.map((r) => <option key={r.id} value={r.id}>{ringtoneName(r.id)}</option>)}
          </select>
          <button className="btn sm" onClick={() => playRingtone(s.ringtone)}><Icon name="play" size={13} /> {tr('들어보기', 'Preview')}</button>
          <button className="btn sm" onClick={onTestAlarm}>⏰ {tr('전체 화면 알람 미리 보기', 'Preview full-screen alarm')}</button>
        </div>
        <div className="field inline">
          <span>{tr('기본 알림 방식', 'Default reminder style')}</span>
          <select value={s.defaultAlert} onChange={(e) => up({ defaultAlert: e.target.value as AlertStyle })}>
            <option value="notify">{tr('한 번 알림', 'Notify once')}</option>
            <option value="persistent">{tr('처리할 때까지 계속 알림', 'Keep reminding until handled')}</option>
            <option value="alarm">{tr('전체 화면 알람', 'Full-screen alarm')}</option>
          </select>
        </div>
        <label className="field inline check-line">
          <input type="checkbox" checked={s.autoReminder} onChange={(e) => up({ autoReminder: e.target.checked })} />
          <span>{tr('시간을 적으면 그 시각에 자동으로 알림 설정', 'Set a reminder automatically when a task has a time')}</span>
        </label>
        <div className="field inline">
          <span>{tr('시간 없는 할 일의 알림 시각', 'Reminder time for tasks without a time')}</span>
          <input type="time" value={s.defaultReminderTime} onChange={(e) => e.target.value && up({ defaultReminderTime: e.target.value })} />
        </div>
        <p className="muted small">{tr('알림은 이 앱이 브라우저 탭(또는 설치한 앱 창)에 열려 있을 때 울려요. 탭을 닫으면 울리지 않아요.', 'Reminders ring while the app is open in a browser tab (or installed app window). They do not ring once the tab is closed.')}</p>
      </div>

      <div className="card">
        <h3>{tr('일반', 'General')}</h3>
        <div className="field inline">
          <span>{tr('한 주의 시작', 'Week starts on')}</span>
          <div className="seg">
            <button className={s.weekStart === 1 ? 'on' : ''} onClick={() => up({ weekStart: 1 })}>{tr('월요일', 'Monday')}</button>
            <button className={s.weekStart === 0 ? 'on' : ''} onClick={() => up({ weekStart: 0 })}>{tr('일요일', 'Sunday')}</button>
          </div>
        </div>
      </div>

      <div className="card">
        <h3>{tr('카테고리', 'Categories')}</h3>
        <div className="cat-list">
          {data.categories.map((c, i) => (
            <div key={c.id} className="cat-edit">
              <input className="emoji-in" value={c.emoji} onChange={(e) => saveCategory({ ...c, emoji: e.target.value.slice(-2) || '🏷️' })} aria-label={tr('이모지', 'Emoji')} />
              <input value={c.name} onChange={(e) => saveCategory({ ...c, name: e.target.value })} aria-label={tr('카테고리 이름', 'Category name')} />
              <div className="colors small">
                {COLORS.map((col) => (
                  <button key={col} className={'color-dot' + (c.color === col ? ' on' : '')} style={{ background: col }} onClick={() => saveCategory({ ...c, color: col })} aria-label={col} />
                ))}
              </div>
              <button className="icon-btn ghost" disabled={i === 0} onClick={() => moveCategory(c.id, -1)} aria-label={tr('위로', 'Move up')}>↑</button>
              <button className="icon-btn ghost" disabled={i === data.categories.length - 1} onClick={() => moveCategory(c.id, 1)} aria-label={tr('아래로', 'Move down')}>↓</button>
              <button
                className="icon-btn ghost"
                onClick={() => {
                  deleteCategory(c.id);
                  toast(tr(`‘${c.name}’ 카테고리를 지웠어요 (할 일은 남아요)`, `Deleted category “${c.name}” (tasks are kept)`), { action: { label: tr('되돌리기', 'Undo'), run: () => undo() } });
                }}
                aria-label={tr('삭제', 'Delete')}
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
            placeholder={tr('새 카테고리 이름', 'New category name')}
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
            {tr('추가', 'Add')}
          </button>
        </div>
      </div>

      <div className="card">
        <h3>{tr('템플릿', 'Templates')}</h3>
        {data.templates.length === 0 && <p className="muted">{tr('할 일 상세 화면에서 ‘템플릿으로 저장’을 누르면 생겨요.', 'Open a task and choose “Save as template” to create one.')}</p>}
        {data.templates.map((t) => (
          <div key={t.id} className="tpl-row">
            <span>{t.symbol ?? '📋'}</span>
            <input value={t.name} onChange={(e) => saveTemplate({ ...t, name: e.target.value })} aria-label={tr('템플릿 이름', 'Template name')} />
            <small className="muted">{[t.subtasks.length ? tr(`하위 ${t.subtasks.length}`, `${t.subtasks.length} subtasks`) : '', t.time ?? '', t.repeat ? describeRepeat(t.repeat) : ''].filter(Boolean).join(' · ')}</small>
            <button className="icon-btn ghost" onClick={() => deleteTemplate(t.id)} aria-label={tr('템플릿 삭제', 'Delete template')}><Icon name="trash" size={15} /></button>
          </div>
        ))}
      </div>

      <div className="card">
        <h3>{tr('데이터 · 백업', 'Data & backup')}</h3>
        <p className="field inline">
          <span>{tr('저장 상태', 'Save status')}</span>
          <b className={status.state === 'error' ? 'bad' : 'ok'}>
            {status.state === 'saved' ? `${tr('이 기기에 저장됨', 'Saved on this device')} ✓ ${status.at ? new Date(status.at).toLocaleTimeString(locale()) : ''}` : status.state === 'saving' ? tr('저장 중…', 'Saving…') : status.state === 'error' ? tr('저장 실패 — 백업 파일을 내려받아 두세요', 'Save failed — download a backup file') : tr('불러오는 중', 'Loading')}
          </b>
        </p>
        <div className="row gap wrap">
          <button className="btn" onClick={download}>⬇️ {tr('백업 파일 내려받기', 'Download backup')}</button>
          <label className="btn">
            ⬆️ {tr('백업 파일 불러오기', 'Import backup file')}
            <input
              type="file"
              accept="application/json,.json"
              hidden
              onChange={async (e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (!f) return;
                if (!confirm(tr('백업 파일을 불러올까요?\n하루결 백업이면 지금 데이터를 그 내용으로 바꾸고, 다른 플래너(예: ChatGPT 버전)의 파일이면 그 할 일을 지금 목록에 더해요.', 'Import this backup file?\nA Harugyeol backup replaces your current data; a file from another planner (e.g. the ChatGPT version) adds its tasks to your list.'))) return;
                try {
                  const n = importJSON(await f.text());
                  toast(tr(`할 일 ${n}개를 불러왔어요`, `Imported ${n} tasks`), { kind: 'ok', action: { label: tr('되돌리기', 'Undo'), run: () => undo() } });
                } catch (err) {
                  toast((err as Error).message || tr('파일을 읽지 못했어요', "Couldn't read the file"), { kind: 'warn' });
                }
              }}
            />
          </label>
        </div>
        <h4>{tr('자동 백업 (하루에 한 번, 최근 7일)', 'Automatic backups (daily, last 7 days)')}</h4>
        <ul className="history">
          {backups.map((b) => (
            <li key={b.key}>
              <span>🗂️</span>
              <span className="grow">{b.key}</span>
              <span className="muted small">{tr(`할 일 ${b.tasks}개`, `${b.tasks} tasks`)}</span>
              <button
                className="btn sm"
                onClick={async () => {
                  if (!confirm(tr(`${b.key} 백업으로 되돌릴까요?`, `Restore the ${b.key} backup?`))) return;
                  await restoreBackup(b.key);
                  toast(tr('복원했어요', 'Restored'), { kind: 'ok', action: { label: tr('되돌리기', 'Undo'), run: () => undo() } });
                }}
              >
                {tr('복원', 'Restore')}
              </button>
            </li>
          ))}
        </ul>
        <p className="muted small">{tr('데이터는 이 브라우저 안(IndexedDB)에 저장되고, 로그인하면 계정에도 저장돼 다른 기기와 맞춰져요.', 'Data is stored in this browser (IndexedDB). When signed in it is also saved to your account and synced with your other devices.')}</p>
        <button
          className="btn danger sm"
          onClick={() => {
            if (confirm(tr('모든 할 일과 설정을 처음 상태로 지울까요? (되돌리기 가능)', 'Reset all tasks and settings? (You can undo)'))) {
              resetAll();
              toast(tr('처음 상태로 돌렸어요', 'Reset done'), { action: { label: tr('되돌리기', 'Undo'), run: () => undo() } });
            }
          }}
        >
          {tr('모두 지우기', 'Reset everything')}
        </button>
      </div>

      <div className="card">
        <h3>{tr('단축키', 'Keyboard shortcuts')}</h3>
        <Shortcuts />
      </div>
    </div>
  );
}

export function Shortcuts() {
  const cal = tr('캘린더', 'Calendar');
  const rows: [string, string][] = [
    [tr('N  또는  /', 'N  or  /'), tr('새 할 일 입력', 'New task')],
    ['Alt + 1 ~ 7', tr('화면 이동 (오늘 · 전체 할 일 · 캘린더 · 집중 타이머 · 진행 상황 · 위젯 · 설정)', 'Switch screen (Today · All tasks · Calendar · Focus · Progress · Widgets · Settings)')],
    ['Ctrl + Z', tr('되돌리기', 'Undo')],
    [tr('Space (할 일 위에서)', 'Space (on a task)'), tr('완료', 'Complete')],
    [tr('Enter (할 일 위에서)', 'Enter (on a task)'), tr('자세히 보기', 'Open details')],
    ['Esc', tr('창 닫기', 'Close window')],
    [`${cal}: ← → ↑ ↓`, tr('날짜 이동', 'Move date')],
    [`${cal}: [ ]  /  PageUp PageDown`, tr('이전 · 다음 기간', 'Previous · next period')],
    [`${cal}: T`, tr('오늘로', 'Go to today')],
    [`${cal}: 1 · 2 · 3`, tr('주간 목록 · 3일 · 월', 'Week list · 3 days · Month')],
    [`${cal}: Enter`, tr('선택한 날에 할 일 추가', 'Add a task on the selected day')],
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
