import { useState } from 'react';

/** 제목을 그 자리에서 고치는 입력 */
export function InlineName({ value, label, onSave, className, maxLength = 200 }: { value: string; label: string; onSave: (v: string) => void; className?: string; maxLength?: number }) {
  const [v, setV] = useState(value);
  const [prev, setPrev] = useState(value);
  if (prev !== value) {
    setPrev(value);
    setV(value);
  }
  const commit = () => {
    if (v.trim() && v !== value) onSave(v);
    else setV(value);
  };
  return (
    <input
      className={`inline-name ${className ?? ''}`}
      aria-label={label}
      value={v}
      maxLength={maxLength}
      enterKeyHint="done"
      onChange={(e) => setV(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.keyCode !== 229) (e.target as HTMLInputElement).blur();
        if (e.key === 'Escape') {
          setV(value);
          (e.target as HTMLInputElement).blur();
        }
      }}
    />
  );
}
