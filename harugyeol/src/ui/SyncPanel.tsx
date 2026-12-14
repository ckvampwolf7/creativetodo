/** 계정·동기화: 처음 여는 로그인 화면, 계정 창, 설정 화면의 카드, 처음 로그인할 때 묻는 창, 상태 표시 */
import { useState, type FormEvent } from 'react';
import { useSaveStatus } from '../store';
import { finishChoice, lastSyncLabel, signIn, signOut, signUp, syncNow, useSync } from '../sync/client';
import { Icon, Modal, toast } from './common';
import { getLang, setLang, tr } from '../i18n';
import { useNow } from './hooks';

const GUEST_KEY = 'harugyeol.guest';
export const isGuest = () => localStorage.getItem(GUEST_KEY) === '1';

/** 이메일·비밀번호로 로그인하거나 새 계정을 만드는 양식 */
export function AuthForm({ onDone }: { onDone?: () => void }) {
  const s = useSync();
  const [mode, setMode] = useState<'in' | 'up'>('in');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    if (busy || !email.trim() || !password) return;
    setBusy(true);
    setMsg(null);
    const res = await (mode === 'in' ? signIn : signUp)(email, password);
    setBusy(false);
    setMsg(res);
    if (!res) {
      setPassword('');
      localStorage.removeItem(GUEST_KEY);
      toast(tr('로그인했어요. 이제 다른 기기와 맞춰져요', 'Signed in. Your devices will now stay in sync'), { kind: 'ok' });
      onDone?.();
    }
  };

  return (
    <form className="auth-form" onSubmit={submit}>
      <div className="seg auth-tabs" role="tablist">
        <button type="button" role="tab" aria-selected={mode === 'in'} className={mode === 'in' ? 'on' : ''} onClick={() => setMode('in')}>
          {tr('로그인', 'Sign in')}
        </button>
        <button type="button" role="tab" aria-selected={mode === 'up'} className={mode === 'up' ? 'on' : ''} onClick={() => setMode('up')}>
          {tr('새 계정 만들기', 'Create account')}
        </button>
      </div>
      <label className="field">
        <span>{tr('이메일', 'Email')}</span>
        <input type="email" autoComplete="username" placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} required />
      </label>
      <label className="field">
        <span>{tr('비밀번호', 'Password')}</span>
        <input type="password" autoComplete={mode === 'in' ? 'current-password' : 'new-password'} placeholder={tr('8자 이상', 'At least 8 characters')} value={password} onChange={(e) => setPassword(e.target.value)} required minLength={mode === 'up' ? 8 : undefined} />
      </label>
      <button className="btn primary big" type="submit" disabled={busy}>
        {busy ? tr('연결 중…', 'Connecting…') : mode === 'in' ? tr('로그인', 'Sign in') : tr('계정 만들고 시작하기', 'Create account and start')}
      </button>
      {(msg || s.error) && <p className="sync-msg">{msg || s.error}</p>}
      <p className="muted small">{tr('하루·Clearday·creativetodo 에서 쓰던 계정이 있으면 그대로 로그인하면 돼요.', 'Already have a Haru, Clearday or creativetodo account? Just sign in with it.')}</p>
    </form>
  );
}

