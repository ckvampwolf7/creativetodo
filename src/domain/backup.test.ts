import { describe, expect, it } from 'vitest';
import { exportBackup, parseBackup } from './backup';
import { applyTx, emptyDb } from './db';
import * as R from './rules';

const T0 = Date.UTC(2026, 11, 9, 1, 0);

describe('B5 백업', () => {
  it('내보낸 JSON 을 복원하면 모든 항목이 같은 ID 로 돌아온다', () => {
    let db = emptyDb('Asia/Seoul');
    const ar = R.addArea(db, '업무', T0)!;
    db = applyTx(db, ar.tx);
    const p = R.addProject(db, '신상품', ar.area.id, T0)!;
    db = applyTx(db, p.tx);
    const s = R.addSection(db, p.project.id, '준비', T0)!;
    db = applyTx(db, s.tx);
    const t = R.addTask(db, '포장재', { kind: 'project', projectId: p.project.id, sectionId: s.section.id }, T0)!;
    db = applyTx(db, t.tx);
    db = applyTx(db, R.updateTask(db, t.task.id, { deadline: '2026-12-11', notes: '메모' }, T0)!);

    const json = JSON.stringify(exportBackup(db, T0));
    const r = parseBackup(json);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.counts).toEqual({ tasks: 1, projects: 1, areas: 1, sections: 1, timeBlocks: 0, events: 0 });
    expect(r.db).toEqual(db);
  });

  it('잘못된 파일은 거부한다', () => {
    expect(parseBackup('not json').ok).toBe(false);
    expect(parseBackup('{"format":"other"}').ok).toBe(false);
    const good = exportBackup(emptyDb(), T0);
    const bad = structuredClone(good) as unknown as { data: { tasks: unknown[] } };
    bad.data.tasks.push({ id: 'x', title: 3 });
    expect(parseBackup(JSON.stringify(bad)).ok).toBe(false);
    const badDate = exportBackup(emptyDb(), T0) as unknown as { data: { tasks: unknown[] } };
    const task = R.newTask(T0, { title: 'a', deadline: '2026-13-40' });
    badDate.data.tasks.push(task);
    expect(parseBackup(JSON.stringify(badDate)).ok).toBe(false);
    const newer = { ...good, formatVersion: 99 };
    expect(parseBackup(JSON.stringify(newer)).ok).toBe(false);
  });
});

describe('데이터 이전', () => {
  it('v1 백업 파일(시간 블록·약속 없음)도 복원된다', () => {
    const v1 = exportBackup(emptyDb(), T0) as unknown as { schemaVersion: number; data: Record<string, unknown> };
    v1.schemaVersion = 1;
    delete v1.data.timeBlocks;
    delete v1.data.events;
    const r = parseBackup(JSON.stringify(v1));
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.db.timeBlocks).toEqual({});
  });
});

describe('W2 기기 이동', () => {
  it('내보낸 파일을 다른 기기에서 복원하면 같은 ID 로 나타나고 R1 의 제안이 같다', async () => {
    const { planReschedule } = await import('./reschedule');
    const { fromZoned, parseHM } = await import('./zoned');
    const tz = 'Asia/Seoul';
    const at = (d: string, hm: string) => fromZoned(d, parseHM(hm), tz);
    let db = emptyDb(tz);
    const ev = R.addEvent(db, { title: '상담', start: at('2026-12-09', '14:00'), end: at('2026-12-09', '16:30'), repeat: null }, T0)!;
    db = applyTx(db, ev.tx);
    db = applyTx(db, R.addEvent(db, { title: '회의', start: at('2026-12-10', '09:00'), end: at('2026-12-10', '10:00'), repeat: { weekdays: [4], until: null } }, T0)!.tx);
    const t = R.addTask(db, '견적서 작성', { kind: 'inbox' }, T0)!;
    db = applyTx(db, t.tx);
    db = applyTx(db, R.setBlock(db, t.task.id, at('2026-12-09', '15:00'), at('2026-12-09', '17:00'), T0)!);
    db = applyTx(db, R.updateTask(db, t.task.id, { deadline: '2026-12-11' }, T0)!);

    const r = parseBackup(JSON.stringify(exportBackup(db, T0)));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.counts).toMatchObject({ tasks: 1, timeBlocks: 1, events: 2 });
    expect(r.db.timeBlocks[t.task.id]).toEqual(db.timeBlocks[t.task.id]);
    const now = at('2026-12-09', '15:20');
    const a = planReschedule(db, { date: '2026-12-09', now });
    const b = planReschedule(r.db, { date: '2026-12-09', now });
    expect(b.otherDay).toEqual(a.otherDay);
    expect(b.otherDay[0].date).toBe('2026-12-10');
  });
});
