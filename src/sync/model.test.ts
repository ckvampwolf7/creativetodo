import { describe, expect, it } from 'vitest';
import { applyTx, emptyDb, invertTx } from '../domain/db';
import * as R from '../domain/rules';
import type { Db, Tx } from '../domain/types';
import { Hlc } from './clock';
import { applyOps, applyRemote, dbFromReplicas, liveCounts, mergeLocal, opsForTx, repairTx, restoreTx, snapshotOps, type Op, type Replicas } from './model';

const T0 = Date.UTC(2026, 11, 9, 1, 0);
const MIN = 60_000;

interface Row {
  seq: number;
  tx_id: string;
  device_id: string;
  ops: Op[];
}

/** 서버 기록 흉내 (push_txs / pull_txs 와 같은 규칙) */
class FakeServer {
  log: Row[] = [];
  push(device: string, txs: { tx_id: string; ops: Op[] }[]) {
    for (const t of txs) {
      if (this.log.some((r) => r.tx_id === t.tx_id)) continue;
      this.log.push({ seq: this.log.length + 1, tx_id: t.tx_id, device_id: device, ops: t.ops });
    }
  }
  pull(since: number) {
    return this.log.filter((r) => r.seq > since);
  }
}

class Device {
  db: Db;
  reps: Replicas = {};
  hlc: Hlc;
  outbox: { tx_id: string; ops: Op[] }[] = [];
  cursor = 0;
  t = T0;
  online = true;
  /** 마지막 실행 취소용 */
  last?: { before: Db; after: Db; tx: Tx };

  constructor(
    readonly name: string,
    readonly server: FakeServer,
    db: Db = emptyDb('Asia/Seoul'),
    clockSkew = 0,
  ) {
    this.db = db;
    this.hlc = new Hlc(name, 0, () => this.t + clockSkew);
  }

  commit(tx: Tx) {
    const before = this.db;
    this.db = applyTx(before, tx);
    this.last = { before, after: this.db, tx };
    const ops = opsForTx(before, this.db, tx, this.reps, this.hlc.now());
    if (ops.length) {
      this.reps = applyOps(this.reps, ops).reps;
      this.outbox.push({ tx_id: tx.id, ops });
    }
  }

  run(fn: (db: Db, now: number) => Tx | { tx: Tx } | null | undefined) {
    this.t += 1000;
    const r = fn(this.db, this.t);
    expect(r).toBeTruthy();
    this.commit('tx' in r! ? r.tx : (r as Tx));
  }

  undo() {
    this.t += 1000;
    const { before, after, tx } = this.last!;
    this.commit(invertTx(before, after, tx, this.t));
  }

  /** 처음 켤 때 합치기: 계정 데이터를 모두 받아 기기 데이터와 합친다 */
  enable() {
    const rows = this.server.pull(0);
    this.cursor = this.server.log.length;
    const remote = applyOps({}, rows.flatMap((r) => r.ops)).reps;
    const m = mergeLocal(this.db, remote, this.name, this.t);
    this.reps = m.reps;
    if (m.tx) this.db = applyTx(this.db, m.tx);
    if (m.ops.length) this.outbox.push({ tx_id: `snap-${this.name}`, ops: m.ops });
  }

  sync() {
    if (!this.online) return;
    this.t += 100;
    this.server.push(this.name, this.outbox);
    this.outbox = [];
    const rows = this.server.pull(this.cursor);
    this.cursor = this.server.log.length;
    const remote = rows.filter((r) => r.device_id !== this.name);
    const res = applyRemote(this.db, this.reps, remote, this.t);
    this.hlc.observe(res.maxClock);
    this.reps = res.reps;
    if (res.tx) this.db = applyTx(this.db, res.tx);
    const fix = repairTx(this.db, this.t);
    if (fix) {
      this.commit(fix);
      this.server.push(this.name, this.outbox);
      this.outbox = [];
      this.cursor = this.server.log.length;
    }
  }
}

