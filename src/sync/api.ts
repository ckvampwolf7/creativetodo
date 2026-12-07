/**
 * 동기화 서버 (Supabase). 동기화를 켤 때만 불러온다 — 켜기 전에는 이 모듈과 Supabase 코드가 로드되지 않고 아무것도 보내지 않는다 (명세 6.1, S9).
 * 앱에는 공개 키만 들어 있다. 계정 삭제 같은 관리자 작업은 서버 함수가 한다 (명세 6.4).
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { AuthStorage, PullResult, SyncApi, SyncUser } from './apiTypes';
import { SUPABASE_KEY, SUPABASE_URL, SyncError } from './apiTypes';

export * from './apiTypes';

function mapError(e: unknown): SyncError {
  if (e instanceof SyncError) return e;
  const err = e as { code?: string; status?: number; message?: string; name?: string };
  const msg = String(err?.message ?? e);
  const code = err?.code ?? '';
  if (err?.name === 'AuthRetryableFetchError' || /fetch|network|Failed to fetch|NetworkError|Load failed/i.test(msg)) return new SyncError('network', msg);
  if (code === 'invalid_credentials' || /invalid login credentials/i.test(msg)) return new SyncError('invalid_credentials', msg);
  if (code === 'email_not_confirmed') return new SyncError('email_not_confirmed', msg);
  if (code === 'user_already_exists' || code === 'email_exists') return new SyncError('user_exists', msg);
  if (code === 'otp_expired' || code === 'otp_disabled' || /token has expired|invalid/i.test(msg)) {
    if (/otp|token/i.test(code + msg)) return new SyncError('bad_code', msg);
  }
  if (code === 'weak_password') return new SyncError('weak_password', msg);
  if (code === 'over_email_send_rate_limit' || code === 'over_request_rate_limit' || err?.status === 429) return new SyncError('rate_limit', msg);
  // 28000: 계정이 삭제됨 (토큰은 아직 유효) — 엔진이 계정 상태를 다시 확인한다
  if (err?.status === 401 || code === 'PGRST301' || code === '42501' || code === '28000' || /JWT|not signed in/i.test(msg)) return new SyncError('auth', msg);
  return new SyncError('other', msg);
}

function toUser(u: { id: string; email?: string } | null | undefined): SyncUser | null {
  return u ? { id: u.id, email: u.email ?? '' } : null;
}

/**
 * storage: 로그인 세션 저장소 (없으면 웹 localStorage).
 * ephemeral: 세션을 저장하지 않는다 (계정 삭제 웹 페이지 — 이 기기의 동기화 로그인과 섞이지 않게).
 */
export async function createSyncApi(storage?: AuthStorage, opts: { ephemeral?: boolean } = {}): Promise<SyncApi> {
  const { createClient } = await import('@supabase/supabase-js');
  const sb: SupabaseClient = createClient(SUPABASE_URL, SUPABASE_KEY, {
    auth: opts.ephemeral
      ? { storageKey: 'creativetodo-auth-once', persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
      : { storageKey: 'creativetodo-auth', persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storage },
  });

  // Supabase 응답 { data, error } 에서 오류면 던진다
  const need = <R extends { data: unknown; error: unknown }>(r: R): R['data'] => {
    if (r.error) throw mapError(r.error);
    return r.data;
  };

  return {
    async currentUser() {
      const { data } = await sb.auth.getSession();
      return toUser(data.session?.user);
    },

    async checkUser() {
      const { data: s } = await sb.auth.getSession();
      if (!s.session) return 'signedOut';
      const { data, error } = await sb.auth.getUser();
      if (!error && data.user) return 'ok';
      const e = error as { code?: string; status?: number; message?: string } | null;
      if (e?.code === 'user_not_found' || /does not exist/i.test(e?.message ?? '')) return 'deleted';
      if (mapError(error).code === 'network') throw new SyncError('network');
      return 'signedOut';
    },

    async signIn(email, password) {
      try {
        const d = need(await sb.auth.signInWithPassword({ email, password }));
        if (!d.user) throw new SyncError('invalid_credentials');
        return toUser(d.user)!;
      } catch (e) {
        throw mapError(e);
      }
    },

    async signUp(email, password) {
      try {
        const d = need(await sb.auth.signUp({ email, password }));
        // 이미 가입된 주소면 빈 identities 를 돌려준다 (주소 노출 방지). 코드 입력 화면은 그대로 보여 준다.
        return d.session ? toUser(d.user) : null;
      } catch (e) {
        throw mapError(e);
      }
    },

    async verifySignup(email, code) {
      try {
        const d = need(await sb.auth.verifyOtp({ email, token: code.trim(), type: 'signup' }));
        if (!d.user) throw new SyncError('bad_code');
        return toUser(d.user)!;
      } catch (e) {
        throw mapError(e);
      }
    },

    async sendReset(email) {
      try {
        need(await sb.auth.resetPasswordForEmail(email));
      } catch (e) {
        throw mapError(e);
      }
    },

    async verifyReset(email, code, newPassword) {
      try {
        const d = need(await sb.auth.verifyOtp({ email, token: code.trim(), type: 'recovery' }));
        need(await sb.auth.updateUser({ password: newPassword }));
        return toUser(d.user)!;
      } catch (e) {
        throw mapError(e);
      }
    },

    async signOut() {
      await sb.auth.signOut({ scope: 'local' }).catch(() => undefined);
    },

    async deleteAccount() {
      try {
        const { error } = await sb.functions.invoke('delete-account', { method: 'POST' });
        if (error) throw error;
      } catch (e) {
        throw mapError(e);
      }
      await sb.auth.signOut({ scope: 'local' }).catch(() => undefined);
    },

    async push(device, txs) {
      try {
        const d = need(await sb.rpc('push_txs', { p_device: device, p_txs: txs })) as { head: number; now: number };
        return { head: Number(d.head), now: Number(d.now) };
      } catch (e) {
        throw mapError(e);
      }
    },

    async pull(since, limit) {
      try {
        const d = need(await sb.rpc('pull_txs', { p_since: since, p_limit: limit })) as PullResult;
        return { now: Number(d.now), head: Number(d.head), txs: d.txs.map((t) => ({ ...t, seq: Number(t.seq) })) };
      } catch (e) {
        throw mapError(e);
      }
    },

    subscribe(userId, onInsert, onStatus) {
      const ch = sb
        .channel(`sync-${userId}`)
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'sync_tx', filter: `user_id=eq.${userId}` }, () => onInsert())
        .subscribe((status) => onStatus(status === 'SUBSCRIBED'));
      return () => {
        onStatus(false);
        void sb.removeChannel(ch);
      };
    },
  };
}