/** 처음 열었을 때: 로그인하거나, 로그인 없이 이 기기에서만 쓰기 */
export function LoginGate() {
  const s = useSync();
  const [skip, setSkip] = useState(isGuest);
  if (skip || s.email || s.status !== 'off') return null;
  return (
    <div className="gate">
      <div className="gate-card">
        <div className="gate-brand">
          <span className="logo big">
            <Icon name="check" size={24} />
          </span>
          <div>
            <h1>{tr('하루결', 'Harugyeol')}</h1>
            <p className="muted">{tr('할 일 · 하루 계획 · 집중 타이머', 'Tasks · daily planner · focus timer')}</p>
          </div>
          <LangPicker />
        </div>
        <ul className="gate-points">
          <li>☁️ {tr('로그인하면 휴대폰, 회사 PC, 다른 브라우저 어디서 열어도 같은 할 일이 보여요.', 'Sign in to see the same tasks on your phone, work PC or any other browser.')}</li>
          <li>📴 {tr('인터넷이 끊겨도 쓰고, 연결되면 알아서 맞춰요.', 'Works offline and syncs automatically when you reconnect.')}</li>
        </ul>
        <AuthForm />
        <button
          className="link gate-skip"
          onClick={() => {
            localStorage.setItem(GUEST_KEY, '1');
            setSkip(true);
          }}
        >
          {tr('로그인 없이 이 기기에서만 쓰기 →', 'Use on this device without signing in →')}
        </button>
      </div>
    </div>
  );
}

/** 옆 막대 아래의 계정 버튼에서 여는 창 */
export function AccountModal({ onClose }: { onClose: () => void }) {
  return (
    <Modal onClose={onClose} label={tr('계정 · 동기화', 'Account & sync')}>
      <div className="pad">
        <div className="row between" style={{ marginBottom: 12 }}>
          <h2>{tr('계정 · 동기화', 'Account & sync')}</h2>
          <button className="icon-btn" onClick={onClose} aria-label={tr('닫기', 'Close')}>
            <Icon name="x" />
          </button>
        </div>
        <SyncCard bare onDone={onClose} />
      </div>
    </Modal>
  );
}

export function SyncCard({ bare, onDone }: { bare?: boolean; onDone?: () => void }) {
  const s = useSync();
  useNow(15000);
  const wrap = bare ? 'sync-body' : 'card';

  if (!s.email) {
    return (
      <div className={wrap}>
        {!bare && <h3>{tr('계정 · 동기화', 'Account & sync')}</h3>}
        <p className="muted small">{tr('지금은 이 기기에만 저장돼요. 로그인하면 다른 기기·다른 브라우저에서도 같은 할 일을 볼 수 있어요.', 'Right now everything is saved on this device only. Sign in to see the same tasks on other devices and browsers.')}</p>
        <AuthForm onDone={onDone} />
      </div>
    );
  }

  const state =
    s.status === 'syncing' || s.status === 'connecting'
      ? tr('맞추는 중…', 'Syncing…')
      : s.status === 'offline'
        ? tr('오프라인 — 연결되면 다시 맞춰요', 'Offline — will sync when reconnected')
        : s.status === 'error'
          ? tr('문제가 생겼어요', 'Something went wrong')
          : `${tr('맞춰짐', 'Synced')} ✓ (${lastSyncLabel(s.lastSync)})`;
  return (
    <div className={wrap}>
      {!bare && <h3>{tr('계정 · 동기화', 'Account & sync')}</h3>}
      <p className="field inline">
        <span>{tr('계정', 'Account')}</span>
        <b>{s.email}</b>
      </p>
      <p className="field inline">
        <span>{tr('상태', 'Status')}</span>
        <b className={s.status === 'error' ? 'bad' : s.status === 'offline' ? '' : 'ok'}>
          {state}
          {s.pending > 0 && s.status !== 'syncing' ? tr(` · 보낼 변경 ${s.pending}개`, ` · ${s.pending} changes to send`) : ''}
        </b>
      </p>
      {s.error && <p className="sync-msg">{s.error}</p>}
      <div className="row gap wrap">
        <button className="btn" onClick={() => syncNow()}>
          🔄 {tr('지금 맞추기', 'Sync now')}
        </button>
        <button
          className="btn"
          onClick={async () => {
            if (!confirm(tr('로그아웃할까요? 이 기기의 할 일은 그대로 남고, 다른 기기와 맞추는 것만 멈춰요.', 'Sign out? Tasks stay on this device; only syncing with other devices stops.'))) return;
            await signOut();
            localStorage.setItem(GUEST_KEY, '1');
            toast(tr('로그아웃했어요', 'Signed out'));
            onDone?.();
          }}
        >
          {tr('로그아웃', 'Sign out')}
        </button>
      </div>
      <p className="muted small">{tr('할 일, 카테고리, 템플릿, 집중 기록, 설정이 맞춰져요. 같은 항목을 두 기기에서 고치면 나중에 고친 쪽이 남아요.', 'Tasks, categories, templates, focus history and settings sync. If the same item is edited on two devices, the later edit wins.')}</p>
    </div>
  );
}

