import { describe, expect, it } from 'vitest';
import { applyTx, emptyDb, invertTx } from './db';
import { applyPlan, isPlanStale, planReschedule, summarize } from './reschedule';
import * as R from './rules';
import { activeBlock, dayAlert, dayItems, occurrencesOn } from './schedule';
import type { Db, ISODate, Tx } from './types';
import * as V from './views';
import { clock, fromZoned, parseHM } from './zoned';

// 명세 7장: 계획 가능 시간은 월~금 09:00~18:00. 2026-12-09 은 수요일.
const TZ = 'Asia/Seoul';
const WED = '2026-12-09';
const THU = '2026-12-10';
const FRI = '2026-12-11';
const at = (d: ISODate, hm: string) => fromZoned(d, parseHM(hm), TZ);
const hm = (ms: number) => clock(ms, TZ);

function run(db: Db, tx: Tx | null | undefined): Db {
  expect(tx).toBeTruthy();
  return applyTx(db, tx!);
}

function task(db: Db, title: string, d: ISODate, from: string, to: string, extra: Partial<{ deadline: ISODate }> = {}) {
  const r = R.addTask(db, title, { kind: 'inbox' }, at(d, '08:00'))!;
  db = run(db, r.tx);
  db = run(db, R.setBlock(db, r.task.id, at(d, from), at(d, to), at(d, '08:00')));
  if (extra.deadline) db = run(db, R.updateTask(db, r.task.id, { deadline: extra.deadline }, at(d, '08:00')));
  return { db, id: r.task.id };
}

function event(db: Db, title: string, d: ISODate, from: string, to: string, repeat: number[] | null = null) {
  const r = R.addEvent(db, { title, start: at(d, from), end: at(d, to), repeat: repeat ? { weekdays: repeat, until: null } : null }, at(d, '07:00'))!;
  return { db: run(db, r.tx), id: r.event.id };
}

describe('R1 핵심: 연장된 상담 → 견적서를 목요일로 제안', () => {
  function setup() {
    let db = emptyDb(TZ);
    let e = event(db, '상담', WED, '14:00', '15:00');
    db = e.db;
    const consult = e.id;
    const t = task(db, '견적서 작성', WED, '15:00', '17:00', { deadline: FRI });
    db = t.db;
    e = event(db, '회의', THU, '09:00', '10:00');
    db = e.db;
    // 수요일 15:20, 상담을 16:30 까지 연장
    db = run(db, R.updateEvent(db, consult, { end: at(WED, '16:30') }, 'all', null, at(WED, '15:20')));
    return { db, quote: t.id, consult };
  }

  it('오늘은 90분만 남으므로 목요일 10:00~12:00 을 제안한다', () => {
    const { db, quote } = setup();
    const now = at(WED, '15:20');
    expect(dayAlert(dayItems(db, WED, WED, now)).conflicts).toBe(1);
    const plan = planReschedule(db, { date: WED, now });
    expect(plan.base).toBe(at(WED, '15:20'));
    expect(plan.placed).toHaveLength(0);
    expect(plan.otherDay).toHaveLength(1);
    expect(plan.otherDay[0]).toMatchObject({ taskId: quote, date: THU });
    expect(hm(plan.otherDay[0].to.start)).toBe('10:00');
    expect(hm(plan.otherDay[0].to.end)).toBe('12:00');
    expect(summarize(plan)).toMatchObject({ moved: 0, toDays: [{ date: THU, count: 1 }], unplaced: 0 });
  });

  it('취소하면 원본 유지, 적용하면 블록과 실행일이 바뀌고 마감·약속은 그대로, 실행 취소하면 복원', () => {
    const { db, quote, consult } = setup();
    const now = at(WED, '15:20');
    const plan = planReschedule(db, { date: WED, now });
    // 취소: 아무것도 저장하지 않는다
    expect(db.timeBlocks[quote].start).toBe(at(WED, '15:00'));

    const tx = applyPlan(db, plan, {}, now + 1000)!;
    const after = applyTx(db, tx);
    expect(after.timeBlocks[quote].start).toBe(at(THU, '10:00'));
    expect(after.tasks[quote].doDate).toBe(THU);
    expect(after.tasks[quote].deadline).toBe(FRI);
    expect(after.events[consult]).toEqual(db.events[consult]);
    expect(occurrencesOn(after, THU).map((o) => hm(o.start))).toEqual(['09:00']);

    const back = applyTx(after, invertTx(db, after, tx, now + 2000));
    expect(back.timeBlocks[quote].start).toBe(at(WED, '15:00'));
    expect(back.tasks[quote].doDate).toBe(WED);
  });
});

