import { useEffect, useRef, useState } from 'react';

/** 텍스트는 입력을 멈추면 자동 저장하고, 패널을 닫거나 다른 칸으로 옮겨도 저장한다 */
export function useAutosave(initial: string, save: (v: string) => void, delay = 500) {
  const [value, setValue] = useState(initial);
  const timer = useRef<number | undefined>(undefined);
  const latest = useRef(initial);
  const saveRef = useRef(save);
  saveRef.current = save;
  const flush = () => {
    window.clearTimeout(timer.current);
    timer.current = undefined;
    saveRef.current(latest.current);
  };
  useEffect(() => () => {
    if (timer.current !== undefined) flush();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return {
    value,
    set: (v: string) => {
      setValue(v);
      latest.current = v;
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(flush, delay);
    },
    flush,
    reset: (v: string) => {
      setValue(v);
      latest.current = v;
    },
  };
}
