import { describe, expect, it } from 'vitest';
import { applyTx, emptyDb, invertTx } from './db';
import * as R from './rules';
import * as V from './views';
import type { Db, Tx } from './types';
import { fromZoned } from './zoned';

const TZ = 'Asia/Seoul';
const WED = '2026-12-09';
const T0 = Date.UTC(2026, 11, 8, 1, 0);

function run(db: Db, tx: Tx | null | undefined): Db {
  expect(tx).toBeTruthy();
  return applyTx(db, tx!);
}

/** 실행 취소: 화면과 같은 방식으로 역 트랜잭션을 적용한다 */
function undo(before: Db, after: Db, tx: Tx, now: number): Db {
  return applyTx(after, invertTx(before, after, tx, now));
}

function withChecklist(db: Db, taskId: string, titles: string[]): Db {
  for (const title of titles) db = run(db, R.addChecklistItem(db, taskId, title, T0)!.tx);
  return db;
}

describe('체크리스트', () => {
  it('추가·체크·이름 바꾸기·순서 바꾸기·삭제', () => {
    let db = emptyDb(TZ);
    const t = R.addTask(db, '출장 준비', { kind: 'anytime' }, T0)!;
    db = run(db, t.tx);
    expect(R.addChecklistItem(db, t.task.id, '   ', T0)).toBeNull();
    db = withChecklist(db, t.task.id, ['여권', '충전기', '우산']);
    const [a, b, c] = db.tasks[t.task.id].checklist;
    db = run(db, R.toggleChecklistItem(db, t.task.id, b.id, T0));
    db = run(db, R.renameChecklistItem(db, t.task.id, c.id, ' 접이식  우산 ', T0));
    db = run(db, R.moveChecklistItem(db, t.task.id, c.id, -1, T0));
    expect(R.moveChecklistItem(db, t.task.id, a.id, -1, T0)).toBeNull();
    expect(db.tasks[t.task.id].checklist.map((x) => [x.title, x.done])).toEqual([
      ['여권', false],
      ['접이식 우산', false],
      ['충전기', true],
    ]);
    db = run(db, R.removeChecklistItem(db, t.task.id, a.id, T0));
    expect(db.tasks[t.task.id].checklist.map((x) => x.title)).toEqual(['접이식 우산', '충전기']);
  });
});

