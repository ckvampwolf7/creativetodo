/** 동기화 서버와 주고받는 형식. 화면·엔진이 쓰며 Supabase 코드는 들어 있지 않다. */
import type { Op } from './model';

export const SUPABASE_URL = 'https://xgspdamwrpsywpyngbqe.supabase.co';
/** 공개(publishable) 키. 접근은 서버의 행 수준 보안이 막는다 */
export const SUPABASE_KEY = 'sb_publishable_kwZ-sNjjN6BgswWYZLTACg_JP15GCdf';

export interface SyncUser {
  id: string;
  email: string;
}

export interface PulledTx {
  seq: number;
  tx_id: string;
  device_id: string;
  ops: Op[];
}

export interface PullResult {
  now: number;
  head: number;
  txs: PulledTx[];
}

export type SyncErrorCode =
  | 'network'
  | 'auth'
  | 'invalid_credentials'
  | 'email_not_confirmed'
  | 'user_exists'
  | 'bad_code'
  | 'weak_password'
  | 'rate_limit'
  | 'other';

export class SyncError extends Error {
  constructor(
    readonly code: SyncErrorCode,
    message?: string,
  ) {
    super(message ?? code);
  }
}

/** 키 값 저장소 (Android 는 보안 저장소, 웹은 localStorage) */
export interface AuthStorage {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}

export interface SyncApi {
  /** 저장된 로그인 세션의 사용자 (네트워크 없이) */
  currentUser(): Promise<SyncUser | null>;
  /** 서버에 물어 계정 상태를 확인한다 */
  checkUser(): Promise<'ok' | 'deleted' | 'signedOut'>;
  signIn(email: string, password: string): Promise<SyncUser>;
  /** 가입: 확인 코드를 메일로 보낸다 */
  signUp(email: string, password: string): Promise<SyncUser | null>;
  verifySignup(email: string, code: string): Promise<SyncUser>;
  sendReset(email: string): Promise<void>;
  verifyReset(email: string, code: string, newPassword: string): Promise<SyncUser>;
  /** 이 기기에서만 로그아웃 */
  signOut(): Promise<void>;
  deleteAccount(): Promise<void>;
  push(device: string, txs: { tx_id: string; ops: Op[] }[]): Promise<{ head: number; now: number }>;
  pull(since: number, limit: number): Promise<PullResult>;
  /** 새 묶음 알림 구독 (Realtime). 반환값으로 구독을 끝낸다 */
  subscribe(userId: string, onInsert: () => void, onStatus: (live: boolean) => void): () => void;
}