describe('R2 긴급 약속', () => {
  it('촬영 12:00~12:40, 보정 12:40~13:10, 두 약속과 거래처 정리는 그대로', () => {
    let db = emptyDb(TZ);
    const a = task(db, '촬영', WED, '10:00', '10:40');
    db = a.db;
    const b = task(db, '보정', WED, '10:40', '11:10');
    db = b.db;
    db = event(db, '상담', WED, '11:00', '12:00').db;
    const c = task(db, '거래처 정리', WED, '16:00', '16:30');
    db = c.db;
    db = event(db, '긴급', WED, '10:00', '10:30').db;
    const plan = planReschedule(db, { date: WED, now: at(WED, '09:55') });
    const p = Object.fromEntries(plan.placed.map((x) => [x.taskId, x]));
    expect([hm(p[a.id].to.start), hm(p[a.id].to.end)]).toEqual(['12:00', '12:40']);
    expect([hm(p[b.id].to.start), hm(p[b.id].to.end)]).toEqual(['12:40', '13:10']);
    expect(p[c.id].changed).toBe(false);
    expect(plan.fixed.filter((f) => f.kind === 'event')).toHaveLength(2);
  });
});

describe('R3 당일 마감 우선', () => {
  it('B 는 16:00~17:00, A 는 목요일 09:00~10:00', () => {
    let db = emptyDb(TZ);
    const a = task(db, 'A', WED, '16:00', '17:00');
    db = a.db;
    const b = task(db, 'B', WED, '17:00', '18:00', { deadline: WED });
    db = b.db;
    db = event(db, '긴급', WED, '17:00', '18:00').db;
    const plan = planReschedule(db, { date: WED, now: at(WED, '16:00') });
    const pb = plan.placed.find((x) => x.taskId === b.id)!;
    expect([hm(pb.to.start), hm(pb.to.end)]).toEqual(['16:00', '17:00']);
    const oa = plan.otherDay.find((x) => x.taskId === a.id)!;
    expect(oa.date).toBe(THU);
    expect([hm(oa.to.start), hm(oa.to.end)]).toEqual(['09:00', '10:00']);
    expect(summarize(plan).dueUnplaced).toEqual([]);
  });

  it('먼저 남은 빈 구간에 앞당겨 넣는다', () => {
    let db = emptyDb(TZ);
    const b = task(db, 'B', WED, '17:00', '17:30', { deadline: WED });
    db = b.db;
    db = event(db, '긴급', WED, '17:00', '18:00').db;
    const plan = planReschedule(db, { date: WED, now: at(WED, '14:00') });
    expect(hm(plan.placed[0].to.start)).toBe('14:00');
  });
});

describe('R4 시간 부족', () => {
  it('15분 작업은 17:40~17:55, 45분 작업은 목요일 09:00~09:45', () => {
    let db = emptyDb(TZ);
    const long = task(db, '45분', WED, '16:00', '16:45');
    db = long.db;
    const short = task(db, '15분', WED, '16:45', '17:00');
    db = short.db;
    const now = at(WED, '17:40');
    expect(dayAlert(dayItems(db, WED, WED, now)).late).toBe(2);
    const plan = planReschedule(db, { date: WED, now });
    const ps = plan.placed.find((x) => x.taskId === short.id)!;
    expect([hm(ps.to.start), hm(ps.to.end)]).toEqual(['17:40', '17:55']);
    const ol = plan.otherDay.find((x) => x.taskId === long.id)!;
    expect([ol.date, hm(ol.to.start), hm(ol.to.end)]).toEqual([THU, '09:00', '09:45']);

    // ‘시간 미정으로 두기’를 골라도 작업과 소요 시간이 남는다
    const after = run(db, applyPlan(db, plan, { [long.id]: { kind: 'unschedule' } }, now));
    expect(after.timeBlocks[long.id]).toBeUndefined();
    expect(after.tasks[long.id].durationMin).toBe(45);
    expect(V.todayEntries(after, WED).map((e) => e.task.id)).toContain(long.id);
  });
});

