import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { TRASH_RETENTION_DAYS } from '../config/app';
import { dateIn } from '../domain/dates';
import { applyTx, invertTx, isEmptyTx } from '../domain/db';
import { purgeTrash } from '../domain/rules';
import type { Db, Millis, Tx } from '../domain/types';
import { newId } from '../domain/ids';
import type { Store } from '../storage';
import type { SyncPatch } from '../storage/Store';
import type { SyncEngine, SyncStatus } from '../sync/engine';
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
  /** 대기 중인 저장이 끝날 때까지 기다린다 (업데이트 새로고침 전) */
  whenSaved: () => Promise<void>;
  replaceAll: (db: Db) => Promise<void>;
  now: () => Millis;
  sync: SyncEngine;
  syncStatus: SyncStatus;
}

/** 저장 대기열 한 칸. 기기 변경·다른 기기 변경·전체 교체를 들어온 순서대로 저장한다. */
type QueueItem =
  | { kind: 'tx'; tx: Tx | null; patch?: SyncPatch; local: boolean; done?: () => void }
  | { kind: 'replace'; db: Db; patch?: SyncPatch; done?: () => void };

const Ctx = createContext<AppApi | null>(null);

export function useApp(): AppApi {
  const v = useContext(Ctx);
  if (!v) throw new Error('AppProvider missing');
  return v;
}

const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('creativetodo') : null;

export function AppProvider({ store, initial, sync, children }: { store: Store; initial: Db; sync: SyncEngine; children: ReactNode }) {
  const [db, setDb] = useState<Db>(initial);
  const dbRef = useRef(db);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [saveError, setSaveError] = useState(false);
  const queue = useRef<QueueItem[]>([]);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>(() => sync.getStatus());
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
      let changed = false;
      while (queue.current.length > 0) {
        const item = queue.current[0];
        if (item.kind === 'replace') await store.replaceAll(item.db, newId(), Date.now(), item.patch);
        else await store.commit(item.tx, item.patch);
        queue.current.shift();
        const p = item.patch;
        // 동기화 상태만 바뀐 저장(순번·시각)은 다른 탭에 알리지 않는다
        if (item.kind === 'replace' || item.tx || p?.reset || p?.replicas?.length || p?.outboxAdd?.length) changed = true;
        if (item.kind === 'tx' && item.local && p?.outboxAdd?.length) sync.afterLocalCommit();
        item.done?.();
      }
      setSaveError(false);
      if (changed) channel?.postMessage('changed');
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
  }, [store, sync]);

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
      // 동기화가 켜져 있으면 같은 순간에 보낼 변경으로 바꿔 함께 저장한다
      queue.current.push({ kind: 'tx', tx, patch: sync.capture(before, after, tx), local: true });
      void flush();
      // 처음으로 시각이 있는 일정을 만들 때 알림 권한을 묻는다 (거절해도 저장은 그대로)
      if (savesTimedItem(tx)) void askPermissionOnce().then(() => syncNotices(dbRef.current, todayRef.current));
      if (opts?.toast) pushToast({ message: opts.toast, undo: opts.undoable === false ? undefined : { before, tx, after: opts.onUndo } });
      return tx;
    },
    [flush, pushToast, setBoth, sync],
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

  // 동기화 엔진이 화면과 저장 대기열을 쓰는 통로
  useEffect(() => {
    const enqueue = (item: QueueItem) =>
      new Promise<void>((resolve) => {
        queue.current.push({ ...item, done: resolve });
        void flush();
      });
    sync.attach({
      getDb: () => dbRef.current,
      commitExternal: (tx, patch) => {
        if (tx && !isEmptyTx(tx)) setBoth(applyTx(dbRef.current, tx));
        return enqueue({ kind: 'tx', tx: tx && !isEmptyTx(tx) ? tx : null, patch, local: false });
      },
      replaceAll: (next, patch) => {
        setBoth(next);
        return enqueue({ kind: 'replace', db: next, patch });
      },
      runLocal: (make) => void run(make),
      notify: (m) => pushToast({ message: tr(m === 'accountDeleted' ? 'sync.accountDeletedElsewhere' : 'sync.signedOutNotice') }),
    });
    const off = sync.subscribe(setSyncStatus);
    setSyncStatus(sync.getStatus());
    void sync.activate();
    return off;
  }, [sync, flush, setBoth, run, pushToast]);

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
      // 다른 탭이 쌓은 변경·로그인 상태를 읽고, 서버와 통신하는 탭이면 보낸다
      if (queue.current.length > 0) return;
      await sync.reload();
      sync.kick();
    };
    channel.addEventListener('message', onMsg);
    return () => channel.removeEventListener('message', onMsg);
  }, [store, setBoth, sync]);

  const whenSaved = useCallback(async () => {
    // blur 로 내보낸 자동 저장이 대기열에 들어올 시간을 준 뒤, 비워질 때까지 (최대 3초) 기다린다
    for (let i = 0; i < 60; i++) {
      await new Promise((r) => setTimeout(r, 50));
      if (!flushing.current && queue.current.length === 0) return;
      if (!flushing.current) await flush();
    }
  }, [flush]);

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
      whenSaved,
      replaceAll,
      now,
      sync,
      syncStatus,
    }),
    [db, today, store, run, undo, pushToast, toasts, saveError, flush, whenSaved, replaceAll, now, sync, syncStatus],
  );

  return <Ctx.Provider value={api}>{children}</Ctx.Provider>;
}
