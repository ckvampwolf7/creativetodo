import { describe, expect, it } from 'vitest';
import { applyTx, emptyDb, invertTx } from './db';
import { DEFAULT_NOTIFY_PREFS, noticeId, planNotices, savesTimedItem } from './notify';
import { applyPlan, planReschedule } from './reschedule';
import * as R from './rules';
import type { Db, ISODate } from './types';
import { clock, fromZoned, parseHM } from './zoned';

const TZ = 'Asia/Seoul';
const WED = '2026-12-09';
const THU = '2026-12-10';
const at = (d: ISODate, hm: string) => fromZoned(d, parseHM(hm), TZ);
const P = DEFAULT_NOTIFY_PREFS;

function withTask(db: Db, title: string, d: ISODate, from: string, to: string) {
  const r = R.addTask(db, title, { kind: 'inbox' }, 0)!;
  db = applyTx(db, r.tx);
  const tx = R.setBlock(db, r.task.id, at(d, from), at(d, to), 0)!;
  expect(savesTimedItem(tx)).toBe(true);
  return { db: applyTx(db, tx), id: r.task.id };
}

describe('알림 계획', () => {
  it('약속은 10분 전, 시간 블록은 시작 시각', () => {
    let db = emptyDb(TZ);
    db = applyTx(db, R.addEvent(db, { title: '상담', start: at(WED, '14:00'), end: at(WED, '15:00'), repeat: null }, 0)!.tx);
    db = withTask(db, '견적서', WED, '15:00', '17:00').db;
    const list = planNotices(db, at(WED, '09:00'), WED, P);
    expect(list.map((n) => [n.kind, clock(n.at, TZ)])).toEqual([
      ['event', '13:50'],
      ['block', '15:00'],
    ]);
  });

  it('지난 알림, 완료·진행 중·삭제된 작업, 꺼 둔 종류는 예약하지 않는다', () => {
    let db = emptyDb(TZ);
    const a = withTask(db, 'a', WED, '10:00', '11:00');
    db = a.db;
    const b = withTask(db, 'b', WED, '13:00', '14:00');
    db = b.db;
    const c = withTask(db, 'c', WED, '15:00', '16:00');
    db = c.db;
    const d = withTask(db, 'd', WED, '16:00', '17:00');
    db = d.db;
    db = applyTx(db, R.completeTask(db, b.id, at(WED, '09:00'))!);
    db = applyTx(db, R.setInProgress(db, c.id, true, at(WED, '12:00'), WED)!);
    db = applyTx(db, R.deleteTask(db, d.id, at(WED, '09:00'))!);
    expect(planNotices(db, at(WED, '10:30'), WED, P)).toHaveLength(0);
    db = applyTx(db, R.addEvent(db, { title: 'e', start: at(WED, '18:00'), end: at(WED, '19:00'), repeat: null }, 0)!.tx);
    expect(planNotices(db, at(WED, '10:30'), WED, { ...P, events: false })).toHaveLength(0);
    expect(planNotices(db, at(WED, '10:30'), WED, { ...P, eventLeadMin: 30 }).map((n) => clock(n.at, TZ))).toEqual(['17:30']);
  });

  it('반복 약속은 앞으로 7일 치를 예약하고 취소한 회차는 뺀다', () => {
    let db = emptyDb(TZ);
    const r = R.addEvent(db, { title: '회의', start: at(WED, '10:00'), end: at(WED, '11:00'), repeat: { weekdays: [1, 3, 5], until: null } }, 0)!;
    db = applyTx(db, r.tx);
    db = applyTx(db, R.deleteEvent(db, r.event.id, 'once', '2026-12-11', 0)!);
    const dates = planNotices(db, at(WED, '09:00'), WED, P).map((n) => n.date);
    expect(dates).toEqual([WED, '2026-12-14', '2026-12-16']);
  });

  it('A3: R1 제안을 적용하면 목요일 10:00 알림이 생기고, 실행 취소하면 사라진다', () => {
    let db = emptyDb(TZ);
    const ev = R.addEvent(db, { title: '상담', start: at(WED, '14:00'), end: at(WED, '16:30'), repeat: null }, 0)!;
    db = applyTx(db, ev.tx);
    db = applyTx(db, R.addEvent(db, { title: '회의', start: at(THU, '09:00'), end: at(THU, '10:00'), repeat: null }, 0)!.tx);
    const t = withTask(db, '견적서 작성', WED, '15:00', '17:00');
    db = t.db;
    const now = at(WED, '15:20');
    const plan = planReschedule(db, { date: WED, now });
    const tx = applyPlan(db, plan, {}, now)!;
    const after = applyTx(db, tx);
    const thu = planNotices(after, now, WED, P).filter((n) => n.taskId === t.id);
    expect(thu.map((n) => [n.date, clock(n.at, TZ)])).toEqual([[THU, '10:00']]);
    const back = applyTx(after, invertTx(db, after, tx, now + 1000));
    expect(planNotices(back, now, WED, P).filter((n) => n.taskId === t.id)).toHaveLength(0);
  });

  it('시각이나 제목이 바뀌면 다른 알림 ID 가 된다', () => {
    let db = emptyDb(TZ);
    const t = withTask(db, 'x', THU, '10:00', '11:00');
    db = t.db;
    const id1 = noticeId(planNotices(db, at(WED, '09:00'), WED, P)[0].key);
    const renamed = applyTx(db, R.updateTask(db, t.id, { title: 'y' }, 0)!);
    const id2 = noticeId(planNotices(renamed, at(WED, '09:00'), WED, P)[0].key);
    expect(id1).not.toBe(id2);
    expect(id1).toBeGreaterThan(0);
  });
});
