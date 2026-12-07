import { t } from '../i18n';
import { useApp } from '../state/AppState';

export function Toasts() {
  const { toasts, undo, dismissToast, saveError, retrySave } = useApp();
  return (
    <div className="toasts" role="status" aria-live="polite">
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
            <button type="button" className="toast__action" onClick={() => undo(x.id)}>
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
