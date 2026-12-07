import { useLayoutEffect, useRef, useState } from 'react';

/**
 * 제목을 그 자리에서 고치는 입력.
 * 긴 이름이나 큰 글꼴에서도 잘리지 않도록 줄을 바꿔 보여 주는 한 줄짜리 textarea 다 (명세 7장 B6). 줄바꿈 문자는 넣지 않는다.
 */
export function InlineName({ value, label, onSave, className, maxLength = 200 }: { value: string; label: string; onSave: (v: string) => void; className?: string; maxLength?: number }) {
  const [v, setV] = useState(value);
  const [prev, setPrev] = useState(value);
  const ref = useRef<HTMLTextAreaElement>(null);
  if (prev !== value) {
    setPrev(value);
    setV(value);
  }

  // 내용 높이에 맞춘다 (폭이 바뀔 때도)
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fit = () => {
      el.style.height = 'auto';
      // box-sizing: border-box 이므로 테두리 두께를 더한다
      el.style.height = `${el.scrollHeight + el.offsetHeight - el.clientHeight}px`;
    };
    fit();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(fit) : null;
    ro?.observe(el.parentElement ?? el);
    return () => ro?.disconnect();
  }, [v]);

  const commit = () => {
    if (v.trim() && v !== value) onSave(v);
    else setV(value);
  };
  return (
    <textarea
      ref={ref}
      rows={1}
      className={`inline-name ${className ?? ''}`}
      aria-label={label}
      value={v}
      maxLength={maxLength}
      enterKeyHint="done"
      spellCheck={false}
      onChange={(e) => setV(e.target.value.replace(/[\r\n]+/g, ' '))}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          if (!e.nativeEvent.isComposing && e.keyCode !== 229) (e.target as HTMLTextAreaElement).blur();
        }
        if (e.key === 'Escape') {
          setV(value);
          (e.target as HTMLTextAreaElement).blur();
        }
      }}
    />
  );
}