/** 기기마다 다른 값(updatedAt·rev)을 빼고 비교 */
function shape(db: Db) {
  const strip = (m: Record<string, object>) =>
    Object.fromEntries(
      Object.entries(m)
        .sort(([a], [b]) => (a < b ? -1 : 1))
        .map(([k, v]) => {
          const { updatedAt: _u, rev: _r, ...rest } = v as Record<string, unknown>;
          void _u;
          void _r;
          if (!rest.conflicts) delete rest.conflicts;
          return [k, rest];
        }),
    );
  return {
    tasks: strip(db.tasks),
    projects: strip(db.projects),
    areas: strip(db.areas),
    sections: strip(db.sections),
    timeBlocks: strip(db.timeBlocks),
    events: strip(db.events),
    planning: [db.settings.timeZone, db.settings.dayStart, db.settings.dayEnd, db.settings.workDays],
  };
}

function pair() {
  const server = new FakeServer();
  const a = new Device('devA', server);
  const b = new Device('devB', server);
  a.enable();
  b.enable();
  a.sync();
  b.sync();
  a.sync();
  return { server, a, b };
}

const onlyTask = (d: Device) => Object.values(d.db.tasks)[0];

describe('S1 전달', () => {
  it('한 기기에서 추가한 작업이 다른 기기에 같은 ID 로 나온다', () => {
    const { a, b } = pair();
    a.run((db, now) => R.addTask(db, '견적 요청', { kind: 'inbox' }, now, '메모'));
    a.sync();
    b.sync();
    const ta = onlyTask(a);
    const tb = onlyTask(b);
    expect(tb.id).toBe(ta.id);
    expect(tb.title).toBe('견적 요청');
    expect(tb.notes).toBe('메모');
    expect(shape(b.db)).toEqual(shape(a.db));
  });

  it('같은 묶음을 두 번 받아도 결과가 같다 (재전송 안전)', () => {
    const { server, a, b } = pair();
    a.run((db, now) => R.addTask(db, 'x', { kind: 'inbox' }, now));
    a.sync();
    b.sync();
    const before = shape(b.db);
    const res = applyRemote(b.db, b.reps, server.log, b.t);
    expect(res.tx).toBeNull();
    expect(shape(b.db)).toEqual(before);
  });
});

