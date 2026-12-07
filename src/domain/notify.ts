/**
 * 일정 알림 계획 (명세 4장 '알림'). 플랫폼과 무관하게 ‘지금 예약되어 있어야 할 알림’을 계산한다.
 * 플랫폼 계층은 이 목록과 실제 예약을 비교해 바뀐 것만 취소·예약한다.
 */
import { addDays } from './dates';
import { activeBlock, blockDate, occurrencesOn } from './schedule';
import type { Db, ISODate, Millis } from './types';
import { MINUTE } from './zoned';

/** 알림 설정은 기기마다 따로 둔다 (명세 6.2). */
export interface NotifyPrefs {
  events: boolean;
  /** 약속 몇 분 전에 알릴지 */
  eventLeadMin: number;
  blocks: boolean;
  /** 시간 블록 시작 몇 분 전에 알릴지 (0 = 시작 시각) */
  blockLeadMin: number;
  /** Android ‘정확한 시각에 알림’ */
  exact: boolean;
}

export const DEFAULT_NOTIFY_PREFS: NotifyPrefs = { events: true, eventLeadMin: 10, blocks: true, blockLeadMin: 0, exact: false };

/** 앞으로 며칠 치 알림을 미리 예약할지. 앱을 열 때마다 다시 계산하므로 짧게 둔다. */
export const NOTICE_HORIZON_DAYS = 7;
/** 한 번에 예약하는 알림 수 상한 (Android 알람 한도 안에서 여유 있게) */
export const NOTICE_LIMIT = 64;

export interface Notice {
  /** 무엇에 대한 알림인지. 시각이나 제목이 바뀌면 다른 알림이 된다. */
  key: string;
  kind: 'event' | 'block';
  at: Millis;
  start: Millis;
  end: Millis;
  title: string;
  /** 시간표 날짜 (재배치 대상 날짜) */
  date: ISODate;
  taskId?: string;
  eventId?: string;
}

export function planNotices(db: Db, now: Millis, today: ISODate, prefs: NotifyPrefs, days = NOTICE_HORIZON_DAYS): Notice[] {
  const out = new Map<string, Notice>();
  const until = now + (days + 1) * 86_400_000;
  if (prefs.events) {
    for (let i = 0; i <= days; i++) {
      for (const o of occurrencesOn(db, addDays(today, i))) {
        const at = o.start - prefs.eventLeadMin * MINUTE;
        if (at <= now || at > until) continue;
        const key = `e|${o.eventId}|${o.date}|${o.start}|${o.end}|${o.title}`;
        out.set(key, { key, kind: 'event', at, start: o.start, end: o.end, title: o.title, date: o.date, eventId: o.eventId });
      }
    }
  }
  if (prefs.blocks) {
    for (const b of Object.values(db.timeBlocks)) {
      const task = db.tasks[b.taskId];
      if (!task || task.deletedAt || task.completedAt || task.inProgressAt) continue;
      if (!activeBlock(db, task, today)) continue;
      const at = b.start - prefs.blockLeadMin * MINUTE;
      if (at <= now || at > until) continue;
      const key = `b|${task.id}|${b.start}|${b.end}|${task.title}`;
      const date = blockDate(db, b);
      out.set(key, { key, kind: 'block', at, start: b.start, end: b.end, title: task.title, date, taskId: task.id });
    }
  }
  return [...out.values()].sort((a, b) => a.at - b.at || a.key.localeCompare(b.key)).slice(0, NOTICE_LIMIT);
}

/** 알림 키를 Android 알림 ID(양의 32비트 정수)로 바꾼다 */
export function noticeId(key: string): number {
  let h = 5381;
  for (let i = 0; i < key.length; i++) h = ((h << 5) + h + key.charCodeAt(i)) | 0;
  return (h & 0x7fffffff) || 1;
}

/** 시각이 있는 일정(시간 블록·약속)을 저장하는 트랜잭션인지 (알림 권한을 처음 물을 때) */
export function savesTimedItem(tx: { puts: { entity: string }[] }): boolean {
  return tx.puts.some((p) => p.entity === 'timeBlocks' || p.entity === 'events');
}