describe('E3 전환', () => {
  it('메모·마감·체크리스트 3개(1개 완료)인 작업 → 문서·마감이 있는 프로젝트와 작업 3개(1개 완료). 실행 취소로 복원', () => {
    let db = emptyDb(TZ);
    const area = R.addArea(db, '업무', T0)!;
    db = run(db, area.tx);
    const t = R.addTask(db, '신상품 출시', { kind: 'area', areaId: area.area.id }, T0, '## 목표\n- 3월 출시')!;
    db = run(db, t.tx);
    db = run(db, R.updateTask(db, t.task.id, { deadline: '2026-12-31' }, T0));
    db = withChecklist(db, t.task.id, ['시장 조사', '포장 디자인', '가격 결정']);
    db = run(db, R.toggleChecklistItem(db, t.task.id, db.tasks[t.task.id].checklist[0].id, T0));
    const before = db;

    const now = T0 + 60_000;
    const r = R.convertToProject(db, t.task.id, now)!;
    db = run(db, r.tx);
    const p = db.projects[r.project.id];
    expect(p.name).toBe('신상품 출시');
    expect(p.doc).toBe('## 목표\n- 3월 출시');
    expect(p.deadline).toBe('2026-12-31');
    expect(p.areaId).toBe(area.area.id);
    expect(p.features).toContain('doc');
    // 실행일이 없으므로 원래 작업은 프로젝트가 대신한다
    expect(db.tasks[t.task.id]).toBeUndefined();
    const view = V.projectView(db, p.id)!;
    expect(view.unsectioned.map((x) => x.title)).toEqual(['포장 디자인', '가격 결정']);
    expect(view.completed.map((x) => x.title)).toEqual(['시장 조사']);
    // 프로젝트 작업은 영역을 직접 갖지 않는다
    for (const x of [...view.unsectioned, ...view.completed]) {
      expect(x.areaId).toBeNull();
      expect(V.taskAreaId(db, x)).toBe(area.area.id);
      expect(V.effectiveDeadline(db, x)).toBe('2026-12-31');
    }

    // 실행 취소: 전환 전 상태
    const restored = undo(before, db, r.tx, now + 1000);
    expect(restored.projects[p.id]).toBeUndefined();
    expect(Object.values(restored.tasks).filter((x) => x.projectId === p.id)).toHaveLength(0);
    const orig = restored.tasks[t.task.id];
    expect(orig.title).toBe('신상품 출시');
    expect(orig.notes).toBe('## 목표\n- 3월 출시');
    expect(orig.checklist.map((c) => [c.title, c.done])).toEqual([
      ['시장 조사', true],
      ['포장 디자인', false],
      ['가격 결정', false],
    ]);
    expect(restored.tombstones[t.task.id]).toBeUndefined();
  });

  it('프로젝트 안의 작업을 전환하면 그 프로젝트의 영역을 따른다', () => {
    let db = emptyDb(TZ);
    const area = R.addArea(db, '개인', T0)!;
    db = run(db, area.tx);
    const parent = R.addProject(db, '이사', area.area.id, T0)!;
    db = run(db, parent.tx);
    const t = R.addTask(db, '가구 정리', { kind: 'project', projectId: parent.project.id }, T0)!;
    db = run(db, t.tx);
    const r = R.convertToProject(db, t.task.id, T0)!;
    db = run(db, r.tx);
    expect(db.projects[r.project.id].areaId).toBe(area.area.id);
    expect(db.projects[r.project.id].features).toEqual([]);
  });

  it('완료한 작업은 전환하지 않는다', () => {
    let db = emptyDb(TZ);
    const t = R.addTask(db, 'x', { kind: 'anytime' }, T0)!;
    db = run(db, t.tx);
    db = run(db, R.completeTask(db, t.task.id, T0));
    expect(R.convertToProject(db, t.task.id, T0)).toBeNull();
  });
});

describe('E4 일정 보존', () => {
  it('수요일 14:00~15:00 블록이 있는 작업 → 같은 ID·시각으로 프로젝트의 첫 작업', () => {
    let db = emptyDb(TZ);
    const t = R.addTask(db, '촬영 준비', { kind: 'anytime' }, T0, '소품 목록')!;
    db = run(db, t.tx);
    db = withChecklist(db, t.task.id, ['조명', '배경지']);
    const start = fromZoned(WED, 14 * 60, TZ);
    const end = fromZoned(WED, 15 * 60, TZ);
    db = run(db, R.setBlock(db, t.task.id, start, end, T0));
    const before = db;

    const r = R.convertToProject(db, t.task.id, T0 + 1)!;
    db = run(db, r.tx);
    const first = db.tasks[t.task.id];
    expect(first.projectId).toBe(r.project.id);
    expect(first.doDate).toBe(WED);
    expect(first.durationMin).toBe(60);
    expect(first.checklist).toEqual([]);
    expect(first.notes).toBe('');
    expect(db.timeBlocks[t.task.id]).toMatchObject({ start, end });
    expect(db.projects[r.project.id].doc).toBe('소품 목록');
    const view = V.projectView(db, r.project.id)!;
    expect(view.unsectioned.map((x) => x.id)[0]).toBe(t.task.id);
    expect(view.unsectioned.map((x) => x.title)).toEqual(['촬영 준비', '조명', '배경지']);

    const restored = undo(before, db, r.tx, T0 + 2);
    expect(restored.tasks[t.task.id].projectId).toBeNull();
    expect(restored.tasks[t.task.id].checklist).toHaveLength(2);
    expect(restored.timeBlocks[t.task.id]).toMatchObject({ start, end });
    expect(restored.projects[r.project.id]).toBeUndefined();
  });

  it('실행일만 있어도 원래 작업을 남긴다', () => {
    let db = emptyDb(TZ);
    const t = R.addTask(db, '보고서', { kind: 'today', today: WED }, T0)!;
    db = run(db, t.tx);
    const r = R.convertToProject(db, t.task.id, T0)!;
    db = run(db, r.tx);
    expect(db.tasks[t.task.id].doDate).toBe(WED);
    expect(V.todayEntries(db, WED).map((e) => e.task.id)).toEqual([t.task.id]);
  });
});

