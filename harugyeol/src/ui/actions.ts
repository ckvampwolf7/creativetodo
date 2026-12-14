import { tr } from '../i18n';
import { fmtDate } from '../dates';
import { getData, toggleDone, undo } from '../store';
import { successPop } from '../sound';
import { burst, randomCheer, toast } from './common';

/** 체크 표시: 완료 효과와 되돌리기 토스트까지 */
export function completeTask(id: string, from?: HTMLElement | null) {
  const t = getData().tasks.find((x) => x.id === id);
  if (!t) return;
  const wasDone = t.done;
  const next = toggleDone(id);
  if (wasDone) return;
  successPop();
  if (from) {
    const r = from.getBoundingClientRect();
    burst(r.left + r.width / 2, r.top + r.height / 2);
  }
  toast(next ? `${randomCheer()} ${tr('다음', 'Next')}: ${fmtDate(next.date!)}` : randomCheer(), { kind: 'ok', action: { label: tr('되돌리기', 'Undo'), run: () => undo() } });
}
