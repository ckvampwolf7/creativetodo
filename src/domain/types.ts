/** 'YYYY-MM-DD' — 계획 시간대의 달력 날짜 */
export type ISODate = string;
/** 1970-01-01 UTC 기준 밀리초 */
export type Millis = number;

export type EntityName = 'tasks' | 'projects' | 'areas' | 'sections' | 'timeBlocks' | 'events';
export const ENTITY_NAMES: EntityName[] = ['tasks', 'projects', 'areas', 'sections', 'timeBlocks', 'events'];

/** 모든 레코드가 공유하는 동기화용 메타데이터 (명세 4장 '분류') */
export interface RecordMeta {
  /** 기기가 달라도 겹치지 않는 고유값. 바뀌지 않는다. */
  id: string;
  createdAt: Millis;
  /** 변경 시각 */
  updatedAt: Millis;
  /** 변경 버전. 레코드가 바뀔 때마다 1씩 증가한다. */
  rev: number;
}

export type TaskStatus = 'inbox' | 'active' | 'someday';

/**
 * 충돌 사본 (명세 6.3): 두 기기에서 같은 메모·문서를 동시에 고쳤을 때 밀려난 글.
 * 동기화가 계산해 채우는 값이며, 사용자가 지우거나 이 글로 바꿀 수 있다.
 */
export interface ConflictCopy {
  /** 밀려난 글의 동기화 시각 */
  c: string;
  text: string;
  /** 밀려난 글을 쓴 시각 */
  at: Millis;
}

export interface ChecklistItem {
  id: string;
  title: string;
  done: boolean;
}

export interface Task extends RecordMeta {
  title: string;
  notes: string;
  status: TaskStatus;
  /** 프로젝트에 속하면 null (프로젝트의 영역을 따른다) */
  areaId: string | null;
  projectId: string | null;
  sectionId: string | null;
  assignee: string | null;
  /** 실행일 */
  doDate: ISODate | null;
  /** 마감일 */
  deadline: ISODate | null;
  /** 소요 분 */
  durationMin: number | null;
  checklist: ChecklistItem[];
  order: number;
  inProgressAt: Millis | null;
  completedAt: Millis | null;
  deletedAt: Millis | null;
  /** 프로젝트 삭제와 함께 휴지통에 들어갔으면 그 프로젝트 ID. 함께 복원하기 위해 쓴다. */
  deletedWithProjectId: string | null;
  /** 메모의 충돌 사본 (동기화) */
  conflicts?: ConflictCopy[];
}

export type ProjectFeature = 'doc' | 'board' | 'assignees';

export interface Project extends RecordMeta {
  name: string;
  areaId: string | null;
  doc: string;
  deadline: ISODate | null;
  /** 켜 둔 기능. 끄더라도 내용은 지우지 않는다. */
  features: ProjectFeature[];
  order: number;
  completedAt: Millis | null;
  deletedAt: Millis | null;
  /** 문서의 충돌 사본 (동기화) */
  conflicts?: ConflictCopy[];
}

export interface Area extends RecordMeta {
  name: string;
  order: number;
}

export interface Section extends RecordMeta {
  projectId: string;
  name: string;
  order: number;
}

/** 시간 블록. 작업당 최대 하나이므로 ID 는 작업 ID 와 같다. 시작과 종료는 계획 시간대의 같은 날짜에 둔다. */
export interface TimeBlock extends RecordMeta {
  taskId: string;
  start: Millis;
  end: Millis;
  locked: boolean;
}

/** 반복 약속의 특정 날짜 변경·취소 (키는 원래 발생 날짜) */
export interface EventOverride {
  start?: Millis;
  end?: Millis;
  cancelled?: boolean;
}

export interface EventRepeat {
  /** 1=월 … 7=일 */
  weekdays: number[];
  /** 마지막 날짜 (포함). null 이면 끝없음 */
  until: ISODate | null;
}

/** 고정 약속. 반복이면 start/end 의 계획 시간대 벽시계 시각을 매주 해당 요일에 적용한다. */
export interface CalEvent extends RecordMeta {
  title: string;
  notes: string;
  start: Millis;
  end: Millis;
  repeat: EventRepeat | null;
  overrides: Record<ISODate, EventOverride>;
  /** 메모의 충돌 사본 (동기화) */
  conflicts?: ConflictCopy[];
}

export type AnyRecord = Task | Project | Area | Section | TimeBlock | CalEvent;

export interface EntityMap {
  tasks: Task;
  projects: Project;
  areas: Area;
  sections: Section;
  timeBlocks: TimeBlock;
  events: CalEvent;
}

/** 영구 삭제한 항목의 흔적 (동기화용) */
export interface Tombstone {
  id: string;
  entity: EntityName;
  deletedAt: Millis;
}

export interface Settings {
  /** IANA 시간대. 초기값은 기기 시간대 */
  timeZone: string;
  /** 'HH:MM' */
  dayStart: string;
  dayEnd: string;
  /** 1=월 … 7=일 */
  workDays: number[];
  updatedAt: Millis;
  rev: number;
}

export interface Db {
  tasks: Record<string, Task>;
  projects: Record<string, Project>;
  areas: Record<string, Area>;
  sections: Record<string, Section>;
  timeBlocks: Record<string, TimeBlock>;
  events: Record<string, CalEvent>;
  tombstones: Record<string, Tombstone>;
  settings: Settings;
}

export type Put = { [K in EntityName]: { entity: K; record: EntityMap[K] } }[EntityName];

export interface Remove {
  entity: EntityName;
  id: string;
}

/** 한 트랜잭션으로 저장하는 변경 묶음 */
export interface Tx {
  id: string;
  at: Millis;
  puts: Put[];
  removes: Remove[];
  tombstones: Tombstone[];
  settings?: Settings;
}