describe('E5 붙이기', () => {
  function setup() {
    let db = emptyDb(TZ);
    const p = R.addProject(db, '가을 캠페인', null, T0)!;
    db = run(db, p.tx);
    const s1 = R.addSection(db, p.project.id, '준비', T0)!;
    db = run(db, s1.tx);
    const s2 = R.addSection(db, p.project.id, '진행', T0)!;
    db = run(db, s2.tx);
    const ids: string[] = [];
    for (const title of ['배너', '문구', '예산']) {
      const t = R.addTask(db, title, { kind: 'project', projectId: p.project.id, sectionId: s1.section.id }, T0, `${title} 메모`)!;
      db = run(db, t.tx);
      ids.push(t.task.id);
    }
    const c = R.addTask(db, '촬영', { kind: 'project', projectId: p.project.id, sectionId: s2.section.id }, T0)!;
    db = run(db, c.tx);
    ids.push(c.task.id);
    return { db, pid: p.project.id, s1: s1.section.id, s2: s2.section.id, ids };
  }

  it('보드에서 카드를 옮기면 섹션과 순서만 바뀐다', () => {
    let { db, pid, s1, s2, ids } = setup();
    const [banner, copy, budget, shoot] = ids;
    db = run(db, R.updateTask(db, copy, { doDate: '2026-12-10', deadline: '2026-12-12' }, T0));
    const start = fromZoned('2026-12-10', 10 * 60, TZ);
    db = run(db, R.setBlock(db, copy, start, start + 30 * 60_000, T0));
    const before = db.tasks[copy];

    // ‘문구’를 ‘진행’ 열의 ‘촬영’ 앞으로
    const tx = R.moveOnBoard(db, copy, s2, shoot, T0 + 5)!;
    db = run(db, tx);
    const after = db.tasks[copy];
    expect(after.sectionId).toBe(s2);
    const { sectionId: _a, order: _b, updatedAt: _c, rev: _d, ...restAfter } = after;
    const { sectionId: _e, order: _f, updatedAt: _g, rev: _h, ...restBefore } = before;
    expect(restAfter).toEqual(restBefore);
    expect(db.timeBlocks[copy].start).toBe(start);
    // 바뀐 레코드는 작업뿐 (블록·프로젝트는 그대로)
    expect(new Set(tx.puts.map((p) => p.entity))).toEqual(new Set(['tasks']));
    const view = V.projectView(db, pid)!;
    expect(view.sections.find((s) => s.section.id === s1)!.tasks.map((t) => t.id)).toEqual([banner, budget]);
    expect(view.sections.find((s) => s.section.id === s2)!.tasks.map((t) => t.id)).toEqual([copy, shoot]);

    // ‘섹션 없음’ 열 끝으로
    db = run(db, R.moveOnBoard(db, banner, null, null, T0 + 6));
    expect(V.projectView(db, pid)!.unsectioned.map((t) => t.id)).toEqual([banner]);
    expect(db.tasks[banner].notes).toBe('배너 메모');
  });

  it('다른 프로젝트의 섹션으로는 옮기지 않는다', () => {
    let { db, ids } = setup();
    const other = R.addProject(db, '다른', null, T0)!;
    db = run(db, other.tx);
    const s = R.addSection(db, other.project.id, 'x', T0)!;
    db = run(db, s.tx);
    expect(R.moveOnBoard(db, ids[0], s.section.id, null, T0)).toBeNull();
  });

  it('기능을 숨겼다 다시 켜도 문서·섹션·담당자가 남는다', () => {
    let { db, pid, ids } = setup();
    for (const f of ['doc', 'board', 'assignees'] as const) db = run(db, R.setProjectFeature(db, pid, f, true, T0));
    expect(db.projects[pid].features).toEqual(['doc', 'board', 'assignees']);
    db = run(db, R.updateProject(db, pid, { doc: '# 캠페인\n[링크](https://example.com)' }, T0));
    db = run(db, R.setAssignee(db, ids[0], ' 민지 ', T0));
    db = run(db, R.setAssignee(db, ids[3], '도윤', T0));
    expect(V.assigneesOf(db, pid)).toEqual(['도윤', '민지']);

    for (const f of ['doc', 'board', 'assignees'] as const) db = run(db, R.setProjectFeature(db, pid, f, false, T0));
    expect(db.projects[pid].features).toEqual([]);
    for (const f of ['assignees', 'doc', 'board'] as const) db = run(db, R.setProjectFeature(db, pid, f, true, T0));
    expect(db.projects[pid].features).toEqual(['doc', 'board', 'assignees']);
    expect(db.projects[pid].doc).toBe('# 캠페인\n[링크](https://example.com)');
    expect(db.tasks[ids[0]].assignee).toBe('민지');
    expect(V.sectionsOf(db, pid)).toHaveLength(2);

    db = run(db, R.setAssignee(db, ids[0], '  ', T0));
    expect(db.tasks[ids[0]].assignee).toBeNull();
  });
});

