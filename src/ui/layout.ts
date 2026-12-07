import { useEffect, useState } from 'react';

/**
 * 화면 배치: 휴대전화(narrow) · 태블릿(mid) · PC(wide).
 *
 * 폭을 픽셀이 아니라 ‘글자 크기 기준’으로 잰다. 글꼴을 200% 로 키우면(브라우저 글꼴 설정, Android 글꼴 크기)
 * 같은 기기에서도 한 단계 좁은 배치를 써서 내용이 잘리지 않게 한다 (명세 7장 B6).
 * CSS 의 @media 는 Android WebView 의 글꼴 배율을 반영하지 않으므로 여기서 재고 .app--narrow / .app--mid 로 넘긴다.
 */
export type LayoutMode = 'narrow' | 'mid' | 'wide';

/** 기본 글꼴(16px) 기준 폭의 경계 */
export const NARROW_MAX = 759;
export const MID_MAX = 1099;

export function layoutFor(widthPx: number, remPx: number): LayoutMode {
  const w = (widthPx * 16) / (remPx > 0 ? remPx : 16);
  return w <= NARROW_MAX ? 'narrow' : w <= MID_MAX ? 'mid' : 'wide';
}

let probe: HTMLElement | null = null;
function remPx(): number {
  if (!probe) {
    probe = document.createElement('div');
    probe.setAttribute('aria-hidden', 'true');
    probe.style.cssText = 'position:absolute;visibility:hidden;pointer-events:none;width:1rem;height:0;top:0;left:-100px';
    document.body.appendChild(probe);
  }
  return probe.getBoundingClientRect().width || parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
}

function measure(): LayoutMode {
  // 스크롤 막대 폭을 빼지 않는다: 휴대전화 배치에서 생기는 세로 스크롤 막대 때문에 배치가 되돌아가지 않게
  return layoutFor(window.innerWidth || document.documentElement.clientWidth, remPx());
}

export function useLayoutMode(): LayoutMode {
  const [mode, setMode] = useState<LayoutMode>(measure);
  useEffect(() => {
    const update = () => setMode(measure());
    window.addEventListener('resize', update);
    document.addEventListener('visibilitychange', update);
    // 글꼴 배율이 바뀌면 1rem 크기가 바뀐다
    remPx();
    const ro = typeof ResizeObserver !== 'undefined' && probe ? new ResizeObserver(update) : null;
    if (ro && probe) ro.observe(probe);
    update();
    return () => {
      window.removeEventListener('resize', update);
      document.removeEventListener('visibilitychange', update);
      ro?.disconnect();
    };
  }, []);
  return mode;
}