describe('S2 동시 편집', () => {
  it('오프라인에서 서로 다른 값을 고치면 둘 다 남는다', () => {
    const { a, b } = pair();
    a.run((db, now) => R.addTask(db, '보고서', { kind: 'inbox' }, now));
    a.sync();
    b.sync();
    const id = onlyTask(a).id;
    a.online = b.online = false;
    a.run((db, now) => R.updateTask(db, id, { deadline: '2026-12-20' }, now));
    b.run((db, now) => R.updateTask(db, id, { notes: '표 추가' }, now));
    a.online = b.online = true;
    a.sync();
    b.sync();
    a.sync();
    for (const d of [a, b]) {
      expect(d.db.tasks[id].deadline).toBe('2026-12-20');
      expect(d.db.tasks[id].notes).toBe('표 추가');
      expect(d.db.tasks[id].conflicts).toBeUndefined();
    }
    expect(shape(a.db)).toEqual(shape(b.db));
  });

  it('같은 메모를 고치면 나중 글이 이기고 밀린 글은 충돌 사본으로 남는다. 사본을 지우면 양쪽에서 사라진다', () => {
    const { a, b } = pair();
    a.run((db, now) => R.addTask(db, '보고서', { kind: 'inbox' }, now, '처음'));
    a.sync();
    b.sync();
    const id = onlyTask(a).id;
    a.online = b.online = false;
    a.run((db, now) => R.updateTask(db, id, { notes: 'A 의 글' }, now));
    b.t = a.t + 5000; // B 가 나중에 고친다
    b.run((db, now) => R.updateTask(db, id, { notes: 'B 의 글' }, now));
    a.online = b.online = true;
    a.sync();
    b.sync();
    a.sync();
    for (const d of [a, b]) {
      expect(d.db.tasks[id].notes).toBe('B 의 글');
      expect(d.db.tasks[id].conflicts?.map((c) => c.text)).toEqual(['A 의 글']);
    }
    // A 에서 사본 지우기
    const c = a.db.tasks[id].conflicts![0].c;
    a.run((db, now) => R.resolveConflict(db, 'tasks', id, c, false, now));
    a.sync();
    b.sync();
    for (const d of [a, b]) {
      expect(d.db.tasks[id].notes).toBe('B 의 글');
      expect(d.db.tasks[id].conflicts).toBeUndefined();
    }
  });

  it('사본으로 바꾸면 그 글이 남고 사본은 사라진다', () => {
    const { a, b } = pair();
    a.run((db, now) => R.addTask(db, '보고서', { kind: 'inbox' }, now, '처음'));
    a.sync();
    b.sync();
    const id = onlyTask(a).id;
    a.online = b.online = false;
    a.run((db, now) => R.updateTask(db, id, { notes: 'A 의 글' }, now));
    b.t = a.t + 5000;
    b.run((db, now) => R.updateTask(db, id, { notes: 'B 의 글' }, now));
    a.online = b.online = true;
    a.sync();
    b.sync();
    a.sync();
    const c = b.db.tasks[id].conflicts![0].c;
    b.run((db, now) => R.resolveConflict(db, 'tasks', id, c, true, now));
    b.sync();
    a.sync();
    for (const d of [a, b]) {
      expect(d.db.tasks[id].notes).toBe('A 의 글');
      expect(d.db.tasks[id].conflicts).toBeUndefined();
    }
  });

  it('충돌 사본이 있어도 메모를 계속 고칠 수 있고 사본은 그대로 남는다', () => {
    const { a, b } = pair();
    a.run((db, now) => R.addTask(db, '보고서', { kind: 'inbox' }, now, '처음'));
    a.sync();
    b.sync();
    const id = onlyTask(a).id;
    a.online = b.online = false;
    a.run((db, now) => R.updateTask(db, id, { notes: 'A' }, now));
    b.t = a.t + 5000;
    b.run((db, now) => R.updateTask(db, id, { notes: 'B' }, now));
    a.online = b.online = true;
    a.sync();
    b.sync();
    a.sync();
    a.run((db, now) => R.updateTask(db, id, { notes: 'B 고침' }, now));
    a.sync();
    b.sync();
    for (const d of [a, b]) {
      expect(d.db.tasks[id].notes).toBe('B 고침');
      expect(d.db.tasks[id].conflicts?.map((x) => x.text)).toEqual(['A']);
    }
  });

  it('같은 값을 고치면 서버 보정 시각으로 나중 것이 이긴다 (기기 시계가 틀려도)', () => {
    const server = new FakeServer();
    const a = new Device('devA', server);
    const b = new Device('devB', server, emptyDb('Asia/Seoul'), -10 * MIN); // B 시계가 10분 느리다
    b.hlc.offset = 10 * MIN; // 서버와의 차이를 보정한 값
    a.enable();
    b.enable();
    a.sync();
    b.sync();
    a.run((db, now) => R.addTask(db, '처음', { kind: 'inbox' }, now));
    a.sync();
    b.sync();
    const id = onlyTask(a).id;
    a.online = b.online = false;
    a.run((db, now) => R.updateTask(db, id, { title: 'A 제목' }, now));
    b.t = a.t + 2000;
    b.run((db, now) => R.updateTask(db, id, { title: 'B 제목' }, now));
    a.online = b.online = true;
    a.sync();
    b.sync();
    a.sync();
    expect(a.db.tasks[id].title).toBe('B 제목');
    expect(b.db.tasks[id].title).toBe('B 제목');
  });

  it('실행일·시간 블록·소요 분은 한 묶음으로 나중 쪽이 통째로 이긴다', () => {
    const { a, b } = pair();
    a.run((db, now) => R.addTask(db, '작업', { kind: 'inbox' }, now));
    a.sync();
    b.sync();
    const id = onlyTask(a).id;
    const day1 = Date.UTC(2026, 11, 10, 1, 0); // 서울 10시
    const day2 = Date.UTC(2026, 11, 11, 5, 0);
    a.online = b.online = false;
    a.run((db, now) => R.setBlock(db, id, day1, day1 + 30 * MIN, now));
    b.t = a.t + 5000;
    b.run((db, now) => R.setBlock(db, id, day2, day2 + 90 * MIN, now));
    a.online = b.online = true;
    a.sync();
    b.sync();
    a.sync();
    for (const d of [a, b]) {
      expect(d.db.tasks[id].doDate).toBe('2026-12-11');
      expect(d.db.tasks[id].durationMin).toBe(90);
      expect(d.db.timeBlocks[id].start).toBe(day2);
    }
    expect(shape(a.db)).toEqual(shape(b.db));
  });

  it('분류·영역·프로젝트·섹션은 한 묶음이다', () => {
    const { a, b } = pair();
    a.run((db, now) => R.addArea(db, '업무', now));
    a.run((db, now) => R.addProject(db, '출시', null, now));
    a.run((db, now) => R.addTask(db, '작업', { kind: 'inbox' }, now));
    a.sync();
    b.sync();
    const id = Object.values(a.db.tasks)[0].id;
    const areaId = Object.values(a.db.areas)[0].id;
    const projectId = Object.values(a.db.projects)[0].id;
    a.online = b.online = false;
    a.run((db, now) => R.updateTask(db, id, { areaId }, now));
    b.t = a.t + 5000;
    b.run((db, now) => R.updateTask(db, id, { projectId }, now));
    a.online = b.online = true;
    a.sync();
    b.sync();
    a.sync();
    for (const d of [a, b]) {
      expect(d.db.tasks[id].projectId).toBe(projectId);
      expect(d.db.tasks[id].areaId).toBeNull();
    }
  });

  it('같은 시간에 둘 다 일정을 잡으면 둘 다 남는다 (자동 재배치 없음)', () => {
    const { a, b } = pair();
    a.run((db, now) => R.addTask(db, '하나', { kind: 'inbox' }, now));
    a.run((db, now) => R.addTask(db, '둘', { kind: 'inbox' }, now));
    a.sync();
    b.sync();
    const [x, y] = Object.values(a.db.tasks).map((t) => t.id);
    const s = Date.UTC(2026, 11, 10, 1, 0);
    a.online = b.online = false;
    a.run((db, now) => R.setBlock(db, x, s, s + 60 * MIN, now));
    b.run((db, now) => R.setBlock(db, y, s, s + 60 * MIN, now));
    a.online = b.online = true;
    a.sync();
    b.sync();
    a.sync();
    for (const d of [a, b]) {
      expect(d.db.timeBlocks[x].start).toBe(s);
      expect(d.db.timeBlocks[y].start).toBe(s);
    }
  });
});

