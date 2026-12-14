/** 계정·동기화: 설정 화면의 카드, 처음 로그인할 때 묻는 창, 옆 막대의 상태 표시 */
import { useState, type FormEvent } from 'react';
import { useSaveStatus } from '../store';
import { finishChoice, lastSyncLabel, signIn, signOut, signUp, syncNow, useSync } from '../sync/client';
import { Modal, toast } from './common';
import { useNow } from './hooks';

export function SyncCard() {
  const s = useSync();
  useNow(15000);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const go = (fn: (e: string, p: string) => Promise<string | null>) => async (e?: FormEvent) => {
    e?.preventDefault();
    if (busy || !email.trim() || !password) return;
    setBusy(true);
    setMsg(null);
    const res = await fn(email, password);
    setBusy(false);
    setMsg(res);
    if (!res) {
      setPassword('');
      toast('로그인했어요. 이제 다른 기기와 맞춰져요', { kind: 'ok' });
    }
  };

  if (!s.email) {
    return (
      <div className="card">
        <h3>계정 · 동기화</h3>
        <p className="muted small">로그인하면 휴대폰·회사 PC 등 어디서 열어도 같은 할 일이 보여요. 로그인하지 않으면 이 기기에만 저장돼요. creativetodo·Clearday 계정이 있으면 그대로 쓰면 돼요.</p>
        <form className="sync-form" onSubmit={go(signIn)}>
          <input type="email" autoComplete="username" placeholder="이메일" value={email} onChange={(e) => setEmail(e.target.value)} required />
          <input type="password" autoComplete="current-password" placeholder="비밀번호 (8자 이상)" value={password} onChange={(e) => setPassword(e.target.value)} required />
          <div className="row gap wrap">
            <button className="btn primary" type="submit" disabled={busy}>
              {busy ? '연결 중…' : '로그인'}
            </button>
            <button className="btn" type="button" disabled={busy} onClick={() => go(signUp)()}>
              새 계정 만들기
            </button>
          </div>
        </form>
        {(msg || s.error) && <p className="sync-msg">{msg || s.error}</p>}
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
    <div className="card">
      <h3>계정 · 동기화</h3>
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
            toast('로그아웃했어요');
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

/** 옆 막대 아래: 로그인했으면 동기화 상태, 아니면 이 기기 저장 상태 */
export function SaveBadge() {
  const save = useSaveStatus();
  const s = useSync();
  if (s.email) {
    const cls = s.status === 'error' ? 'error' : s.status === 'offline' || s.status === 'syncing' || s.status === 'connecting' || s.pending ? 'saving' : 'saved';
    const label = s.status === 'error' ? '동기화 문제' : s.status === 'offline' ? '오프라인 (나중에 맞춤)' : s.status === 'syncing' || s.status === 'connecting' ? '맞추는 중…' : '모든 기기와 맞춰짐';
    return (
      <a href="#settings" className={'save-badge ' + cls} title={s.email}>
        <i /> {label}
      </a>
    );
  }
  const label = save.state === 'saved' ? '이 기기에 저장됨' : save.state === 'saving' ? '저장 중…' : save.state === 'error' ? '저장 실패' : '불러오는 중';
  return (
    <a href="#settings" className={'save-badge ' + save.state} title={save.at ? `마지막 저장 ${new Date(save.at).toLocaleTimeString('ko-KR')}` : ''}>
      <i /> {label}
    </a>
  );
}
