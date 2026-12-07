import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { applyTx } from '../domain/db';
import * as R from '../domain/rules';
import { IdbStore } from './idbStore';

const T0 = Date.UTC(2026, 11, 9, 1, 0);

describe('IndexedDB 저장소', () => {
  it('저장 후 다시 열면 그대로 복원되고 변경 내역이 쌓인다', async () => {
    const store = new IdbStore('test-roundtrip');
    let db = await store.load();
    const a = R.addTask(db, '샘플 발주', { kind: 'today', today: '2026-12-09' }, T0)!;
    db = applyTx(db, a.tx);
    await store.commit(a.tx);
    const area = R.addArea(db, '업무', T0)!;
    db = applyTx(db, area.tx);
    await store.commit(area.tx);
    const del = R.deleteArea(db, area.area.id, T0 + 1)!;
    db = applyTx(db, del);
    await store.commit(del);

    const reopened = await new IdbStore('test-roundtrip').load();
    expect(reopened.tasks).toEqual(db.tasks);
    expect(reopened.areas).toEqual({});
    expect(reopened.tombstones[area.area.id]).toBeTruthy();
    expect(await store.pendingChangeCount()).toBe(3);
  });

  it('전체 교체', async () => {
    const store = new IdbStore('test-replace');
    let db = await store.load();
    const a = R.addTask(db, 'a', { kind: 'inbox' }, T0)!;
    await store.commit(a.tx);
    db = applyTx(db, a.tx);
    const empty = { ...db, tasks: {} };
    await store.replaceAll(empty, 'r1', T0);
    expect(Object.keys((await store.load()).tasks)).toHaveLength(0);
  });
});

describe('A6 업데이트: 이전 버전 데이터', () => {
  it('1단계(IndexedDB v1, 데이터 v1) 저장소를 새 버전으로 열면 모든 항목이 같은 ID 로 남고 이어서 쓸 수 있다', async () => {
    const { openDB } = await import('idb');
    const { emptyDb } = await import('../domain/db');
    // 1단계 코드가 만든 구조 그대로
    let old = emptyDb();
    const a = R.addTask(old, '샘플 발주', { kind: 'today', today: '2026-12-09' }, T0)!;
    old = applyTx(old, a.tx);
    const area = R.addArea(old, '업무', T0 + 1)!;
    old = applyTx(old, area.tx);
    const p = R.addProject(old, '신상품 출시', area.area.id, T0 + 2)!;
    old = applyTx(old, p.tx);
    const gone = R.addTask(old, '지운 작업', { kind: 'inbox' }, T0 + 3)!;
    old = applyTx(old, gone.tx);
    old = applyTx(old, R.deleteTask(old, gone.task.id, T0 + 4)!);
    const v1 = await openDB('test-upgrade', 1, {
      upgrade(db) {
        for (const e of ['tasks', 'projects', 'areas', 'sections']) db.createObjectStore(e, { keyPath: 'id' });
        db.createObjectStore('tombstones', { keyPath: 'id' });
        db.createObjectStore('meta');
        db.createObjectStore('changes', { keyPath: 'seq', autoIncrement: true });
      },
    });
    for (const e of ['tasks', 'projects', 'areas'] as const) for (const r of Object.values(old[e])) await v1.put(e, r);
    for (const tb of Object.values(old.tombstones)) await v1.put('tombstones', tb);
    await v1.put('meta', old.settings, 'settings');
    await v1.put('meta', 1, 'schemaVersion');
    v1.close();

    const store = new IdbStore('test-upgrade');
    let db = await store.load();
    expect(db.tasks).toEqual(old.tasks);
    expect(db.projects).toEqual(old.projects);
    expect(db.areas).toEqual(old.areas);
    expect(db.tombstones).toEqual(old.tombstones);
    expect(db.settings).toEqual(old.settings);
    expect(db.timeBlocks).toEqual({});
    expect(db.events).toEqual({});

    // 새 기능(시간 블록)을 쓰고 다시 열어도 남는다
    const block = R.setBlock(db, a.task.id, T0 + 3_600_000, T0 + 7_200_000, T0 + 10)!;
    db = applyTx(db, block);
    await store.commit(block);
    const again = await new IdbStore('test-upgrade').load();
    expect(again.timeBlocks[a.task.id]?.start).toBe(T0 + 3_600_000);
    expect(again.tasks[a.task.id]?.title).toBe('샘플 발주');
  });
});