describe('S3 묶음 변경과 실행 취소', () => {
  it('여러 작업을 한 번에 옮기고 되돌리면 다른 기기에도 그대로 반영된다', () => {
    const { a, b } = pair();
    const s = Date.UTC(2026, 11, 10, 1, 0);
    for (const n of ['1', '2', '3']) a.run((db, now) => R.addTask(db, n, { kind: 'inbox' }, now));
    const ids = Object.values(a.db.tasks).map((t) => t.id);
    ids.forEach((id, i) => a.run((db, now) => R.setBlock(db, id, s + i * 60 * MIN, s + (i + 1) * 60 * MIN, now)));
    a.sync();
    b.sync();
    // 한 트랜잭션으로 세 블록을 모두 하루 뒤로
    a.run((db, now) => {
      let d = db;
      const txs: Tx[] = [];
      for (const id of ids) {
        const blk = d.timeBlocks[id];
        const tx = R.setBlock(d, id, blk.start + 24 * 60 * MIN, blk.end + 24 * 60 * MIN, now)!;
        txs.push(tx);
        d = applyTx(d, tx);
      }
      return { id: 'batch', at: now, puts: txs.flatMap((t) => t.puts), removes: [], tombstones: [], settings: undefined };
    });
    expect(a.outbox.at(-1)!.ops.length).toBeGreaterThanOrEqual(6);
    a.sync();
    b.sync();
    for (const id of ids) expect(b.db.tasks[id].doDate).toBe('2026-12-11');
    a.undo();
    a.sync();
    b.sync();
    for (const id of ids) {
      expect(b.db.tasks[id].doDate).toBe('2026-12-10');
      expect(b.db.timeBlocks[id].start).toBe(a.db.timeBlocks[id].start);
    }
    expect(shape(a.db)).toEqual(shape(b.db));
  });

  it('다른 기기의 변경을 받으면 그 레코드의 rev 가 올라 이전 실행 취소가 막힌다', () => {
    const { a, b } = pair();
    a.run((db, now) => R.addTask(db, 'x', { kind: 'inbox' }, now));
    a.sync();
    b.sync();
    const id = onlyTask(a).id;
    const rev = b.db.tasks[id].rev;
    a.run((db, now) => R.updateTask(db, id, { title: 'y' }, now));
    a.sync();
    b.sync();
    expect(b.db.tasks[id].rev).toBeGreaterThan(rev);
  });
});

