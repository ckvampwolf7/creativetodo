/**
 * 동기화 규칙 (서버·화면과 분리된 순수 로직). Clearday 와 같은 방식이다.
 * - 항목 하나 단위로 주고받는다: 할 일·템플릿·집중 기록은 하나씩, 카테고리 목록·설정·진행 중 집중은 문서 하나씩.
 * - 이 기기에서 바뀐 항목은 바뀐 시각(stamp)과 함께 '보낼 것(dirty)'으로 표시해 두었다가 서버에 올린다.
 * - 서버는 더 늦은 시각의 변경만 받아들인다. 받아 올 때도 더 늦은 쪽이 이긴다.
 * - 인터넷이 없어도 표시는 남아 있다가 다음 동기화 때 올라간다.
 */
import type { ActiveFocus, Category, Data, FocusSession, Settings, Task, Template } from '../types';

export type Kind = 'task' | 'template' | 'session' | 'doc';

export interface Row {
  kind: Kind;
  id: string;
  data: unknown | null;
  deleted: boolean;
  updated_at: number;
  seq?: number;
}

export interface Remote {
  /** since 보다 큰 순번의 행을 순번 순서로 (최대 limit 개) */
  pull(since: number, limit: number): Promise<Row[]>;
  push(rows: Row[]): Promise<void>;
}

export interface Local {
  get(): Data;
  /** 서버에서 받은 변경을 적용한다 (실행 취소 기록·보낼 것 표시를 남기지 않는다) */
  applyRemote(fn: (d: Data) => Data): void;
}

export interface Meta {
  userId: string | null;
  lastSeq: number;
  stamps: Record<string, number>;
  dirty: Record<string, true>;
}

export const emptyMeta = (userId: string | null = null): Meta => ({ userId, lastSeq: 0, stamps: {}, dirty: {} });

const key = (kind: Kind, id: string) => `${kind}:${id}`;
const split = (k: string) => {
  const i = k.indexOf(':');
  return [k.slice(0, i) as Kind, k.slice(i + 1)] as const;
};

/** 데이터를 동기화 항목으로 나눈다 */
export function records(d: Data): Map<string, unknown> {
  const m = new Map<string, unknown>();
  for (const t of d.tasks) m.set(key('task', t.id), t);
  for (const t of d.templates) m.set(key('template', t.id), t);
  for (const s of d.sessions) m.set(key('session', s.id), s);
  m.set(key('doc', 'categories'), d.categories);
  m.set(key('doc', 'settings'), d.settings);
  if (d.focus) m.set(key('doc', 'focus'), d.focus);
  return m;
}

export function snapshot(d: Data): Map<string, string> {
  const m = new Map<string, string>();
  for (const [k, v] of records(d)) m.set(k, JSON.stringify(v));
  return m;
}

/** 사용자가 만든 것의 개수 (처음 로그인할 때 '합칠지' 물을지 정하는 데 쓴다) */
export function countRecords(d: Data): number {
  return d.tasks.length + d.templates.length + d.sessions.length;
}

function upsert<T extends { id: string }>(list: T[], changes: Map<string, T | null>): T[] {
  if (!changes.size) return list;
  const out: T[] = [];
  const seen = new Set<string>();
  for (const x of list) {
    seen.add(x.id);
    if (!changes.has(x.id)) out.push(x);
    else {
      const v = changes.get(x.id);
      if (v) out.push(v);
    }
  }
  for (const [id, v] of changes) if (v && !seen.has(id)) out.push(v);
  return out;
}

/** 받은 행들을 데이터에 적용한 새 데이터를 돌려준다 */
export function applyRows(d: Data, rows: Row[], defaults: Settings): Data {
  const tasks = new Map<string, Task | null>();
  const templates = new Map<string, Template | null>();
  const sessions = new Map<string, FocusSession | null>();
  let next = d;
  for (const r of rows) {
    const v = r.deleted || r.data === null ? null : r.data;
    if (r.kind === 'task') tasks.set(r.id, v as Task | null);
    else if (r.kind === 'template') templates.set(r.id, v as Template | null);
    else if (r.kind === 'session') sessions.set(r.id, v as FocusSession | null);
    else if (r.id === 'categories') next = { ...next, categories: (v as Category[] | null) ?? [] };
    else if (r.id === 'settings') next = { ...next, settings: { ...defaults, ...((v as Settings | null) ?? {}) } };
    else if (r.id === 'focus') next = { ...next, focus: (v as ActiveFocus | null) ?? null };
  }
  next = { ...next, tasks: upsert(next.tasks, tasks), templates: upsert(next.templates, templates) };
  if (sessions.size) next = { ...next, sessions: upsert(next.sessions, sessions).sort((a, b) => b.startedAt - a.startedAt) };
  return next;
}

/** 서버가 몇 번 동안 순번을 건너뛰어 커밋해도 놓치지 않게 조금 겹쳐 받는다 (같은 행을 다시 받아도 결과는 같다) */
const OVERLAP = 50;
const PAGE = 1000;
const PUSH_BATCH = 300;
/** 한 번에 보내는 양 (첨부가 큰 할 일이 섞여도 요청 하나가 너무 커지지 않게) */
const PUSH_BYTES = 1_500_000;

export class SyncEngine {
  private lastJson: Map<string, string>;

  constructor(
    private local: Local,
    public meta: Meta,
    private saveMeta: (m: Meta) => void,
    private defaults: Settings,
    private now: () => number = () => Date.now(),
  ) {
    this.lastJson = snapshot(local.get());
  }

