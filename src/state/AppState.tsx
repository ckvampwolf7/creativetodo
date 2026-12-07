import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { TRASH_RETENTION_DAYS } from '../config/app';
import { dateIn } from '../domain/dates';
import { applyTx, invertTx, isEmptyTx } from '../domain/db';
import { purgeTrash } from '../domain/rules';
import type { Db, Millis, Tx } from '../domain/types';
import { newId } from '../domain/ids';
import type { Store } from '../storage';
import { requestPersistence } from '../platform/persist';
import { savesTimedItem } from '../domain/notify';
import { askPermissionOnce, syncNotices } from '../platform/notifier';
import { t as tr } from '../i18n';

export interface Toast {
  id: string;
  message: string;
  /** 실행 취소할 수 있으면 원래 트랜잭션 정보 */
  undo?: { before: Db; tx: Tx; after?: () => void };
}

export interface AppApi {
  db: Db;
  today: string;
  store: Store;
  /** 규칙 함수로 트랜잭션을 만들고 바로 화면에 반영한 뒤 저장한다 */
  run: (make: (db: Db, now: Millis) => Tx | null | undefined, opts?: { toast?: string; undoable?: boolean; onUndo?: () => void }) => Tx | null;
  undo: (toastId: string) => void;
  toast: (message: string) => void;
  dismissToast: (id: string) => void;
  toasts: Toast[];
  saveError: boolean;
  retrySave: () => void;
  replaceAll: (db: Db) => Promise<void>;
  now: () => Millis;
}

const Ctx = createContext<AppApi | null>(null);

export function useApp(): AppApi {
  const v = useContext(Ctx);
  if (!v) throw new Error('AppProvider missing');
  return v;
}

const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('creativetodo') : null;

export function AppProvider({ store, initial, children }: { store: Store; initial: Db; children: ReactNode }) {
  const [db, setDb] = useState<Db>(initial);
  const dbRef = useRef(db);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [saveError, setSaveError] = useState(false);
  const queue = useRef<Tx[]>([]);
  const flushing = useRef(false);
  const persistAsked = useRef(false);
  const now = useCallback(() => Date.now(), []);
  const [today, setToday] = useState(() => dateIn(initial.settings.timeZone, Date.now()));
  const todayRef = useRef(today);
  todayRef.current = today;

  const setBoth = useCallback((next: Db) => {
    dbRef.current = next;
    setDb(next);
  }, []);

  /** 대기 중인 트랜잭션을 순서대로 저장한다. 실패하면 남겨 두고 재시도를 제공한다. */
  const flush = useCallback(async () => {
    if (flushing.current) return;
    flushing.current = true;
    try {
      while (queue.current.length > 0) {
        await store.commit(queue.current[0]);
        queue.current.shift();
      }
      setSaveError(false);
      channel?.postMessage('changed');
      if (!persistAsked.current) {
        persistAsked.current = true;
        void requestPersistence(false);
      }
    } catch (e) {
      console.error('save failed', e);
      setSaveError(true);
    } finally {
      flushing.current = false;
    }
  }, [store]);

  const pushToast = useCallback((t: Omit<Toast, 'id'>) => {
    const id = newId();
    setToasts((list) => [...list.slice(-2), { ...t, id }]);
    window.setTimeout(() => setToasts((list) => list.filter((x) => x.id !== id)), t.undo ? 8000 : 4000);
    return id;
  }, []);

  const run: AppApi['run'] = useCallback(
    (make, opts) => {
      const before = dbRef.current;
      const tx = make(before, Date.now());
      if (!tx || isEmptyTx(tx)) return null;
      const after = applyTx(before, tx);
      setBoth(after);
      queue.current.push(tx);
      void flush();
      // 처음으로 시각이 있는 일정을 만들 때 알림 권한을 묻는다 (거절해도 저장은 그대로)
      if (savesTimedItem(tx)) void askPermissionOnce().then(() => syncNotices(dbRef.current, todayRef.current));
      if (opts?.toast) pushToast({ message: opts.toast, undo: opts.undoable === false ? undefined : { before, tx, after: opts.onUndo } });
      return tx;
    },
    [flush, pushToast, setBoth],
  );

  const undo = useCallback(
    (toastId: string) => {
      const t = toasts.find((x) => x.id === toastId);
      setToasts((list) => list.filter((x) => x.id !== toastId));
      if (!t?.undo) return;
      const { before, tx, after } = t.undo;
      // 이 기기나 다른 탭·기기에서 관련 항목을 다시 수정했으면 실행 취소하지 않는다 (명세 5.5)
      const cur = dbRef.current;
      const touched =
        tx.puts.some((p) => (cur[p.entity] as Record<string, { rev: number }>)[p.record.id]?.rev !== p.record.rev) ||
        tx.removes.some((r) => !!(cur[r.entity] as Record<string, unknown>)[r.id]);
      if (touched) {
        pushToast({ message: tr('undo.stale') });
        return;
      }
      run((d, at) => invertTx(before, d, tx, at), { toast: undefined });
      after?.();
    },
    [toasts, run, pushToast],
  );

  const replaceAll = useCallback(
    async (next: Db) => {
      await store.replaceAll(next, newId(), Date.now());
      setBoth(next);
      channel?.postMessage('changed');
    },
    [store, setBoth],
  );

  // 날짜가 바뀌면(앱이 꺼져 있었다면 다음에 열 때) 오늘을 다시 계산한다. 이월은 화면에서만 계산한다.
  useEffect(() => {
    const tick = () => setToday(dateIn(dbRef.current.settings.timeZone, Date.now()));
    const id = window.setInterval(tick, 30_000);
    document.addEventListener('visibilitychange', tick);
    window.addEventListener('focus', tick);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', tick);
      window.removeEventListener('focus', tick);
    };
  }, []);

  // 계획 시간대가 바뀌면 오늘도 다시 계산한다
  const tz = db.settings.timeZone;
  useEffect(() => setToday(dateIn(tz, Date.now())), [tz]);

  // 30일이 지난 휴지통 항목 정리
  useEffect(() => {
    run((d, at) => purgeTrash(d, at, TRASH_RETENTION_DAYS));
  }, [today, run]);

  // 다른 브라우저 탭에서 바뀐 내용을 반영한다.
  useEffect(() => {
    if (!channel) return;
    const onMsg = async () => {
      if (queue.current.length > 0) return;
      setBoth(await store.load());
    };
    channel.addEventListener('message', onMsg);
    return () => channel.removeEventListener('message', onMsg);
  }, [store, setBoth]);

  const api = useMemo<AppApi>(
    () => ({
      db,
      today,
      store,
      run,
      undo,
      toast: (message) => void pushToast({ message }),
      dismissToast: (id) => setToasts((list) => list.filter((x) => x.id !== id)),
      toasts,
      saveError,
      retrySave: () => void flush(),
      replaceAll,
      now,
    }),
    [db, today, store, run, undo, pushToast, toasts, saveError, flush, replaceAll, now],
  );

  return <Ctx.Provider value={api}>{children}</Ctx.Provider>;
}
