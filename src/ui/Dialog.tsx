import { useEffect, useRef, type ReactNode } from 'react';

interface Props {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  className?: string;
}

/** 네이티브 <dialog> 모달. Esc·뒤로 가기로 닫히고 포커스를 되돌린다. */
export function Dialog({ open, onClose, title, children, className }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const restore = useRef<Element | null>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      restore.current = document.activeElement;
      d.showModal();
    } else if (!open && d.open) {
      d.close();
      // 연 버튼이 사라졌으면(예: 재배치 후 알림 막대가 사라짐) 본문으로 초점을 옮긴다
      const back = restore.current as HTMLElement | null;
      if (back?.isConnected) back.focus();
      else document.getElementById('main')?.focus();
    }
  }, [open]);
  return (
    <dialog
      ref={ref}
      className={`dialog ${className ?? ''}`}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
    >
      {open && (
        <div className="dialog__body">
          <h2 className="dialog__title">{title}</h2>
          {children}
        </div>
      )}
    </dialog>
  );
}

export interface Choice {
  label: string;
  hint?: string;
  primary?: boolean;
  danger?: boolean;
  onSelect: () => void;
}

export function ChoiceDialog({ open, title, message, choices, onClose, cancelLabel }: { open: boolean; title: string; message?: string; choices: Choice[]; onClose: () => void; cancelLabel: string }) {
  return (
    <Dialog open={open} onClose={onClose} title={title}>
      {message && <p className="dialog__msg">{message}</p>}
      <div className="dialog__choices">
        {choices.map((c) => (
          <button
            key={c.label}
            type="button"
            className={`choice ${c.primary ? 'choice--primary' : ''} ${c.danger ? 'choice--danger' : ''}`}
            onClick={() => {
              onClose();
              c.onSelect();
            }}
          >
            <span className="choice__label">{c.label}</span>
            {c.hint && <span className="choice__hint">{c.hint}</span>}
          </button>
        ))}
        <button type="button" className="choice choice--quiet" onClick={onClose}>
          <span className="choice__label">{cancelLabel}</span>
        </button>
      </div>
    </Dialog>
  );
}