/** 처음 로그인한 기기에 이미 데이터가 있고 서버에도 있을 때 */
export function SyncChoice() {
  const s = useSync();
  if (!s.choice) return null;
  const { serverCount, localCount } = s.choice;
  return (
    <Modal label={tr('동기화 방법 고르기', 'Choose how to sync')} onClose={() => {}}>
      <div className="sync-choice">
        <h3>{tr('이 기기의 할 일을 어떻게 할까요?', 'What should happen to the tasks on this device?')}</h3>
        <p>
          {tr('계정에는 이미 항목이', 'Your account already has')} <b>{serverCount}</b>{tr('개 있고, 이 기기에도', ' items, and this device has')} <b>{localCount}</b>{tr('개 있어요.', '.')}
        </p>
        <div className="sync-choice-btns">
          <button className="btn primary" onClick={() => finishChoice('server')}>
            {tr('계정 데이터로 바꾸기 (권장)', 'Use account data (recommended)')}
            <small className="block muted">{tr('이 기기에 있던 것은 지워져요. 처음 써 보는 기기라면 이걸 고르세요.', "This device's items are replaced. Pick this on a new device.")}</small>
          </button>
          <button className="btn" onClick={() => finishChoice('merge')}>
            {tr('합치기', 'Merge')}
            <small className="block muted">{tr('두 쪽 할 일을 모두 남겨요. 기본으로 들어 있던 예시 할 일도 같이 올라가요.', 'Keep both sets of tasks. The built-in sample tasks are uploaded too.')}</small>
          </button>
        </div>
      </div>
    </Modal>
  );
}

/** 위 막대: 로그인했으면 동기화 상태, 아니면 이 기기 저장 상태 */
export function SyncPill({ onClick }: { onClick: () => void }) {
  const save = useSaveStatus();
  const s = useSync();
  let cls: string;
  let label: string;
  if (s.email) {
    cls = s.status === 'error' ? 'error' : s.status === 'offline' || s.status === 'syncing' || s.status === 'connecting' || s.pending ? 'saving' : 'saved';
    label = s.status === 'error' ? tr('동기화 문제', 'Sync problem') : s.status === 'offline' ? tr('오프라인', 'Offline') : s.status === 'syncing' || s.status === 'connecting' ? tr('맞추는 중…', 'Syncing…') : tr('동기화됨', 'Synced');
  } else {
    cls = save.state === 'error' ? 'error' : 'local';
    label = save.state === 'error' ? tr('저장 실패', 'Save failed') : tr('이 기기에만 저장', 'This device only');
  }
  return (
    <button className={'sync-pill ' + cls} onClick={onClick} title={s.email ? `${s.email} · ${lastSyncLabel(s.lastSync)}` : tr('로그인하면 다른 기기와 맞춰져요', 'Sign in to sync with other devices')}>
      <Icon name="cloud" size={16} />
      {label}
    </button>
  );
}

/** 한국어 · English 고르기 (로그인 화면과 설정에서 쓴다) */
export function LangPicker() {
  const cur = getLang();
  return (
    <div className="seg lang-pick" role="radiogroup" aria-label="Language / 언어">
      {(['ko', 'en'] as const).map((l) => (
        <button key={l} role="radio" aria-checked={cur === l} className={cur === l ? 'on' : ''} onClick={() => setLang(l)}>
          {l === 'ko' ? '한국어' : 'English'}
        </button>
      ))}
    </div>
  );
}