describe('S5 삭제와 편집', () => {
  it('한쪽에서 지우고 다른 쪽에서 제목을 고치면 새 제목으로 휴지통에 있다', () => {
    const { a, b } = pair();
    a.run((db, now) => R.addTask(db, '옛 제목', { kind: 'inbox' }, now));
    a.sync();
    b.sync();
    const id = onlyTask(a).id;
    a.online = b.online = false;
    a.run((db, now) => R.deleteTask(db, id, now));
    b.run((db, now) => R.updateTask(db, id, { title: '새 제목' }, now));
    a.online = b.online = true;
    a.sync();
    b.sync();
    a.sync();
    for (const d of [a, b]) {
      expect(d.db.tasks[id].title).toBe('새 제목');
      expect(d.db.tasks[id].deletedAt).not.toBeNull();
    }
  });

  it('완전히 지운 레코드는 다른 기기의 늦은 편집으로 되살아나지 않는다', () => {
    const { a, b } = pair();
    a.run((db, now) => R.addArea(db, '영역', now));
    a.sync();
    b.sync();
    const id = Object.values(a.db.areas)[0].id;
    a.online = b.online = false;
    a.run((db, now) => R.deleteArea(db, id, now));
    b.t = a.t + 5000;
    b.run((db, now) => R.renameArea(db, id, '새 이름', now));
    a.online = b.online = true;
    a.sync();
    b.sync();
    a.sync();
    expect(a.db.areas[id]).toBeUndefined();
    expect(b.db.areas[id]).toBeUndefined();
  });

  it('지운 뒤 실행 취소하면 되살아난다', () => {
    const { a, b } = pair();
    a.run((db, now) => R.addArea(db, '영역', now));
    a.sync();
    b.sync();
    const id = Object.values(a.db.areas)[0].id;
    a.run((db, now) => R.deleteArea(db, id, now));
    a.sync();
    b.sync();
    expect(b.db.areas[id]).toBeUndefined();
    a.undo();
    a.sync();
    b.sync();
    expect(b.db.areas[id]?.name).toBe('영역');
  });

  it('삭제된 프로젝트에 다른 기기에서 추가한 작업은 수신함으로 간다', () => {
    const { a, b } = pair();
    a.run((db, now) => R.addProject(db, '출시', null, now));
    a.sync();
    b.sync();
    const pid = Object.values(a.db.projects)[0].id;
    a.online = b.online = false;
    a.run((db, now) => R.deleteProject(db, pid, now));
    b.run((db, now) => R.addTask(db, '새 작업', { kind: 'project', projectId: pid }, now));
    a.online = b.online = true;
    a.sync();
    b.sync();
    a.sync();
    b.sync();
    for (const d of [a, b]) {
      const t = Object.values(d.db.tasks).find((x) => x.title === '새 작업')!;
      expect(t.projectId).toBeNull();
      expect(t.status).toBe('inbox');
      expect(t.deletedAt).toBeNull();
      expect(d.db.projects[pid].deletedAt).not.toBeNull();
    }
    expect(shape(a.db)).toEqual(shape(b.db));
  });

  it('지운 작업에 다른 기기에서 블록을 잡아도 블록은 남지 않는다', () => {
    const { a, b } = pair();
    a.run((db, now) => R.addTask(db, 'x', { kind: 'inbox' }, now));
    a.sync();
    b.sync();
    const id = onlyTask(a).id;
    const s = Date.UTC(2026, 11, 10, 1, 0);
    a.online = b.online = false;
    a.run((db, now) => R.deleteTask(db, id, now));
    b.t = a.t + 5000;
    b.run((db, now) => R.setBlock(db, id, s, s + 30 * MIN, now));
    a.online = b.online = true;
    a.sync();
    b.sync();
    a.sync();
    for (const d of [a, b]) {
      expect(d.db.tasks[id].deletedAt).not.toBeNull();
      expect(d.db.timeBlocks[id]).toBeUndefined();
    }
  });
});

