import { useEffect, useState } from 'react';
import { t } from '../i18n';
import { useApp } from '../state/AppState';
import { applyUpdate, onUpdateReady, updateReady } from '../platform/update';

export function Toasts() {
  const { toasts, undo, dismissToast, saveError, retrySave, whenSaved } = useApp();
  const [update, setUpdate] = useState(updateReady);
  const [updateLater, setUpdateLater] = useState(false);
  useEffect(() => onUpdateReady(() => setUpdate(true)), []);
  return (
    <div className="toasts" role="status" aria-live="polite">
      {update && !updateLater && (
        <div className="toast">
          <span>{t('update.ready')}</span>
          <button type="button" className="toast__action" onClick={() => void applyUpdate(whenSaved)}>
            {t('update.reload')}
          </button>
          <button type="button" className="toast__close" aria-label={t('update.later')} onClick={() => setUpdateLater(true)}>
            ×
          </button>
        </div>
      )}
      {saveError && (
        <div className="toast toast--error" role="alert">
          <span>{t('save.failed')}</span>
          <button type="button" className="toast__action" onClick={retrySave}>
            {t('save.retry')}
          </button>
        </div>
      )}
      {toasts.map((x) => (
        <div key={x.id} className="toast">
          <span>{x.message}</span>
          {x.undo ? (
            <button type="button" className="toast__action" title={t('toast.undoKey')} aria-keyshortcuts="Control+Z" onClick={() => undo(x.id)}>
              {t('toast.undo')}
            </button>
          ) : (
            <button type="button" className="toast__close" aria-label={t('detail.close')} onClick={() => dismissToast(x.id)}>
              ×
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
