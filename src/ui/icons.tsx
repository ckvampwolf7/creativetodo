/** 자체 제작한 선 아이콘. 모두 24×24, currentColor 사용 */
import type { SVGProps } from 'react';

type P = SVGProps<SVGSVGElement>;
const base = (p: P) => ({ width: 20, height: 20, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true, ...p });

export const IconInbox = (p: P) => (
  <svg {...base(p)}><path d="M4 13.5 6.2 5.8A1.5 1.5 0 0 1 7.6 4.7h8.8a1.5 1.5 0 0 1 1.4 1.1L20 13.5v4.8a1.2 1.2 0 0 1-1.2 1.2H5.2A1.2 1.2 0 0 1 4 18.3z" /><path d="M4 13.5h4.5l1.2 2.2h4.6l1.2-2.2H20" /></svg>
);
export const IconToday = (p: P) => (
  <svg {...base(p)}><circle cx="12" cy="12" r="4.6" fill="var(--sun)" stroke="var(--sun-ink)" /><path d="M12 2.8v2M12 19.2v2M2.8 12h2M19.2 12h2M5.5 5.5l1.4 1.4M17.1 17.1l1.4 1.4M5.5 18.5l1.4-1.4M17.1 6.9l1.4-1.4" stroke="var(--sun-ink)" /></svg>
);
export const IconUpcoming = (p: P) => (
  <svg {...base(p)}><rect x="3.8" y="5.2" width="16.4" height="15" rx="2" /><path d="M3.8 9.6h16.4M8.2 3.4v3.4M15.8 3.4v3.4" /><path d="M8 13.4h2M14 13.4h2M8 16.8h2" /></svg>
);
export const IconAnytime = (p: P) => (
  <svg {...base(p)}><path d="M4.5 8 12 4.2 19.5 8 12 11.8z" /><path d="m4.5 12 7.5 3.8 7.5-3.8" /><path d="m4.5 16 7.5 3.8 7.5-3.8" /></svg>
);
export const IconSomeday = (p: P) => (
  <svg {...base(p)}><rect x="3.5" y="4.5" width="17" height="4.5" rx="1" /><path d="M5 9v9.3A1.2 1.2 0 0 0 6.2 19.5h11.6a1.2 1.2 0 0 0 1.2-1.2V9M10 12.6h4" /></svg>
);
export const IconLogbook = (p: P) => (
  <svg {...base(p)}><path d="M5.5 4h10.8a2.2 2.2 0 0 1 2.2 2.2V20H7.7a2.2 2.2 0 0 1-2.2-2.2z" /><path d="M5.5 17.8a2.2 2.2 0 0 1 2.2-2.2h10.8" /><path d="m9 9.4 1.8 1.8 3.6-3.6" /></svg>
);
export const IconTrash = (p: P) => (
  <svg {...base(p)}><path d="M4.5 6.8h15M9.5 6.8V4.6h5v2.2M6.5 6.8l.9 12.4a1.3 1.3 0 0 0 1.3 1.2h6.6a1.3 1.3 0 0 0 1.3-1.2l.9-12.4" /><path d="M10.2 10.6v6M13.8 10.6v6" /></svg>
);
export const IconSettings = (p: P) => (
  <svg {...base(p)}><path d="M4 7h9M17 7h3M4 17h3M11 17h9" /><circle cx="15" cy="7" r="2.1" /><circle cx="9" cy="17" r="2.1" /></svg>
);
export const IconArea = (p: P) => (
  <svg {...base(p)}><rect x="4.5" y="4.5" width="15" height="15" rx="4" /></svg>
);
/** 프로젝트: 진행률을 채우는 원 */
export const IconProject = ({ progress = 0, ...p }: P & { progress?: number }) => {
  const r = 7.2;
  const c = 2 * Math.PI * r;
  return (
    <svg {...base(p)}>
      <circle cx="12" cy="12" r={r} />
      {progress > 0 && <circle cx="12" cy="12" r={r - 3.1} stroke="currentColor" strokeWidth={5.4} strokeLinecap="butt" fill="none" strokeDasharray={`${(2 * Math.PI * (r - 3.1)) * progress} ${c}`} transform="rotate(-90 12 12)" />}
    </svg>
  );
};
export const IconPlus = (p: P) => (
  <svg {...base(p)}><path d="M12 5v14M5 12h14" /></svg>
);
export const IconMenu = (p: P) => (
  <svg {...base(p)}><path d="M4 7h16M4 12h16M4 17h10" /></svg>
);
export const IconClose = (p: P) => (
  <svg {...base(p)}><path d="m6 6 12 12M18 6 6 18" /></svg>
);
export const IconUp = (p: P) => (
  <svg {...base(p)}><path d="m6 14 6-6 6 6" /></svg>
);
export const IconDown = (p: P) => (
  <svg {...base(p)}><path d="m6 10 6 6 6-6" /></svg>
);
export const IconBack = (p: P) => (
  <svg {...base(p)}><path d="m14.5 6-6 6 6 6" /></svg>
);
export const IconFlag = (p: P) => (
  <svg {...base({ width: 14, height: 14, ...p })}><path d="M6 21V4.5M6 4.5h10.5l-2 4 2 4H6" /></svg>
);
export const IconPrev = (p: P) => (
  <svg {...base(p)}><path d="m14.5 6-6 6 6 6" /></svg>
);
export const IconNext = (p: P) => (
  <svg {...base(p)}><path d="m9.5 6 6 6-6 6" /></svg>
);
export const IconLock = (p: P) => (
  <svg {...base(p)}><rect x="5.5" y="10.5" width="13" height="9.5" rx="1.6" /><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5" /></svg>
);
export const IconRepeat = (p: P) => (
  <svg {...base(p)}><path d="M5 11V9.5A2.5 2.5 0 0 1 7.5 7H18l-2.5-2.5M19 13v1.5a2.5 2.5 0 0 1-2.5 2.5H6l2.5 2.5" /></svg>
);
export const IconShuffle = (p: P) => (
  <svg {...base(p)}><path d="M4 7h3.5c4 0 5 10 9 10H20M4 17h3.5c1.6 0 2.7-1.6 3.6-3.6M13 10.6c.9-2 2-3.6 3.5-3.6H20M17.5 4.5 20 7l-2.5 2.5M17.5 14.5 20 17l-2.5 2.5" /></svg>
);
export const IconBell = (p: P) => (
  <svg {...base(p)}><path d="M6.5 16.5V11a5.5 5.5 0 0 1 11 0v5.5l1.5 1.5H5z" /><path d="M10 20.2a2.2 2.2 0 0 0 4 0" /></svg>
);
export const IconSearch = (p: P) => (
  <svg {...base(p)}><circle cx="10.8" cy="10.8" r="6.3" /><path d="m15.5 15.5 4.7 4.7" /></svg>
);
