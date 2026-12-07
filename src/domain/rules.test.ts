import { describe, expect, it } from 'vitest';
import { applyTx, emptyDb, invertTx } from './db';
import * as R from './rules';
import * as V from './views';
import type { Db, Tx } from './types';

const TODAY = '2026-12-09'; // 수요일
const T0 = Date.UTC(2026, 11, 9, 1, 0);

function run(db: Db, tx: Tx | null | undefined): Db {
  expect(tx).toBeTruthy();
  return applyTx(db, tx!);
}

describe('E1 빠른 시작', () => {
  it('오늘에서 입력하면 오늘 목록에 한 건만 나온다', () => {
    let db = emptyDb('Asia/Seoul');
    const r = R.addTask(db, '  샘플 발주 ', { kind: 'today', today: TODAY }, T0)!;
    db = run(db, r.tx);
    const today = V.todayEntries(db, TODAY);
    expect(today).toHaveLength(1);
    expect(today[0].task.title).toBe('샘플 발주');
    expect(today[0].task.status).toBe('active');
    expect(V.inboxTasks(db)).toHaveLength(0);
  });

  it('빈 제목은 저장하지 않는다', () => {
    expect(R.addTask(emptyDb(), '   ', { kind: 'inbox' }, T0)).toBeNull();
  });
});

describe('E2 정리', () => {
  it('수신함 항목을 영역/프로젝트에 배정하면 수신함에서 빠지고 메모와 ID 가 유지된다', () => {
    let db = emptyDb();
    const area = R.addArea(db, '업무', T0)!;
    db = run(db, area.tx);
    const proj = R.addProject(db, '신상품 출시', area.area.id, T0)!;
    db = run(db, proj.tx);
    const t = R.addTask(db, '포장재 비교', { kind: 'inbox' }, T0, '3곳 견적')!;
    db = run(db, t.tx);
    expect(V.inboxTasks(db).map((x) => x.id)).toEqual([t.task.id]);

    db = run(db, R.updateTask(db, t.task.id, { projectId: proj.project.id }, T0 + 1));
    const after = db.tasks[t.task.id];
    expect(V.inboxTasks(db)).toHaveLength(0);
    expect(after.status).toBe('active');
    expect(after.notes).toBe('3곳 견적');
    expect(after.areaId).toBeNull();
    expect(V.taskAreaId(db, after)).toBe(area.area.id);
    expect(after.rev).toBe(2);
  });

  it('언제든지로 보내기, 언젠가에 실행일 지정', () => {
    let db = emptyDb();
    const t = R.addTask(db, 'a', { kind: 'inbox' }, T0)!;
    db = run(db, t.tx);
    db = run(db, R.sendToAnytime(db, t.task.id, T0));
    expect(V.anytimeTasks(db, TODAY).map((x) => x.id)).toEqual([t.task.id]);
    db = run(db, R.updateTask(db, t.task.id, { deadline: '2026-12-11', doDate: TODAY }, T0));
    db = run(db, R.sendToSomeday(db, t.task.id, T0));
    expect(db.tasks[t.task.id].doDate).toBeNull();
    expect(db.tasks[t.task.id].deadline).toBe('2026-12-11');
    expect(V.somedayTasks(db)).toHaveLength(1);
    // 마감이 되면 오늘에도 표시
    expect(V.todayEntries(db, '2026-12-11')).toHaveLength(1);
    db = run(db, R.updateTask(db, t.task.id, { doDate: '2026-12-10' }, T0));
    expect(db.tasks[t.task.id].status).toBe('active');
  });

  it('다른 프로젝트로 옮기면 섹션만 해제된다', () => {
    let db = emptyDb();
    const p1 = R.addProject(db, 'P1', null, T0)!;
    db = run(db, p1.tx);
    const p2 = R.addProject(db, 'P2', null, T0)!;
    db = run(db, p2.tx);
    const s = R.addSection(db, p1.project.id, 'S', T0)!;
    db = run(db, s.tx);
    const t = R.addTask(db, 'x', { kind: 'project', projectId: p1.project.id, sectionId: s.section.id }, T0)!;
    db = run(db, t.tx);
    db = run(db, R.updateTask(db, t.task.id, { doDate: TODAY, notes: 'n' }, T0));
    db = run(db, R.updateTask(db, t.task.id, { projectId: p2.project.id }, T0));
    const after = db.tasks[t.task.id];
    expect(after.sectionId).toBeNull();
    expect(after.doDate).toBe(TODAY);
    expect(after.notes).toBe('n');
  });
});

