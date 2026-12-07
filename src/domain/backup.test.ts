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
    expect(r.counts).toEqual({ tasks: 1, projects: 1, areas: 1, sections: 1 });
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