  get pending(): number {
    return Object.keys(this.meta.dirty).length;
  }

  private touch(k: string) {
    this.meta.stamps[k] = Math.max(this.now(), (this.meta.stamps[k] ?? 0) + 1);
    this.meta.dirty[k] = true;
  }

  /** 이 기기에서 데이터가 바뀌었다: 달라진 항목을 보낼 것으로 표시한다 */
  noteLocal(next: Data): boolean {
    const snap = snapshot(next);
    let changed = false;
    for (const k of new Set([...snap.keys(), ...this.lastJson.keys()])) {
      if (snap.get(k) === this.lastJson.get(k)) continue;
      this.touch(k);
      changed = true;
    }
    this.lastJson = snap;
    if (changed) this.saveMeta(this.meta);
    return changed;
  }

  /** 서버·다른 탭에서 온 변경: 표시하지 않고 기준만 맞춘다 */
  noteRemote(next: Data) {
    this.lastJson = snapshot(next);
  }

  /** 지금 있는 항목을 모두 보낼 것으로 표시한다 (처음 올릴 때, 합칠 때) */
  markAllDirty() {
    for (const k of snapshot(this.local.get()).keys()) this.touch(k);
    this.saveMeta(this.meta);
  }

  async push(remote: Remote): Promise<number> {
    const keys = Object.keys(this.meta.dirty);
    if (!keys.length) return 0;
    const recs = records(this.local.get());
    let sent = 0;
    let i = 0;
    while (i < keys.length) {
      const batch: string[] = [];
      const rows: Row[] = [];
      const stampsAtSend: Record<string, number> = {};
      let bytes = 0;
      while (i < keys.length && batch.length < PUSH_BATCH) {
        const k = keys[i];
        const [kind, id] = split(k);
        const rec = recs.get(k);
        const size = rec === undefined ? 0 : JSON.stringify(rec).length;
        if (batch.length && bytes + size > PUSH_BYTES) break;
        stampsAtSend[k] = this.meta.stamps[k] ?? this.now();
        rows.push({ kind, id, data: rec ?? null, deleted: rec === undefined, updated_at: stampsAtSend[k] });
        batch.push(k);
        bytes += size;
        i++;
      }
      await remote.push(rows);
      // 보내는 동안 다시 바뀐 항목은 표시를 남긴다
      for (const k of batch) if (this.meta.stamps[k] === stampsAtSend[k]) delete this.meta.dirty[k];
      sent += batch.length;
      this.saveMeta(this.meta);
    }
    return sent;
  }

  private async pullAll(remote: Remote, since: number): Promise<Row[]> {
    const rows: Row[] = [];
    for (;;) {
      const page = await remote.pull(since, PAGE);
      rows.push(...page);
      if (page.length < PAGE) break;
      since = page[page.length - 1].seq ?? since;
    }
    return rows;
  }

  /** 서버에서 새 변경을 받아 적용한다. 적용한 항목 수를 돌려준다. */
  async pull(remote: Remote): Promise<number> {
    return this.apply(await this.pullAll(remote, Math.max(0, this.meta.lastSeq - OVERLAP)));
  }

  apply(rows: Row[]): number {
    const take: Row[] = [];
    for (const r of rows) {
      const k = key(r.kind, r.id);
      const s = this.meta.stamps[k];
      if (this.meta.dirty[k] && s !== undefined && s > r.updated_at) continue; // 이 기기 것이 더 늦다: 나중에 올린다
      if (!this.meta.dirty[k] && s !== undefined && s >= r.updated_at) continue; // 이미 받은 변경
      take.push(r);
    }
    for (const r of rows) if (r.seq !== undefined && r.seq > this.meta.lastSeq) this.meta.lastSeq = r.seq;
    if (take.length) {
      this.local.applyRemote((d) => applyRows(d, take, this.defaults));
      for (const r of take) {
        const k = key(r.kind, r.id);
        this.meta.stamps[k] = r.updated_at;
        delete this.meta.dirty[k];
      }
      this.noteRemote(this.local.get());
    }
    this.saveMeta(this.meta);
    return take.length;
  }

  /** 이 기기 데이터를 서버 데이터로 바꾼다 (처음 로그인할 때 '서버 데이터 쓰기') */
  async replaceFromServer(remote: Remote) {
    const rows = await this.pullAll(remote, 0);
    this.local.applyRemote((d) => {
      const empty: Data = { ...d, tasks: [], templates: [], sessions: [], focus: null };
      // 서버에 카테고리·설정 문서가 없으면 이 기기 것을 그대로 둔다
      return applyRows(empty, rows, this.defaults);
    });
    this.meta.stamps = {};
    this.meta.dirty = {};
    for (const r of rows) {
      this.meta.stamps[key(r.kind, r.id)] = r.updated_at;
      if (r.seq !== undefined && r.seq > this.meta.lastSeq) this.meta.lastSeq = r.seq;
    }
    this.noteRemote(this.local.get());
    // 서버에 없던 카테고리·설정은 올려 둔다
    for (const k of snapshot(this.local.get()).keys()) if (this.meta.stamps[k] === undefined) this.touch(k);
    this.saveMeta(this.meta);
  }

  async sync(remote: Remote) {
    const sent = await this.push(remote);
    const got = await this.pull(remote);
    return { sent, got };
  }
}
