/**
 * 동기화 서버 연결 (Supabase, creativetodo·Clearday 와 같은 로그인 계정).
 * 로그인하지 않으면 Supabase 코드를 불러오지 않고 아무것도 보내지 않는다.
 */
import type { RealtimeChannel, SupabaseClient } from '@supabase/supabase-js';
import { useSyncExternalStore } from 'react';
import { locale, tr } from '../i18n';
import { applyRemote, DEFAULT_SETTINGS, getData, setChangeListener } from '../store';
import { countRecords, emptyMeta, SyncEngine, type Meta, type Remote } from './engine';
import { countServerRecords, makeRemote } from './remote';

const SUPABASE_URL = 'https://xgspdamwrpsywpyngbqe.supabase.co';
/** 공개(publishable) 키: 브라우저에 들어가도 되는 키. 데이터는 서버의 행 보안 규칙이 지킨다. */
const SUPABASE_KEY = 'sb_publishable_kwZ-sNjjN6BgswWYZLTACg_JP15GCdf';
const AUTH_KEY = 'harugyeol-auth';
const META_KEY = 'harugyeol:sync';

export type SyncStatus = 'off' | 'connecting' | 'syncing' | 'ok' | 'offline' | 'error';
export interface SyncState {
  status: SyncStatus;
  email: string | null;
  lastSync: number | null;
  pending: number;
  error: string | null;
  /** 처음 로그인: 서버와 이 기기 모두 데이터가 있어 어떻게 할지 물어야 한다 */
  choice: null | { serverCount: number; localCount: number };
}

let st: SyncState = { status: 'off', email: null, lastSync: null, pending: 0, error: null, choice: null };
const subs = new Set<() => void>();
function set(p: Partial<SyncState>) {
  st = { ...st, ...p };
  subs.forEach((l) => l());
}
export function useSync(): SyncState {
  return useSyncExternalStore(
    (l) => {
      subs.add(l);
      return () => subs.delete(l);
    },
    () => st,
  );
}

function loadMeta(): Meta | null {
  try {
    const raw = localStorage.getItem(META_KEY);
    return raw ? { ...emptyMeta(), ...JSON.parse(raw) } : null;
  } catch {
    return null;
  }
}
function saveMeta(m: Meta) {
  localStorage.setItem(META_KEY, JSON.stringify(m));
}

let sb: SupabaseClient | null = null;
let engine: SyncEngine | null = null;
let remote: Remote | null = null;
let channel: RealtimeChannel | null = null;
let timers: number[] = [];
let pushTimer: number | undefined;
let pullTimer: number | undefined;
let queue: Promise<unknown> = Promise.resolve();

