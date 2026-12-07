/**
 * 데이터 이전 규칙 (명세 4장: 업데이트해도 기존 데이터를 잃지 않는다).
 * 스키마를 바꿀 때마다 DATA_SCHEMA_VERSION 을 올리고 아래 steps 에 `from: n` 단계를 추가한다.
 * 저장 계층과 백업 복원이 모두 이 함수를 거친다.
 */
import { DATA_SCHEMA_VERSION } from '../config/app';

type RawData = Record<string, unknown> & {
  tasks?: unknown;
  projects?: unknown;
  areas?: unknown;
  sections?: unknown;
  timeBlocks?: unknown;
  events?: unknown;
  tombstones?: unknown;
  settings?: unknown;
};

const steps: { from: number; run: (d: RawData) => RawData }[] = [
  // v1 → v2: 하루 시간표(시간 블록)와 고정 약속 추가
  { from: 1, run: (d) => ({ ...d, timeBlocks: d.timeBlocks ?? [], events: d.events ?? [] }) },
];

export function migrateRecords(data: RawData, fromVersion: number): RawData {
  let d = data;
  for (let v = fromVersion; v < DATA_SCHEMA_VERSION; v++) {
    const step = steps.find((s) => s.from === v);
    if (step) d = step.run(d);
  }
  return d;
}