describe('S4 처음 켤 때 합치기', () => {
  it('작업 3개 기기와 2개 계정을 합치면 양쪽 모두 5개', () => {
    const server = new FakeServer();
    const acct = new Device('devB', server);
    acct.enable();
    for (const n of ['b1', 'b2']) acct.run((db, now) => R.addTask(db, n, { kind: 'inbox' }, now));
    acct.sync();

    const dev = new Device('devA', server);
    for (const n of ['a1', 'a2', 'a3']) dev.run((db, now) => R.addTask(db, n, { kind: 'inbox' }, now));
    // 계정 데이터를 먼저 받아 개수를 보여 준다
    const preview = applyOps({}, server.pull(0).flatMap((r) => r.ops)).reps;
    expect(liveCounts(dbFromReplicas(preview, dev.db, dev.t)).tasks).toBe(2);
    expect(liveCounts(dev.db).tasks).toBe(3);
    // 합치기
    dev.enable();
    dev.sync();
    acct.sync();
    expect(liveCounts(dev.db).tasks).toBe(5);
    expect(liveCounts(acct.db).tasks).toBe(5);
    expect(shape(dev.db).tasks).toEqual(shape(acct.db).tasks);
  });

  it('같은 ID 는 더 나중에 고친 쪽 값을 쓴다', () => {
    const server = new FakeServer();
    const acct = new Device('devB', server);
    acct.enable();
    acct.run((db, now) => R.addTask(db, '처음', { kind: 'inbox' }, now));
    acct.sync();
    const id = onlyTask(acct).id;
    // 같은 레코드를 가진 기기 (예: 예전에 로그아웃하며 남긴 데이터)
    const dev = new Device('devA', server, applyTx(emptyDb('Asia/Seoul'), { id: 'copy', at: 0, puts: [{ entity: 'tasks', record: { ...acct.db.tasks[id] } }], removes: [], tombstones: [] }));
    acct.run((db, now) => R.updateTask(db, id, { title: '계정에서 나중에 고침' }, now));
    acct.sync();
    dev.t = acct.t + 10_000;
    dev.run((db, now) => R.updateTask(db, id, { deadline: '2026-12-31' }, now));
    dev.enable();
    dev.sync();
    acct.sync();
    for (const d of [dev, acct]) {
      expect(d.db.tasks[id].deadline).toBe('2026-12-31');
      expect(Object.keys(d.db.tasks)).toHaveLength(1);
    }
    // 제목은 기기 쪽이 나중에 고친 레코드이므로 기기 값이 이긴다 (레코드 단위 수정 시각)
    expect(acct.db.tasks[id].title).toBe(dev.db.tasks[id].title);
  });

  it('계정 데이터로 바꾸기: 머리 집합에서 만든 Db 는 계정 기기와 같다', () => {
    const server = new FakeServer();
    const acct = new Device('devB', server);
    acct.enable();
    acct.run((db, now) => R.addTask(db, 'b1', { kind: 'inbox' }, now, '메모'));
    acct.run((db, now) => R.updatePlanning(db, { dayStart: '08:00' }, now));
    acct.sync();
    const reps = applyOps({}, server.pull(0).flatMap((r) => r.ops)).reps;
    const db = dbFromReplicas(reps, emptyDb('UTC'), T0);
    expect(shape(db)).toEqual(shape(acct.db));
  });
});

