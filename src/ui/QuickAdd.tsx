import { addTask } from '../domain/rules';
import { t } from '../i18n';
import { useApp } from '../state/AppState';
import { AddInput } from './AddInput';
import { Dialog } from './Dialog';

/** 전역 빠른 추가: 항상 수신함에 저장한다 */
export function QuickAddDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { run } = useApp();
  return (
    <Dialog open={open} onClose={onClose} title={t('add.global')} className="dialog--quickadd">
      <p className="dialog__msg">{t('add.globalHint')}</p>
      <AddInput
        draftKey="global"
        autoFocus
        label={t('add.global')}
        buttonLabel={t('add.inbox')}
        onCancel={onClose}
        onSubmit={(title) => {
          const ok = !!run((d, now) => addTask(d, title, { kind: 'inbox' }, now)?.tx, { toast: t('toast.addedInbox') });
          if (ok) onClose();
          return ok;
        }}
      />
    </Dialog>
  );
}
