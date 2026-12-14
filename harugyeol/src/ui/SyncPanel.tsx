/** 계정·동기화: 처음 여는 로그인 화면, 계정 창, 설정 화면의 카드, 처음 로그인할 때 묻는 창, 상태 표시 */
import { useState, type FormEvent } from 'react';
import { useSaveStatus } from '../store';
import { finishChoice, lastSyncLabel, signIn, signOut, signUp, syncNow, useSync } from '../sync/client';
import { Icon, Modal, toast } from './common';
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
      toast('로그인했어요. 이제 다른 기기와 맞춰져요', { kind: 'ok' });
      onDone?.();
    }
  };

  return (
    <form className="auth-form" onSubmit={submit}>
      <div className="seg auth-tabs" role="tablist">
        <button type="button" role="tab" aria-selected={mode === 'in'} className={mode === 'in' ? 'on' : ''} onClick={() => setMode('in')}>
          로그인
        </button>
        <button type="button" role="tab" aria-selected={mode === 'up'} className={mode === 'up' ? 'on' : ''} onClick={() => setMode('up')}>
          새 계정 만들기
        </button>
      </div>
      <label className="field">
        <span>이메일</span>
        <input type="email" autoComplete="username" placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} required />
      </label>
      <label className="field">
        <span>비밀번호</span>
        <input type="password" autoComplete={mode === 'in' ? 'current-password' : 'new-password'} placeholder="8자 이상" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={mode === 'up' ? 8 : undefined} />
      </label>
      <button className="btn primary big" type="submit" disabled={busy}>
        {busy ? '연결 중…' : mode === 'in' ? '로그인' : '계정 만들고 시작하기'}
      </button>
      {(msg || s.error) && <p className="sync-msg">{msg || s.error}</p>}
      <p className="muted small">하루·Clearday·creativetodo 에서 쓰던 계정이 있으면 그대로 로그인하면 돼요.</p>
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
            <h1>하루결</h1>
            <p className="muted">할 일 · 하루 계획 · 집중 타이머</p>
          </div>
        </div>
        <ul className="gate-points">
          <li>☁️ 로그인하면 휴대폰, 회사 PC, 다른 브라우저 어디서 열어도 같은 할 일이 보여요.</li>
          <li>📴 인터넷이 끊겨도 쓰고, 연결되면 알아서 맞춰요.</li>
        </ul>
        <AuthForm />
        <button
          className="link gate-skip"
          onClick={() => {
            localStorage.setItem(GUEST_KEY, '1');
            setSkip(true);
          }}
        >
          로그인 없이 이 기기에서만 쓰기 →
        </button>
      </div>
    </div>
  );
}

/** 옆 막대 아래의 계정 버튼에서 여는 창 */
export function AccountModal({ onClose }: { onClose: () => void }) {
  return (
    <Modal onClose={onClose} label="계정 · 동기화">
      <div className="pad">
        <div className="row between" style={{ marginBottom: 12 }}>
          <h2>계정 · 동기화</h2>
          <button className="icon-btn" onClick={onClose} aria-label="닫기">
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
        {!bare && <h3>계정 · 동기화</h3>}
        <p className="muted small">지금은 이 기기에만 저장돼요. 로그인하면 다른 기기·다른 브라우저에서도 같은 할 일을 볼 수 있어요.</p>
        <AuthForm onDone={onDone} />
      </div>
    );
  }

  const state =
    s.status === 'syncing' || s.status === 'connecting'
      ? '맞추는 중…'
      : s.status === 'offline'
        ? '오프라인 — 연결되면 다시 맞춰요'
        : s.status === 'error'
          ? '문제가 생겼어요'
          : `맞춰짐 ✓ (${lastSyncLabel(s.lastSync)})`;
  return (
    <div className={wrap}>
      {!bare && <h3>계정 · 동기화</h3>}
      <p className="field inline">
        <span>계정</span>
        <b>{s.email}</b>
      </p>
      <p className="field inline">
        <span>상태</span>
        <b className={s.status === 'error' ? 'bad' : s.status === 'offline' ? '' : 'ok'}>
          {state}
          {s.pending > 0 && s.status !== 'syncing' ? ` · 보낼 변경 ${s.pending}개` : ''}
        </b>
      </p>
      {s.error && <p className="sync-msg">{s.error}</p>}
      <div className="row gap wrap">
        <button className="btn" onClick={() => syncNow()}>
          🔄 지금 맞추기
        </button>
        <button
          className="btn"
          onClick={async () => {
            if (!confirm('로그아웃할까요? 이 기기의 할 일은 그대로 남고, 다른 기기와 맞추는 것만 멈춰요.')) return;
            await signOut();
            localStorage.setItem(GUEST_KEY, '1');
            toast('로그아웃했어요');
            onDone?.();
          }}
        >
          로그아웃
        </button>
      </div>
      <p className="muted small">할 일, 카테고리, 템플릿, 집중 기록, 설정이 맞춰져요. 같은 항목을 두 기기에서 고치면 나중에 고친 쪽이 남아요.</p>
    </div>
  );
}

/** 처음 로그인한 기기에 이미 데이터가 있고 서버에도 있을 때 */
export function SyncChoice() {
  const s = useSync();
  if (!s.choice) return null;
  const { serverCount, localCount } = s.choice;
  return (
    <Modal label="동기화 방법 고르기" onClose={() => {}}>
      <div className="sync-choice">
        <h3>이 기기의 할 일을 어떻게 할까요?</h3>
        <p>
          계정에는 이미 항목이 <b>{serverCount}개</b> 있고, 이 기기에도 <b>{localCount}개</b> 있어요.
        </p>
        <div className="sync-choice-btns">
          <button className="btn primary" onClick={() => finishChoice('server')}>
            계정 데이터로 바꾸기 (권장)
            <small className="block muted">이 기기에 있던 것은 지워져요. 처음 써 보는 기기라면 이걸 고르세요.</small>
          </button>
          <button className="btn" onClick={() => finishChoice('merge')}>
            합치기
            <small className="block muted">두 쪽 할 일을 모두 남겨요. 기본으로 들어 있던 예시 할 일도 같이 올라가요.</small>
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
    label = s.status === 'error' ? '동기화 문제' : s.status === 'offline' ? '오프라인' : s.status === 'syncing' || s.status === 'connecting' ? '맞추는 중…' : '동기화됨';
  } else {
    cls = save.state === 'error' ? 'error' : 'local';
    label = save.state === 'error' ? '저장 실패' : '이 기기에만 저장';
  }
  return (
    <button className={'sync-pill ' + cls} onClick={onClick} title={s.email ? `${s.email} · ${lastSyncLabel(s.lastSync)}` : '로그인하면 다른 기기와 맞춰져요'}>
      <Icon name="cloud" size={16} />
      {label}
    </button>
  );
}
