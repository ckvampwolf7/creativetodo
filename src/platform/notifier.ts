/**
 * 일정 알림 전달 (명세 4장 '알림').
 * - Android: 로컬 알림으로 예약한다. 앱을 닫아도, 기기를 다시 켜도 울린다 (플러그인이 재시작 후 다시 예약).
 * - 웹: 열려 있는 동안 화면 안에서만 알린다.
 * 어느 쪽이든 domain/notify 의 계획과 실제 예약을 비교해 바뀐 것만 취소·예약한다.
 */
import { Capacitor } from '@capacitor/core';
import { DEFAULT_NOTIFY_PREFS, noticeId, planNotices, type Notice, type NotifyPrefs } from '../domain/notify';
import type { Db, ISODate, Millis } from '../domain/types';
import { clock, MINUTE } from '../domain/zoned';
import { getLocale, t } from '../i18n';

const PREFS_KEY = 'creativetodo.notify.prefs';
const ASKED_KEY = 'creativetodo.notify.asked';
const CHANNEL = 'schedule';
const BLOCK_ACTIONS = 'block';
/** 웹: 이 시간 안에 지난 알림은 늦게라도 보여 준다 (백그라운드 탭 타이머 지연) */
const WEB_GRACE = 10 * MINUTE;

export const isNative = Capacitor.isNativePlatform();

// ---------- 기기별 알림 설정 ----------

const prefListeners = new Set<() => void>();

export function loadPrefs(): NotifyPrefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    return raw ? { ...DEFAULT_NOTIFY_PREFS, ...(JSON.parse(raw) as Partial<NotifyPrefs>) } : DEFAULT_NOTIFY_PREFS;
  } catch {
    return DEFAULT_NOTIFY_PREFS;
  }
}

export function savePrefs(p: NotifyPrefs): void {
  localStorage.setItem(PREFS_KEY, JSON.stringify(p));
  prefListeners.forEach((f) => f());
}

export function onPrefsChange(f: () => void): () => void {
  prefListeners.add(f);
  return () => prefListeners.delete(f);
}

// ---------- 알림에서 들어온 동작 ----------

export interface NoticeAction {
  action: 'open' | 'start' | 'reschedule';
  kind: Notice['kind'];
  date: ISODate;
  /** 알림을 예약할 때의 시작 시각 (그사이 일정이 바뀌었는지 확인용) */
  start: Millis;
  taskId?: string;
  eventId?: string;
}

type Extra = Pick<Notice, 'kind' | 'date' | 'taskId' | 'eventId' | 'key' | 'start'>;

const actionListeners = new Set<(a: NoticeAction) => void>();
let nativeActionsBound = false;

/** 알림의 ‘시작’·‘재배치’·본문 누르기를 구독한다 */
export function listenNoticeActions(cb: (a: NoticeAction) => void): () => void {
  actionListeners.add(cb);
  if (isNative && !nativeActionsBound) {
    nativeActionsBound = true;
    void plugin().then((LN) =>
      LN.addListener('localNotificationActionPerformed', (e) => {
        const x = (e.notification.extra ?? {}) as Partial<Extra>;
        if (!x.kind || !x.date) return;
        const action = e.actionId === 'start' ? 'start' : e.actionId === 'reschedule' ? 'reschedule' : 'open';
        emitAction({ action, kind: x.kind, date: x.date, start: Number(x.start) || 0, taskId: x.taskId, eventId: x.eventId });
      }),
    );
  }
  return () => actionListeners.delete(cb);
}

function emitAction(a: NoticeAction) {
  actionListeners.forEach((f) => f(a));
}

// ---------- Android ----------

type LN = (typeof import('@capacitor/local-notifications'))['LocalNotifications'];
let lnPromise: Promise<LN> | null = null;
/** 알림 채널 이름·버튼 문구를 마지막으로 등록한 언어 */
let labelsLocale: string | null = null;