describe('동기화 중 백업 복원', () => {
  it('파일의 항목은 새 변경으로, 파일에 없는 작업은 휴지통으로 간다', () => {
    const { a, b } = pair();
    a.run((db, now) => R.addTask(db, '파일에 있음', { kind: 'inbox' }, now));
    const file = a.db;
    a.run((db, now) => R.addTask(db, '파일에 없음', { kind: 'inbox' }, now));
    a.run((db, now) => R.addArea(db, '영역', now));
    const keep = Object.values(file.tasks)[0].id;
    a.run((db, now) => R.updateTask(db, keep, { title: '고침' }, now));
    a.sync();
    b.sync();
    a.run((db, now) => restoreTx(db, file, now));
    a.sync();
    b.sync();
    for (const d of [a, b]) {
      expect(d.db.tasks[keep].title).toBe('파일에 있음');
      const other = Object.values(d.db.tasks).find((t) => t.title === '파일에 없음')!;
      expect(other.deletedAt).not.toBeNull();
      expect(Object.keys(d.db.areas)).toHaveLength(0);
    }
  });
});

describe('병합 규칙', () => {
  it('변경을 받는 순서가 달라도 결과가 같다', () => {
    const server = new FakeServer();
    const devs = ['devA', 'devB', 'devC'].map((n) => new Device(n, server));
    devs[0].enable();
    devs[0].run((db, now) => R.addTask(db, 'x', { kind: 'inbox' }, now, 'n0'));
    devs[0].sync();
    devs[1].sync();
    devs[2].sync();
    const id = onlyTask(devs[0]).id;
    for (const d of devs) d.online = false;
    devs[0].run((db, now) => R.updateTask(db, id, { notes: 'n1', deadline: '2026-12-31' }, now));
    devs[1].run((db, now) => R.updateTask(db, id, { notes: 'n2', title: 'y' }, now));
    devs[2].run((db, now) => R.deleteTask(db, id, now));
    devs[1].run((db, now) => R.updateTask(db, id, { notes: 'n3' }, now));
    const all = devs.flatMap((d) => d.outbox.flatMap((o) => o.ops));
    const base = devs[0].reps;
    const orders = [all, [...all].reverse(), [...all].sort((p, q) => (p.g < q.g ? -1 : 1)), [...all.slice(3), ...all.slice(0, 3)]];
    const results = orders.map((ops) => {
      const reps = applyOps(base, ops).reps;
      return shape(dbFromReplicas(reps, devs[0].db, T0));
    });
    for (const r of results) expect(r).toEqual(results[0]);
    const t = Object.values(results[0].tasks)[0] as Record<string, unknown>;
    expect(t.notes).toBe('n3');
    expect(t.deadline).toBe('2026-12-31');
    expect(t.title).toBe('y');
    expect(t.deletedAt).not.toBeNull();
  });

  it('스냅숏은 설정을 포함한다', () => {
    const db = emptyDb('Asia/Seoul');
    const ops = snapshotOps(db, {}, 'x');
    expect(ops.some((o) => o.e === 'settings' && o.g === 'planning')).toBe(true);
  });

  it('바뀌지 않은 묶음은 보내지 않는다', () => {
    const { a } = pair();
    a.run((db, now) => R.addTask(db, 'x', { kind: 'inbox' }, now));
    const id = onlyTask(a).id;
    a.run((db, now) => R.updateTask(db, id, { title: 'y' }, now));
    const ops = a.outbox.at(-1)!.ops;
    expect(ops.map((o) => o.g)).toEqual(['title']);
  });

  it('정리할 것이 없으면 repairTx 는 null', () => {
    expect(repairTx(emptyDb(), T0)).toBeNull();
  });
});