async function client(): Promise<SupabaseClient> {
  if (sb) return sb;
  const { createClient } = await import('@supabase/supabase-js');
  sb = createClient(SUPABASE_URL, SUPABASE_KEY, {
    auth: { storageKey: AUTH_KEY, persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
  });
  return sb;
}


function describe(e: unknown): { offline: boolean; text: string } {
  const msg = String((e as { message?: string })?.message ?? e);
  const offline = !navigator.onLine || /fetch|network|Failed to fetch|NetworkError|Load failed/i.test(msg);
  if (offline) return { offline, text: tr('서버에 연결할 수 없어요. 연결되면 다시 맞춥니다.', "Can't reach the server. We'll sync again once you're back online.") };
  if (/invalid login credentials/i.test(msg)) return { offline, text: tr('이메일 또는 비밀번호가 맞지 않아요.', 'Wrong email or password.') };
  if (/email not confirmed/i.test(msg)) return { offline, text: tr('이메일 확인이 아직 안 됐어요. 받은 메일의 확인 링크를 누른 뒤 다시 로그인하세요.', "Your email isn't confirmed yet. Click the link in the email we sent, then sign in again.") };
  if (/already registered|already exists/i.test(msg)) return { offline, text: tr('이미 있는 계정이에요. 로그인하세요.', 'That account already exists. Please sign in.') };
  if (/password should be|weak/i.test(msg)) return { offline, text: tr('비밀번호가 너무 짧거나 약해요 (8자 이상).', 'Password is too short or weak (8+ characters).') };
  if (/rate limit|too many/i.test(msg)) return { offline, text: tr('요청이 너무 많아요. 잠시 뒤 다시 해 주세요.', 'Too many requests. Please try again shortly.') };
  if (/JWT|not signed in|42501/i.test(msg)) return { offline, text: tr('로그인이 만료됐어요. 다시 로그인하세요.', 'Your session expired. Please sign in again.') };
  return { offline, text: msg };
}

/** 동기화 작업은 한 번에 하나씩 */
function run<T>(task: () => Promise<T>): Promise<T | undefined> {
  const p = queue.then(task).catch((e) => {
    const d = describe(e);
    set({ status: d.offline ? 'offline' : 'error', error: d.text });
    return undefined;
  });
  queue = p;
  return p;
}

export function syncNow() {
  if (!engine || !remote) return Promise.resolve();
  const e = engine;
  const r = remote;
  return run(async () => {
    set({ status: 'syncing' });
    await e.sync(r);
    set({ status: 'ok', lastSync: Date.now(), pending: e.pending, error: null });
  });
}

function schedulePush() {
  window.clearTimeout(pushTimer);
  pushTimer = window.setTimeout(() => {
    if (!engine || !remote || !engine.pending) return;
    const e = engine;
    const r = remote;
    run(async () => {
      set({ status: 'syncing' });
      await e.push(r);
      set({ status: 'ok', lastSync: Date.now(), pending: e.pending, error: null });
    });
  }, 800);
}

function schedulePull() {
  window.clearTimeout(pullTimer);
  pullTimer = window.setTimeout(() => {
    if (!engine || !remote) return;
    const e = engine;
    const r = remote;
    run(async () => {
      await e.pull(r);
      set({ status: 'ok', lastSync: Date.now(), pending: e.pending, error: null });
    });
  }, 300);
}

/** 로그인한 계정으로 엔진을 붙인다 (인터넷 없이도 변경 표시는 바로 시작한다) */
function attachEngine(meta: Meta) {
  engine = new SyncEngine({ get: getData, applyRemote }, meta, saveMeta, DEFAULT_SETTINGS);
  setChangeListener((next, isRemote) => {
    if (!engine) return;
    if (isRemote) {
      // 다른 탭이 바꿨으면 그 탭의 표시도 읽어 온다
      const m = loadMeta();
      if (m && m.userId === engine.meta.userId) engine.meta = m;
      engine.noteRemote(next);
    } else if (engine.noteLocal(next)) {
      set({ pending: engine.pending });
      schedulePush();
    }
  });
  set({ pending: engine.pending });
}

let stopExtra = () => {};
function startLoops(c: SupabaseClient, userId: string) {
  stopLoops();
  channel = c
    .channel(`harugyeol-${userId}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'harugyeol_records', filter: `user_id=eq.${userId}` }, () => schedulePull())
    .subscribe();
  const onVisible = () => document.visibilityState === 'visible' && syncNow();
  const onOnline = () => syncNow();
  document.addEventListener('visibilitychange', onVisible);
  window.addEventListener('online', onOnline);
  timers.push(window.setInterval(() => syncNow(), 60000));
  stopExtra = () => {
    document.removeEventListener('visibilitychange', onVisible);
    window.removeEventListener('online', onOnline);
  };
}
function stopLoops() {
  timers.forEach((t) => window.clearInterval(t));
  timers = [];
  stopExtra();
  stopExtra = () => {};
  if (channel && sb) sb.removeChannel(channel);
  channel = null;
}

/** 앱을 열 때: 전에 로그인했으면 이어서 동기화한다 */
export async function initSync() {
  const meta = loadMeta();
  if (!meta?.userId || !localStorage.getItem(AUTH_KEY)) return;
  attachEngine(meta);
  set({ status: 'connecting' });
  try {
    const c = await client();
    const { data } = await c.auth.getSession();
    const user = data.session?.user;
    if (!user || user.id !== meta.userId) {
      set({ status: 'error', error: tr('로그인이 만료됐어요. 다시 로그인하세요.', 'Your session expired. Please sign in again.'), email: user?.email ?? null });
      return;
    }
    remote = makeRemote(c);
    set({ email: user.email ?? null });
    startLoops(c, user.id);
    await syncNow();
  } catch (e) {
    const d = describe(e);
    set({ status: d.offline ? 'offline' : 'error', error: d.text });
  }
}

async function afterSignIn(c: SupabaseClient, userId: string, email: string | null) {
  const old = loadMeta();
  const meta = old && old.userId === userId ? old : emptyMeta(userId);
  saveMeta(meta);
  attachEngine(meta);
  remote = makeRemote(c);
  set({ email, error: null, status: 'syncing' });
  if (old && old.userId === userId && old.lastSeq > 0) {
    startLoops(c, userId);
    await syncNow();
    return;
  }
  // 처음 이 계정으로 맞추는 기기
  const serverCount = await countServerRecords(c);
  const localCount = countRecords(getData());
  if (serverCount === 0) {
    engine!.markAllDirty();
    startLoops(c, userId);
    await syncNow();
  } else if (localCount === 0) {
    await finishChoice('server');
  } else {
    set({ status: 'ok', choice: { serverCount, localCount } });
  }
}

/** 처음 로그인할 때 고른 방법: 서버 데이터로 바꾸기 / 이 기기 데이터와 합치기 */
export async function finishChoice(mode: 'server' | 'merge') {
  if (!engine || !remote || !sb) return;
  const e = engine;
  const r = remote;
  const c = sb;
  set({ choice: null });
  await run(async () => {
    set({ status: 'syncing' });
    if (mode === 'server') {
      await e.replaceFromServer(r);
      await e.push(r);
    } else {
      e.markAllDirty();
      await e.sync(r);
    }
    set({ status: 'ok', lastSync: Date.now(), pending: e.pending, error: null });
  });
  const { data } = await c.auth.getSession();
  if (data.session?.user) startLoops(c, data.session.user.id);
}

export async function signIn(email: string, password: string): Promise<string | null> {
  set({ status: 'connecting', error: null });
  try {
    const c = await client();
    const { data, error } = await c.auth.signInWithPassword({ email: email.trim(), password });
    if (error) throw error;
    await afterSignIn(c, data.user.id, data.user.email ?? null);
    return null;
  } catch (e) {
    const d = describe(e);
    set({ status: engine ? (d.offline ? 'offline' : 'error') : 'off', error: d.text });
    return d.text;
  }
}

export async function signUp(email: string, password: string): Promise<string | null> {
  if (password.length < 8) return tr('비밀번호는 8자 이상으로 해 주세요.', 'Use a password of at least 8 characters.');
  set({ status: 'connecting', error: null });
  try {
    const c = await client();
    const { data, error } = await c.auth.signUp({ email: email.trim(), password });
    if (error) throw error;
    if (data.session && data.user) {
      await afterSignIn(c, data.user.id, data.user.email ?? null);
      return null;
    }
    set({ status: 'off' });
    return tr('확인 메일을 보냈어요. 메일의 확인 링크를 누른 뒤 여기서 로그인하세요.', 'We sent a confirmation email. Click its link, then sign in here.');
  } catch (e) {
    const d = describe(e);
    set({ status: 'off', error: d.text });
    return d.text;
  }
}

/** 로그아웃: 이 기기의 데이터는 그대로 두고 동기화만 멈춘다 */
export async function signOut() {
  stopLoops();
  setChangeListener(null);
  engine = null;
  remote = null;
  localStorage.removeItem(META_KEY);
  try {
    await sb?.auth.signOut({ scope: 'local' });
  } catch {
    // 인터넷이 없어도 이 기기에서는 로그아웃한다
  }
  localStorage.removeItem(AUTH_KEY);
  set({ status: 'off', email: null, lastSync: null, pending: 0, error: null, choice: null });
}

// 닫기 전에 아직 안 보낸 변경을 보내 본다
if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', () => {
    if (engine?.pending) schedulePush();
  });
}

export function lastSyncLabel(ts: number | null): string {
  if (!ts) return tr('아직 안 함', 'not yet');
  const s = Math.round((Date.now() - ts) / 1000);
  if (s < 10) return tr('방금', 'just now');
  if (s < 60) return tr(`${s}초 전`, `${s}s ago`);
  if (s < 3600) return tr(`${Math.round(s / 60)}분 전`, `${Math.round(s / 60)} min ago`);
  return new Date(ts).toLocaleString(locale(), { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}