/** 채널 이름(시스템 알림 설정에 보임)과 알림 버튼 문구를 화면 언어로 등록한다. 같은 ID 로 다시 만들면 이름만 바뀐다. */
async function registerLabels(LN: LN): Promise<void> {
  if (labelsLocale === getLocale()) return;
  try {
    await LN.createChannel({ id: CHANNEL, name: t('notify.channel'), importance: 4, visibility: 1 });
    await LN.registerActionTypes({
      types: [
        {
          id: BLOCK_ACTIONS,
          actions: [
            { id: 'start', title: t('notify.start') },
            { id: 'reschedule', title: t('notify.reschedule') },
          ],
        },
      ],
    });
    labelsLocale = getLocale();
  } catch (e) {
    console.warn('notification setup failed', e);
  }
}

function plugin(): Promise<LN> {
  lnPromise ??= import('@capacitor/local-notifications').then(async ({ LocalNotifications }) => {
    await registerLabels(LocalNotifications);
    return LocalNotifications;
  });
  return lnPromise;
}

/**
 * 처음으로 시각이 있는 일정을 만들 때 한 번만 알림 권한을 묻는다 (A1).
 * 거절해도 나머지 기능은 그대로다.
 */
export async function askPermissionOnce(): Promise<void> {
  if (!isNative || localStorage.getItem(ASKED_KEY)) return;
  localStorage.setItem(ASKED_KEY, '1');
  try {
    const LN = await plugin();
    const cur = await LN.checkPermissions();
    if (cur.display === 'prompt' || cur.display === 'prompt-with-rationale') await LN.requestPermissions();
  } catch (e) {
    console.warn('permission request failed', e);
  }
}

export type PermissionInfo = { supported: boolean; granted: boolean; exact: boolean | null };

export async function permissionInfo(): Promise<PermissionInfo> {
  if (!isNative) return { supported: false, granted: true, exact: null };
  const LN = await plugin();
  const p = await LN.checkPermissions();
  let exact: boolean | null = null;
  try {
    exact = (await LN.checkExactNotificationSetting()).exact_alarm === 'granted';
  } catch {
    exact = null;
  }
  return { supported: true, granted: p.display === 'granted', exact };
}

/** 사용자가 설정에서 다시 권한을 요청한다 */
export async function requestPermission(): Promise<boolean> {
  if (!isNative) return true;
  const LN = await plugin();
  return (await LN.requestPermissions()).display === 'granted';
}

/**
 * ‘정확한 시각에 알림’을 켠다. 이때 처음으로 정확한 알람 권한 화면을 연다.
 * 권한을 받지 못하면 꺼진 상태로 둔다.
 */
export async function enableExact(on: boolean): Promise<boolean> {
  const prefs = loadPrefs();
  if (!on || !isNative) {
    savePrefs({ ...prefs, exact: false });
    return false;
  }
  const LN = await plugin();
  let granted = (await LN.checkExactNotificationSetting()).exact_alarm === 'granted';
  if (!granted) granted = (await LN.changeExactNotificationSetting()).exact_alarm === 'granted';
  savePrefs({ ...prefs, exact: granted });
  return granted;
}

function nativeBody(n: Notice, prefs: NotifyPrefs, tz: string): string {
  const range = `${clock(n.start, tz)}–${clock(n.end, tz)}`;
  if (n.kind === 'event') return prefs.eventLeadMin > 0 ? t('notify.eventSoon', { range, n: prefs.eventLeadMin }) : t('notify.eventNow', { range });
  return prefs.blockLeadMin > 0 ? t('notify.blockSoon', { range, n: prefs.blockLeadMin }) : t('notify.blockNow', { range });
}