describe('검색', () => {
  it('작업·프로젝트·약속의 제목과 메모를 찾고 휴지통은 제외한다', () => {
    let db = emptyDb(TZ);
    const a = R.addTask(db, '포장재 견적', { kind: 'inbox' }, T0, '세 곳 비교')!;
    db = run(db, a.tx);
    const b = R.addTask(db, '배송 확인', { kind: 'inbox' }, T0, '포장 상태도 확인')!;
    db = run(db, b.tx);
    const c = R.addTask(db, '포장 버린 것', { kind: 'inbox' }, T0)!;
    db = run(db, c.tx);
    db = run(db, R.deleteTask(db, c.task.id, T0));
    const p = R.addProject(db, '신상품', null, T0)!;
    db = run(db, p.tx);
    db = run(db, R.updateProject(db, p.project.id, { doc: '포장 디자인 시안' }, T0));
    const ev = R.addEvent(db, { title: '포장 업체 미팅', start: T0, end: T0 + 3_600_000, repeat: null }, T0)!;
    db = run(db, ev.tx);

    const hits = V.search(db, '포장');
    const ids = hits.map((h) => (h.kind === 'task' ? h.task.id : h.kind === 'project' ? h.project.id : h.event.id));
    expect(ids).toHaveLength(4);
    expect(ids).not.toContain(c.task.id);
    // 제목에 맞은 것이 먼저
    expect(hits.slice(0, 2).every((h) => h.inTitle)).toBe(true);
    expect(hits.slice(2).every((h) => !h.inTitle)).toBe(true);

    // 여러 단어는 모두 포함해야 한다, 대소문자 무시
    expect(V.search(db, '포장 견적').map((h) => h.kind)).toEqual(['task']);
    expect(V.search(db, '   ')).toEqual([]);
    db = run(db, R.updateTask(db, a.task.id, { notes: 'Supplier A' }, T0));
    expect(V.search(db, 'supplier').length).toBe(1);
  });
});

describe('약속 다음 회차 (검색에서 열기)', () => {
  it('반복 약속은 오늘 이후 첫 회차, 한 번 약속은 그 날짜', async () => {
    const { nextOccurrence } = await import('./schedule');
    let db = emptyDb(TZ);
    // 2026-12-07(월) 10:00 매주 월·목
    const start = fromZoned('2026-12-07', 10 * 60, TZ);
    const ev = R.addEvent(db, { title: '주간 회의', start, end: start + 3_600_000, repeat: { weekdays: [1, 4], until: null } }, T0)!;
    db = run(db, ev.tx);
    expect(nextOccurrence(db.events[ev.event.id], WED, TZ).date).toBe('2026-12-10');
    const once = R.addEvent(db, { title: '치과', start, end: start + 1_800_000, repeat: null }, T0)!;
    db = run(db, once.tx);
    expect(nextOccurrence(db.events[once.event.id], WED, TZ).date).toBe('2026-12-07');
  });
});