describe('B1 목록', () => {
  it('오늘 실행일과 오늘 마감을 함께 가진 작업은 한 번만 나오고 완료 후 다시 열 수 있다', () => {
    let db = emptyDb();
    const t = R.addTask(db, 'x', { kind: 'today', today: TODAY }, T0)!;
    db = run(db, t.tx);
    db = run(db, R.updateTask(db, t.task.id, { deadline: TODAY }, T0));
    expect(V.todayEntries(db, TODAY)).toHaveLength(1);
    expect(V.upcomingDays(db, TODAY)).toHaveLength(0);
    db = run(db, R.completeTask(db, t.task.id, T0 + 10));
    expect(V.todayEntries(db, TODAY)).toHaveLength(0);
    expect(V.logbook(db)).toHaveLength(1);
    db = run(db, R.reopenTask(db, t.task.id, T0 + 20));
    const back = db.tasks[t.task.id];
    expect(back.doDate).toBe(TODAY);
    expect(back.deadline).toBe(TODAY);
    expect(V.todayEntries(db, TODAY)).toHaveLength(1);
  });

  it('이월: 지난 실행일의 미완료 작업은 오늘에 이월 n일로 나온다', () => {
    let db = emptyDb();
    const t = R.addTask(db, 'x', { kind: 'today', today: '2026-12-08' }, T0)!;
    db = run(db, t.tx);
    const e = V.todayEntries(db, TODAY);
    expect(e).toHaveLength(1);
    expect(e[0].carriedDays).toBe(1);
    expect(db.tasks[t.task.id].doDate).toBe('2026-12-08'); // 저장값은 바뀌지 않는다
  });

  it('예정: 실행과 마감이 다른 날이면 각각 표시', () => {
    let db = emptyDb();
    const t = R.addTask(db, 'x', { kind: 'inbox' }, T0)!;
    db = run(db, t.tx);
    db = run(db, R.updateTask(db, t.task.id, { doDate: '2026-12-10', deadline: '2026-12-11' }, T0));
    const up = V.upcomingDays(db, TODAY);
    expect(up.map((d) => d.date)).toEqual(['2026-12-10', '2026-12-11']);
    expect(up[0].entries[0].isDo).toBe(true);
    expect(up[1].entries[0].isDeadline).toBe(true);
  });

  it('프로젝트 마감이 더 이르면 유효 마감일로 쓴다', () => {
    let db = emptyDb();
    const p = R.addProject(db, 'P', null, T0)!;
    db = run(db, p.tx);
    db = run(db, R.updateProject(db, p.project.id, { deadline: TODAY }, T0));
    const t = R.addTask(db, 'x', { kind: 'project', projectId: p.project.id }, T0)!;
    db = run(db, t.tx);
    db = run(db, R.updateTask(db, t.task.id, { deadline: '2026-12-20' }, T0));
    expect(V.effectiveDeadline(db, db.tasks[t.task.id])).toBe(TODAY);
    expect(V.todayEntries(db, TODAY)).toHaveLength(1);
  });
});