async function syncNative(db: Db, today: ISODate): Promise<void> {
  const LN = await plugin();
  if ((await LN.checkPermissions()).display !== 'granted') return;
  // 화면 언어가 바뀌었으면 채널 이름·버튼도 바꾼다
  await registerLabels(LN);
  const prefs = loadPrefs();
  const tz = db.settings.timeZone;
  const desired = planNotices(db, Date.now(), today, prefs);
  // 정확도·미리 알림 시간·화면 언어가 바뀌면 다시 예약되도록 ID 에 포함한다 (본문 문구가 언어를 따른다)
  const want = new Map(desired.map((n) => [noticeId(`${n.key}|${prefs.exact ? 'x' : 'i'}|${prefs.eventLeadMin}|${prefs.blockLeadMin}|${getLocale()}`), n]));
  const { notifications: pending } = await LN.getPending();
  const have = new Set(pending.map((p) => p.id));
  const cancel = pending.filter((p) => !want.has(p.id)).map((p) => ({ id: p.id }));
  if (cancel.length) await LN.cancel({ notifications: cancel });
  const add = [...want].filter(([id]) => !have.has(id));
  if (!add.length) return;
  await LN.schedule({
    notifications: add.map(([id, n]) => ({
      id,
      title: n.title || t('task.untitled'),
      body: nativeBody(n, prefs, tz),
      channelId: CHANNEL,
      smallIcon: 'ic_stat_notify',
      schedule: { at: new Date(n.at), allowWhileIdle: true },
      // 기본은 정확한 알람 권한이 필요 없는 방식 (명세 4장)
      isExactNotification: prefs.exact,
      actionTypeId: n.kind === 'block' ? BLOCK_ACTIONS : undefined,
      extra: { key: n.key, kind: n.kind, date: n.date, start: n.start, taskId: n.taskId, eventId: n.eventId } satisfies Extra,
    })),
  });
}

// ---------- 웹: 화면 안 알림 ----------

let webPlan: Notice[] = [];
const shown = new Set<string>();
let active: Notice[] = [];
const activeListeners = new Set<(list: Notice[]) => void>();
let webTimer: number | undefined;

function checkWeb() {
  const now = Date.now();
  let changed = false;
  for (const n of webPlan) {
    if (n.at <= now && now - n.at < WEB_GRACE && !shown.has(n.key)) {
      shown.add(n.key);
      active = [...active, n];
      changed = true;
    }
  }
  if (changed) activeListeners.forEach((f) => f(active));
}

function syncWeb(db: Db, today: ISODate) {
  // 방금 지난 알림도 계획에 남겨 늦게라도 보여 준다
  webPlan = planNotices(db, Date.now() - WEB_GRACE, today, loadPrefs(), 1);
  // 일정이 바뀌어 더 이상 유효하지 않은 알림은 화면에서도 내린다
  const valid = new Set(webPlan.map((n) => n.key));
  const next = active.filter((n) => valid.has(n.key));
  if (next.length !== active.length) {
    active = next;
    activeListeners.forEach((f) => f(active));
  }
  if (webTimer === undefined) {
    webTimer = window.setInterval(checkWeb, 15_000);
    document.addEventListener('visibilitychange', checkWeb);
  }
  checkWeb();
}

/** 웹 화면 안에 떠 있는 알림 */
export function subscribeActiveNotices(cb: (list: Notice[]) => void): () => void {
  activeListeners.add(cb);
  cb(active);
  return () => activeListeners.delete(cb);
}

export function dismissNotice(key: string): void {
  active = active.filter((n) => n.key !== key);
  activeListeners.forEach((f) => f(active));
}

export function actOnNotice(n: Notice, action: NoticeAction['action']): void {
  dismissNotice(n.key);
  emitAction({ action, kind: n.kind, date: n.date, start: n.start, taskId: n.taskId, eventId: n.eventId });
}

// ---------- 공통 ----------

let chain: Promise<void> = Promise.resolve();

/** 예약된 알림을 현재 일정에 맞춘다. 호출이 겹치면 순서대로 처리한다. */
export function syncNotices(db: Db, today: ISODate): Promise<void> {
  chain = chain
    .then(() => (isNative ? syncNative(db, today) : syncWeb(db, today)))
    .catch((e) => console.warn('notification sync failed', e));
  return chain;
}