describe('R5 진행 중·잠금', () => {
  it('진행 중·잠근 작업은 이동하지 않고, 진행 중 표시를 풀면 이동 대상이 된다', () => {
    let db = emptyDb(TZ);
    const doing = task(db, '진행', WED, '15:00', '16:00');
    db = doing.db;
    const locked = task(db, '잠금', WED, '16:00', '17:00');
    db = locked.db;
    const now = at(WED, '15:20');
    db = run(db, R.setInProgress(db, doing.id, true, now, WED));
    db = run(db, R.setBlockLocked(db, locked.id, true, now));
    db = event(db, '긴급', WED, '15:30', '16:30').db;
    let plan = planReschedule(db, { date: WED, now });
    expect(plan.placed).toHaveLength(0);
    expect(plan.fixed.map((f) => f.kind).sort()).toEqual(['event', 'inProgress', 'locked']);
    expect(plan.fixedConflicts.length).toBeGreaterThan(0);
    // 블록은 그대로
    expect(db.timeBlocks[doing.id].start).toBe(at(WED, '15:00'));

    db = run(db, R.setInProgress(db, doing.id, false, now, WED));
    plan = planReschedule(db, { date: WED, now });
    expect([...plan.placed, ...plan.otherDay].map((p) => p.taskId)).toContain(doing.id);
  });

  it('진행 중은 한 번에 하나, 블록 밖에서 표시하면 현재 시각부터 같은 길이로 옮긴다', () => {
    let db = emptyDb(TZ);
    const a = task(db, 'a', WED, '13:00', '14:00');
    db = a.db;
    const b = task(db, 'b', WED, '16:00', '16:30');
    db = b.db;
    db = run(db, R.setInProgress(db, a.id, true, at(WED, '13:10'), WED));
    db = run(db, R.setInProgress(db, b.id, true, at(WED, '14:30'), WED));
    expect(db.tasks[a.id].inProgressAt).toBeNull();
    expect([hm(db.timeBlocks[b.id].start), hm(db.timeBlocks[b.id].end)]).toEqual(['14:30', '15:00']);
  });

  it('종료가 지난 진행 중 작업은 예상 종료 시각을 묻고 기본값은 기준 시각 + 15분', () => {
    let db = emptyDb(TZ);
    const a = task(db, 'a', WED, '13:00', '14:00');
    db = a.db;
    db = run(db, R.setInProgress(db, a.id, true, at(WED, '13:10'), WED));
    const plan = planReschedule(db, { date: WED, now: at(WED, '14:22') });
    expect(hm(plan.inProgressOverdue!.assumedEnd)).toBe('14:40');
  });
});

describe('R6 이월', () => {
  it('어제 끝내지 못한 작업은 오늘 시간 미정에 이월 1일로 한 번 나오고, 배치하면 실행일이 오늘이 된다', () => {
    const TUE = '2026-12-08';
    let db = emptyDb(TZ);
    const t = task(db, '어제 일', TUE, '14:00', '15:00', { deadline: FRI });
    db = t.db;
    const entries = V.todayEntries(db, WED);
    expect(entries).toHaveLength(1);
    expect(entries[0].carriedDays).toBe(1);
    expect(activeBlock(db, entries[0].task, WED)).toBeNull();
    expect(db.tasks[t.id].durationMin).toBe(60);

    const now = at(WED, '10:00');
    const plan = planReschedule(db, { date: WED, now, extra: [{ taskId: t.id, durationMin: 60 }] });
    expect(hm(plan.placed[0].to.start)).toBe('10:00');
    const after = run(db, applyPlan(db, plan, {}, now));
    expect(after.tasks[t.id].doDate).toBe(WED);
    expect(after.tasks[t.id].deadline).toBe(FRI);
    expect(V.todayEntries(after, WED)[0].carriedDays).toBe(0);
  });
});

describe('R7 오래된 제안', () => {
  it('관련 일정이 바뀌거나 제안한 시작 시각이 지나면 적용할 수 없다', () => {
    let db = emptyDb(TZ);
    const a = task(db, 'a', WED, '10:00', '11:00');
    db = a.db;
    const e = event(db, '긴급', WED, '10:00', '10:30');
    db = e.db;
    const now = at(WED, '09:50');
    const plan = planReschedule(db, { date: WED, now });
    expect(isPlanStale(db, plan, now)).toBe(false);
    // 제안한 시작(10:30)이 지났다
    expect(isPlanStale(db, plan, at(WED, '10:31'))).toBe(true);
    // 다른 곳(알림·탭·기기)에서 약속이 바뀌었다
    const changed = run(db, R.updateEvent(db, e.id, { end: at(WED, '10:45') }, 'all', null, now));
    expect(isPlanStale(changed, plan, now)).toBe(true);
  });
});