describe('B3 삭제', () => {
  it('프로젝트를 삭제하면 작업도 함께 휴지통으로 가고 함께 복원된다', () => {
    let db = emptyDb();
    const p = R.addProject(db, 'P', null, T0)!;
    db = run(db, p.tx);
    const a = R.addTask(db, 'a', { kind: 'project', projectId: p.project.id }, T0)!;
    db = run(db, a.tx);
    const b = R.addTask(db, 'b', { kind: 'project', projectId: p.project.id }, T0)!;
    db = run(db, b.tx);
    db = run(db, R.deleteProject(db, p.project.id, T0 + 1));
    const trash = V.trashEntries(db);
    expect(trash).toHaveLength(1);
    expect(trash[0].kind === 'project' && trash[0].tasks.length).toBe(2);
    expect(V.anytimeTasks(db, TODAY)).toHaveLength(0);
    db = run(db, R.restoreProject(db, p.project.id, T0 + 2));
    expect(V.trashEntries(db)).toHaveLength(0);
    expect(V.projectView(db, p.project.id)!.unsectioned).toHaveLength(2);
  });

  it('미리 따로 삭제한 작업은 프로젝트 복원과 함께 돌아오지 않는다', () => {
    let db = emptyDb();
    const p = R.addProject(db, 'P', null, T0)!;
    db = run(db, p.tx);
    const a = R.addTask(db, 'a', { kind: 'project', projectId: p.project.id }, T0)!;
    db = run(db, a.tx);
    db = run(db, R.deleteTask(db, a.task.id, T0 + 1));
    db = run(db, R.deleteProject(db, p.project.id, T0 + 2));
    db = run(db, R.restoreProject(db, p.project.id, T0 + 3));
    expect(db.tasks[a.task.id].deletedAt).not.toBeNull();
  });

  it('영역을 삭제하면 속한 프로젝트와 작업은 남는다', () => {
    let db = emptyDb();
    const ar = R.addArea(db, '업무', T0)!;
    db = run(db, ar.tx);
    const p = R.addProject(db, 'P', ar.area.id, T0)!;
    db = run(db, p.tx);
    const t = R.addTask(db, 't', { kind: 'area', areaId: ar.area.id }, T0)!;
    db = run(db, t.tx);
    db = run(db, R.deleteArea(db, ar.area.id, T0 + 1));
    expect(db.areas[ar.area.id]).toBeUndefined();
    expect(db.tombstones[ar.area.id]).toBeTruthy();
    expect(db.projects[p.project.id].areaId).toBeNull();
    expect(db.tasks[t.task.id].areaId).toBeNull();
    expect(db.tasks[t.task.id].deletedAt).toBeNull();
  });

  it('섹션을 삭제하면 작업은 섹션 없음으로', () => {
    let db = emptyDb();
    const p = R.addProject(db, 'P', null, T0)!;
    db = run(db, p.tx);
    const s = R.addSection(db, p.project.id, 'S', T0)!;
    db = run(db, s.tx);
    const t = R.addTask(db, 't', { kind: 'project', projectId: p.project.id, sectionId: s.section.id }, T0)!;
    db = run(db, t.tx);
    db = run(db, R.deleteSection(db, s.section.id, T0));
    expect(V.projectView(db, p.project.id)!.unsectioned.map((x) => x.id)).toEqual([t.task.id]);
  });

  it('휴지통에서 30일이 지나면 영구 삭제하고 흔적을 남긴다', () => {
    let db = emptyDb();
    const t = R.addTask(db, 't', { kind: 'inbox' }, T0)!;
    db = run(db, t.tx);
    db = run(db, R.deleteTask(db, t.task.id, T0));
    expect(R.purgeTrash(db, T0 + 29 * 86_400_000, 30)).toBeNull();
    db = run(db, R.purgeTrash(db, T0 + 30 * 86_400_000, 30));
    expect(db.tasks[t.task.id]).toBeUndefined();
    expect(db.tombstones[t.task.id].entity).toBe('tasks');
  });

  it('삭제한 작업의 프로젝트가 사라졌으면 복원 시 수신함으로 간다', () => {
    let db = emptyDb();
    const p = R.addProject(db, 'P', null, T0)!;
    db = run(db, p.tx);
    const a = R.addTask(db, 'a', { kind: 'project', projectId: p.project.id }, T0)!;
    db = run(db, a.tx);
    db = run(db, R.deleteTask(db, a.task.id, T0));
    db = run(db, R.deleteProject(db, p.project.id, T0));
    db = run(db, R.restoreTask(db, a.task.id, T0));
    expect(db.tasks[a.task.id].projectId).toBeNull();
    expect(V.inboxTasks(db).map((x) => x.id)).toEqual([a.task.id]);
  });
});

