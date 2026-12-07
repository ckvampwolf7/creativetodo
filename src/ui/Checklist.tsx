/** 작업의 체크리스트: 추가·체크·이름 바꾸기·순서 바꾸기(드래그 없이)·삭제 */
import { addChecklistItem, moveChecklistItem, removeChecklistItem, renameChecklistItem, toggleChecklistItem } from '../domain/rules';
import type { Task } from '../domain/types';
import { t } from '../i18n';
import { useApp } from '../state/AppState';
import { AddInput } from './AddInput';
import { IconClose, IconDown, IconUp } from './icons';
import { InlineName } from './InlineName';

export function Checklist({ task }: { task: Task }) {
  const { run } = useApp();
  const items = task.checklist;
  const done = items.filter((i) => i.done).length;
  const readOnly = !!task.completedAt;
  return (
    <section className="checklist" aria-labelledby={`cl-${task.id}`}>
      <h2 id={`cl-${task.id}`} className="field__label checklist__head">
        {t('checklist.title')}
        {items.length > 0 && <span className="checklist__count">{t('checklist.count', { done, total: items.length })}</span>}
      </h2>
      {items.length > 0 && (
        <ul className="checklist__list">
          {items.map((it, i) => (
            <li key={it.id} className={`checklist__item ${it.done ? 'is-done' : ''}`}>
              <input
                type="checkbox"
                className="checklist__check"
                checked={it.done}
                disabled={readOnly}
                aria-label={t('checklist.toggle', { title: it.title })}
                onChange={() => run((d, now) => toggleChecklistItem(d, task.id, it.id, now))}
              />
              <InlineName
                value={it.title}
                label={t('checklist.itemName')}
                className="checklist__name"
                maxLength={500}
                onSave={(v) => run((d, now) => renameChecklistItem(d, task.id, it.id, v, now))}
              />
              <span className="checklist__tools">
                <button
                  type="button"
                  className="icon-btn icon-btn--small"
                  aria-label={t('checklist.up', { title: it.title })}
                  disabled={i === 0}
                  onClick={() => run((d, now) => moveChecklistItem(d, task.id, it.id, -1, now))}
                >
                  <IconUp width={16} height={16} />
                </button>
                <button
                  type="button"
                  className="icon-btn icon-btn--small"
                  aria-label={t('checklist.down', { title: it.title })}
                  disabled={i === items.length - 1}
                  onClick={() => run((d, now) => moveChecklistItem(d, task.id, it.id, 1, now))}
                >
                  <IconDown width={16} height={16} />
                </button>
                <button
                  type="button"
                  className="icon-btn icon-btn--small"
                  aria-label={t('checklist.remove', { title: it.title })}
                  onClick={() => run((d, now) => removeChecklistItem(d, task.id, it.id, now), { toast: t('toast.checklistRemoved') })}
                >
                  <IconClose width={16} height={16} />
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
      {!readOnly && (
        <AddInput
          className="add-input--compact"
          draftKey={`cl:${task.id}`}
          label={t('checklist.add')}
          placeholder={t('checklist.addPlaceholder')}
          buttonLabel={t('add.here')}
          onSubmit={(v) => !!run((d, now) => addChecklistItem(d, task.id, v, now)?.tx)}
        />
      )}
    </section>
  );
}
