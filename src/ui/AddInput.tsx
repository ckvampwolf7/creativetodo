import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { loadDraft, saveDraft } from '../platform/drafts';
import { t } from '../i18n';

interface Props {
  draftKey: string;
  placeholder?: string;
  buttonLabel: string;
  /** 저장에 성공하면 true */
  onSubmit: (title: string) => boolean;
  onCancel?: () => void;
  autoFocus?: boolean;
  id?: string;
  label: string;
  className?: string;
}

/**
 * 제목 입력. Enter·화면 키보드 완료 키로 저장, Esc 로 취소.
 * 한국어 조합 중 Enter 는 무시하고, 빈 제목과 중복 탭은 저장하지 않는다.
 * 입력 중인 내용은 바로 기기에 보관해 화면 회전이나 시스템 종료 뒤에도 남긴다.
 */
export function AddInput({ draftKey, placeholder = t('add.placeholder'), buttonLabel, onSubmit, onCancel, autoFocus, id, label, className }: Props) {
  const [value, setValue] = useState(() => loadDraft(draftKey));
  const ref = useRef<HTMLInputElement>(null);
  const composing = useRef(false);
  const lastSubmit = useRef(0);

  useEffect(() => {
    if (autoFocus) ref.current?.focus();
  }, [autoFocus]);

  const update = (v: string) => {
    setValue(v);
    saveDraft(draftKey, v);
  };

  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    if (composing.current) return;
    const now = Date.now();
    if (now - lastSubmit.current < 350) return; // 저장 버튼 중복 탭
    const v = ref.current?.value ?? value;
    if (!v.trim()) return;
    lastSubmit.current = now;
    if (onSubmit(v)) update('');
    ref.current?.focus();
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      update('');
      if (onCancel) onCancel();
      else ref.current?.blur();
    } else if (e.key === 'Enter' && (e.nativeEvent.isComposing || e.keyCode === 229)) {
      // 조합 중 Enter: 조합만 끝내고 저장하지 않는다.
      e.preventDefault();
    }
  };

  return (
    <form className={`add-input ${className ?? ''}`} onSubmit={submit}>
      <label className="sr-only" htmlFor={id ?? `add-${draftKey}`}>{label}</label>
      <span className="add-input__mark" aria-hidden="true" />
      <input
        ref={ref}
        id={id ?? `add-${draftKey}`}
        value={value}
        placeholder={placeholder}
        autoComplete="off"
        enterKeyHint="done"
        maxLength={500}
        onChange={(e) => update(e.target.value)}
        onCompositionStart={() => (composing.current = true)}
        onCompositionEnd={(e) => {
          composing.current = false;
          update(e.currentTarget.value);
        }}
        onKeyDown={onKeyDown}
      />
      <button type="submit" className="btn btn--primary" disabled={!value.trim()}>
        {buttonLabel}
      </button>
    </form>
  );
}