describe('R8 직접 옮기기', () => {
  it('실행일을 목요일로 바꾸면 수요일 블록은 사라지고 마감은 그대로', () => {
    let db = emptyDb(TZ);
    const t = task(db, '견적서', WED, '15:00', '17:00', { deadline: FRI });
    db = t.db;
    db = run(db, R.updateTask(db, t.id, { doDate: THU }, at(WED, '12:00')));
    expect(db.timeBlocks[t.id]).toBeUndefined();
    expect(db.tasks[t.id].deadline).toBe(FRI);
    expect(db.tasks[t.id].durationMin).toBe(120);
  });
});

describe('B2 일찍 완료', () => {
  it('10:00~12:00 작업을 10:30 에 완료하면 10:30 이후가 빈 시간이 된다', () => {
    let db = emptyDb(TZ);
    const t = task(db, 'x', WED, '10:00', '12:00');
    db = t.db;
    db = run(db, R.completeTask(db, t.id, at(WED, '10:30') + 12_000));
    expect(hm(db.timeBlocks[t.id].end)).toBe('10:30');
    expect(db.tasks[t.id].durationMin).toBe(120);
    const n = task(db, 'n', WED, '11:00', '11:30');
    const plan = planReschedule(n.db, { date: WED, now: at(WED, '10:30') });
    expect(plan.placed[0].changed).toBe(false);
  });

  it('시작 전에 완료하면 블록을 해제한다', () => {
    let db = emptyDb(TZ);
    const t = task(db, 'x', WED, '10:00', '12:00');
    db = t.db;
    db = run(db, R.completeTask(db, t.id, at(WED, '09:00')));
    expect(db.timeBlocks[t.id]).toBeUndefined();
  });
});

describe('B4 반복 약속', () => {
  it('매주 수요일 회의 중 이번 주만 30분 늘리면 다음 주 회의는 그대로', () => {
    let db = emptyDb(TZ);
    const e = event(db, '주간 회의', WED, '10:00', '11:00', [3]);
    db = e.db;
    const occ = occurrencesOn(db, WED)[0];
    db = run(db, R.extendEvent(db, e.id, occ, 30, at(WED, '10:50')));
    expect(hm(occurrencesOn(db, WED)[0].end)).toBe('11:30');
    const next = occurrencesOn(db, '2026-12-16')[0];
    expect([hm(next.start), hm(next.end)]).toEqual(['10:00', '11:00']);
    expect(occurrencesOn(db, THU)).toHaveLength(0);
  });

  it('이번만 취소, 전체 삭제와 실행 취소', () => {
    let db = emptyDb(TZ);
    const e = event(db, '주간 회의', WED, '10:00', '11:00', [3]);
    db = e.db;
    db = run(db, R.deleteEvent(db, e.id, 'once', WED, at(WED, '09:00')));
    expect(occurrencesOn(db, WED)).toHaveLength(0);
    expect(occurrencesOn(db, '2026-12-16')).toHaveLength(1);
    const tx = R.deleteEvent(db, e.id, 'all', null, at(WED, '09:00'))!;
    const after = applyTx(db, tx);
    expect(after.events[e.id]).toBeUndefined();
    const back = applyTx(after, invertTx(db, after, tx, at(WED, '09:01')));
    expect(occurrencesOn(back, '2026-12-16')).toHaveLength(1);
  });
});

