import type { Db, ISODate, Task } from '../domain/types';
import * as V from '../domain/views';
import type { Route } from '../state/route';

/** 지금 화면 목록에서 이 작업과 같은 묶음에 있는 작업 순서 (위/아래로 옮기기에 쓴다) */
export function siblingIds(db: Db, route: Route, today: ISODate, task: Task): string[] {
  const ids = (list: Task[]) => list.map((x) => x.id);
  switch (route.view) {
    case 'inbox':
      return ids(V.inboxTasks(db));
    case 'today':
      return V.untimedEntries(db, today, today).map((e) => e.task.id);
    case 'day':
      return V.untimedEntries(db, route.date, today).map((e) => e.task.id);
    case 'anytime':
      return ids(V.anytimeTasks(db, today));
    case 'someday':
      return ids(V.somedayTasks(db));
    case 'area':
      return ids(V.areaView(db, route.id).tasks);
    case 'project': {
      const pv = V.projectView(db, route.id);
      if (!pv) return [];
      const group = pv.sections.find((s) => s.section.id === task.sectionId);
      return ids(group ? group.tasks : pv.unsectioned);
    }
    default:
      return [];
  }
}