describe('프로젝트 완료', () => {
  function setup() {
    let db = emptyDb();
    const ar = R.addArea(db, 'A', T0)!;
    db = run(db, ar.tx);
    const p = R.addProject(db, 'P', ar.area.id, T0)!;
    db = run(db, p.tx);
    const t = R.addTask(db, 't', { kind: 'project', projectId: p.project.id }, T0)!;
    db = run(db, t.tx);
    db = run(db, R.updateTask(db, t.task.id, { doDate: TODAY }, T0));
    return { db, p: p.project, t: t.task, area: ar.area };
  }
  it('미완료 작업이 남아 있으면 선택 없이 완료할 수 없다', () => {
    const { db, p } = setup();
    expect(R.completeProject(db, p.id, T0)).toBeNull();
  });
  it('남은 작업도 완료', () => {
    const { p, t, ...rest } = setup();
    const db = run(rest.db, R.completeProject(rest.db, p.id, T0, 'completeAll'));
    expect(db.tasks[t.id].completedAt).toBe(T0);
    // 다시 열면 프로젝트도 다시 열린다
    const db2 = run(db, R.reopenTask(db, t.id, T0 + 1));
    expect(db2.projects[p.id].completedAt).toBeNull();
  });
  it('작업을 프로젝트에서 빼기 (날짜와 영역 유지)', () => {
    const { p, t, area, ...rest } = setup();
    const db = run(rest.db, R.completeProject(rest.db, p.id, T0, 'detach'));
    const x = db.tasks[t.id];
    expect(x.projectId).toBeNull();
    expect(x.areaId).toBe(area.id);
    expect(x.doDate).toBe(TODAY);
    expect(x.completedAt).toBeNull();
  });
});

describe('실행 취소', () => {
  it('역 트랜잭션은 삭제를 되돌리고 버전을 계속 올린다', () => {
    let db = emptyDb();
    const p = R.addProject(db, 'P', null, T0)!;
    db = run(db, p.tx);
    const a = R.addTask(db, 'a', { kind: 'project', projectId: p.project.id }, T0)!;
    db = run(db, a.tx);
    const before = db;
    const tx = R.deleteProject(db, p.project.id, T0 + 1)!;
    const after = applyTx(db, tx);
    const inv = invertTx(before, after, tx, T0 + 2);
    const back = applyTx(after, inv);
    expect(back.projects[p.project.id].deletedAt).toBeNull();
    expect(back.tasks[a.task.id].deletedAt).toBeNull();
    expect(back.tasks[a.task.id].rev).toBe(3);
  });

  it('새로 만든 항목의 실행 취소는 삭제 흔적을 남긴다', () => {
    const db = emptyDb();
    const a = R.addTask(db, 'a', { kind: 'inbox' }, T0)!;
    const after = applyTx(db, a.tx);
    const back = applyTx(after, invertTx(db, after, a.tx, T0 + 1));
    expect(back.tasks[a.task.id]).toBeUndefined();
    expect(back.tombstones[a.task.id]).toBeTruthy();
  });

  it('영역 삭제를 되돌리면 흔적이 지워진다', () => {
    let db = emptyDb();
    const ar = R.addArea(db, 'A', T0)!;
    db = run(db, ar.tx);
    const tx = R.deleteArea(db, ar.area.id, T0)!;
    const after = applyTx(db, tx);
    const back = applyTx(after, invertTx(db, after, tx, T0 + 1));
    expect(back.areas[ar.area.id].name).toBe('A');
    expect(back.tombstones[ar.area.id]).toBeUndefined();
  });
});

describe('순서 바꾸기', () => {
  it('드래그 없이 위/아래로 옮긴다', () => {
    let db = emptyDb();
    const ids: string[] = [];
    for (const n of ['a', 'b', 'c']) {
      const r = R.addTask(db, n, { kind: 'inbox' }, T0)!;
      db = run(db, r.tx);
      ids.push(r.task.id);
    }
    db = run(db, R.moveInList(db, ids, ids[2], -1, T0));
    expect(V.inboxTasks(db).map((t) => t.title)).toEqual(['a', 'c', 'b']);
    expect(R.moveInList(db, ids, ids[0], -1, T0)).toBeNull();
  });
});
