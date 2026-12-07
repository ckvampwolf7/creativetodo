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