describe('기타 규칙', () => {
  it('지난 날짜는 재배치할 수 없다', () => {
    expect(planReschedule(emptyDb(TZ), { date: '2026-12-08', now: at(WED, '10:00') }).error).toBe('pastDate');
  });

  it('미래 날짜의 기준 시각은 일과 시작', () => {
    expect(hm(planReschedule(emptyDb(TZ), { date: THU, now: at(WED, '10:00') }).base)).toBe('09:00');
  });

  it('유효 마감일이 대상 날짜면 다른 날로 제안하지 않고 사유를 표시한다', () => {
    let db = emptyDb(TZ);
    const t = task(db, 'x', WED, '17:00', '18:00', { deadline: WED });
    db = t.db;
    db = event(db, '긴급', WED, '09:00', '18:00').db;
    const plan = planReschedule(db, { date: WED, now: at(WED, '09:00') });
    expect(plan.unplaced[0]).toMatchObject({ taskId: t.id, reason: 'deadlineReached' });
    expect(summarize(plan).dueUnplaced).toEqual([t.id]);
  });

  it('다른 날짜 제안은 같은 계산의 제안 구간을 빈 시간으로 보지 않는다', () => {
    let db = emptyDb(TZ);
    const a = task(db, 'a', WED, '17:00', '18:00');
    db = a.db;
    const b = task(db, 'b', WED, '17:00', '18:00');
    db = b.db;
    const plan = planReschedule(db, { date: WED, now: at(WED, '17:30') });
    expect(plan.otherDay.map((o) => hm(o.to.start))).toEqual(['09:00', '10:00']);
  });

  it('주말은 건너뛰고 14일 안에서만 찾는다', () => {
    let db = emptyDb(TZ);
    const t = task(db, 'x', FRI, '17:00', '18:00');
    db = t.db;
    const plan = planReschedule(db, { date: FRI, now: at(FRI, '17:30') });
    expect(plan.otherDay[0].date).toBe('2026-12-14');
  });

  it('작업 삭제 후 실행 취소는 블록까지, 휴지통 복원은 시간 미정', () => {
    let db = emptyDb(TZ);
    const t = task(db, 'x', WED, '10:00', '11:00');
    db = t.db;
    const tx = R.deleteTask(db, t.id, at(WED, '09:00'))!;
    const after = applyTx(db, tx);
    expect(after.timeBlocks[t.id]).toBeUndefined();
    expect(applyTx(after, invertTx(db, after, tx, at(WED, '09:01'))).timeBlocks[t.id]).toBeTruthy();
    const restored = run(after, R.restoreTask(after, t.id, at(WED, '09:02')));
    expect(restored.timeBlocks[t.id]).toBeUndefined();
  });
});

describe('일광절약시간 전환일', () => {
  const NY = 'America/New_York';
  it('봄 전환일(2026-03-08)에도 벽시계 09:00~18:00 과 반복 약속 시각이 유지된다', () => {
    let db = emptyDb(NY);
    const ev = R.addEvent(db, { title: 'w', start: fromZoned('2026-03-04', parseHM('10:00'), NY), end: fromZoned('2026-03-04', parseHM('11:00'), NY), repeat: { weekdays: [3], until: null } }, 0)!;
    db = applyTx(db, ev.tx);
    const after = occurrencesOn(db, '2026-03-11')[0];
    expect(clock(after.start, NY)).toBe('10:00');
    expect(after.start - occurrencesOn(db, '2026-03-04')[0].start).toBe(7 * 86_400_000 - 3_600_000);

    const r = R.addTask(db, 't', { kind: 'inbox' }, 0)!;
    db = applyTx(db, r.tx);
    db = applyTx(db, R.setBlock(db, r.task.id, fromZoned('2026-03-08', parseHM('17:30'), NY), fromZoned('2026-03-08', parseHM('18:30'), NY), 0)!);
    const plan = planReschedule(db, { date: '2026-03-08', now: fromZoned('2026-03-08', parseHM('08:00'), NY) });
    expect(clock(plan.window.start, NY)).toBe('09:00');
    expect(plan.window.end - plan.window.start).toBe(9 * 3_600_000);
    expect(plan.placed).toHaveLength(1);
    expect(clock(plan.placed[0].to.start, NY)).toBe('17:30');
  });
});

describe('계획 시간 설정', () => {
  it('계획 가능 시간·요일을 바꾸면 재배치에 반영되고, 잘못된 값은 거부한다', () => {
    let db = emptyDb(TZ);
    expect(R.updatePlanning(db, { dayStart: '18:00', dayEnd: '09:00' }, 0)).toBeNull();
    expect(R.updatePlanning(db, { workDays: [] }, 0)).toBeNull();
    expect(R.updatePlanning(db, { timeZone: 'Mars/Base' }, 0)).toBeNull();
    expect(R.updatePlanning(db, { dayStart: '09:00' }, 0)).toBeNull();
    db = run(db, R.updatePlanning(db, { dayStart: '10:00', workDays: [1, 2, 3, 4, 5, 6] }, 0));
    expect(hm(planReschedule(db, { date: THU, now: at(WED, '10:00') }).base)).toBe('10:00');
    const t = task(db, 'x', FRI, '17:00', '18:00');
    const plan = planReschedule(t.db, { date: FRI, now: at(FRI, '17:30') });
    expect(plan.otherDay[0].date).toBe('2026-12-12');
    expect(hm(plan.otherDay[0].to.start)).toBe('10:00');
  });
});
