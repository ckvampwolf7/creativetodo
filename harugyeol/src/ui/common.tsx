import { isEn, tr } from '../i18n';
import { useEffect, useSyncExternalStore, type ReactNode } from 'react';

// ───── 아이콘 (선 아이콘, currentColor) ─────
const PATHS: Record<string, string> = {
  check: 'M5 12.5l4.5 4.5L19 7.5',
  flag: 'M5 21V4m0 0h11l-2 4 2 4H5',
  pin: 'M9 4h6l-1 5 3 3H7l3-3-1-5zm3 8v8',
  bell: 'M6 16V11a6 6 0 1112 0v5l1.5 2h-15L6 16zm4 4a2 2 0 004 0',
  repeat: 'M17 2l3 3-3 3M4 11V9a4 4 0 014-4h12M7 22l-3-3 3-3M20 13v2a4 4 0 01-4 4H4',
  clip: 'M20 11.5l-8.2 8.2a5 5 0 01-7.1-7.1l8.5-8.5a3.3 3.3 0 014.7 4.7l-8.5 8.5a1.7 1.7 0 01-2.4-2.4L15 7',
  mic: 'M12 3a3 3 0 013 3v6a3 3 0 01-6 0V6a3 3 0 013-3zM5 11a7 7 0 0014 0M12 18v3',
  plus: 'M12 5v14M5 12h14',
  play: 'M7 4.5v15l12-7.5-12-7.5z',
  pause: 'M8 5v14M16 5v14',
  stop: 'M6 6h12v12H6z',
  trash: 'M4 7h16M9 7V4h6v3m-8 0l1 13h8l1-13',
  cal: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4',
  list: 'M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01',
  chart: 'M4 20V10m6 10V4m6 16v-7m4 7H3',
  widget: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  gear: 'M12 15a3 3 0 100-6 3 3 0 000 6zm7.4-3a7.4 7.4 0 00-.1-1.3l2-1.6-2-3.4-2.4 1a7.5 7.5 0 00-2.2-1.3L14.4 3h-4l-.4 2.4a7.5 7.5 0 00-2.2 1.3l-2.4-1-2 3.4 2 1.6a7.4 7.4 0 000 2.6l-2 1.6 2 3.4 2.4-1a7.5 7.5 0 002.2 1.3l.4 2.4h4l.4-2.4a7.5 7.5 0 002.2-1.3l2.4 1 2-3.4-2-1.6c.1-.4.1-.9.1-1.3z',
  timer: 'M12 21a8 8 0 100-16 8 8 0 000 16zm0-8V9m-3-7h6',
  x: 'M6 6l12 12M18 6L6 18',
  search: 'M11 18a7 7 0 100-14 7 7 0 000 14zm9 3l-4.5-4.5',
  copy: 'M8 8h12v12H8zM4 16V4h12',
  template: 'M4 4h16v5H4zM4 13h7v7H4zM15 13h5M15 17h5',
  sparkle: 'M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8z',
  chevL: 'M15 5l-7 7 7 7',
  chevR: 'M9 5l7 7-7 7',
  chevD: 'M5 9l7 7 7-7',
  grip: 'M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01',
  external: 'M14 4h6v6M20 4l-9 9M18 14v6H4V6h6',
  cloud: 'M7 18a5 5 0 01-.6-10A6 6 0 0118 9a4.5 4.5 0 01-.5 9H7z',
  sun: 'M12 17a5 5 0 100-10 5 5 0 000 10zM12 1v2M12 21v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M1 12h2M21 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4',
};
export function Icon({ name, size = 18, className }: { name: keyof typeof PATHS | string; size?: number; className?: string }) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={PATHS[name] ?? ''} />
    </svg>
  );
}

// ───── 모달 ─────
export function Modal({ onClose, children, wide, label }: { onClose: () => void; children: ReactNode; wide?: boolean; label: string }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={'modal' + (wide ? ' wide' : '')} role="dialog" aria-label={label} aria-modal>
        {children}
      </div>
    </div>
  );
}

// ───── 토스트 ─────
export interface ToastItem { id: number; text: string; action?: { label: string; run: () => void }; kind?: 'ok' | 'info' | 'warn' }
let toasts: ToastItem[] = [];
const tl = new Set<() => void>();
let seq = 1;
export function toast(text: string, opts: Omit<ToastItem, 'id' | 'text'> = {}, ms = 4000) {
  const t = { id: seq++, text, ...opts };
  toasts = [...toasts, t].slice(-4);
  tl.forEach((l) => l());
  setTimeout(() => dismissToast(t.id), ms);
}
export function dismissToast(id: number) {
  toasts = toasts.filter((t) => t.id !== id);
  tl.forEach((l) => l());
}
export function Toasts() {
  const list = useSyncExternalStore(
    (l) => {
      tl.add(l);
      return () => tl.delete(l);
    },
    () => toasts,
  );
  return (
    <div className="toasts" aria-live="polite">
      {list.map((t) => (
        <div key={t.id} className={'toast ' + (t.kind ?? 'info')}>
          <span>{t.text}</span>
          {t.action && (
            <button
              onClick={() => {
                t.action!.run();
                dismissToast(t.id);
              }}
            >
              {t.action.label}
            </button>
          )}
        </div>
      ))}
    </div>
  );
}

// ───── 축하 효과 ─────
const CHEERS = ['잘했어요! 🎉', '하나 끝! 멋져요 ✨', '좋아요, 계속 가 볼까요? 💪', '오늘도 한 걸음 🌱', '완료! 가벼워졌죠? 🎈', '최고예요 🙌', '착착 진행 중 🚀'];
const CHEERS_EN = ['Nice work! 🎉', 'One down! ✨', 'Great, keep going! 💪', 'Another step forward 🌱', 'Done! Feels lighter? 🎈', 'Awesome 🙌', 'On a roll 🚀'];
export const randomCheer = () => {
  const list = isEn() ? CHEERS_EN : CHEERS;
  return list[Math.floor(Math.random() * list.length)];
};

export function burst(x: number, y: number) {
  const colors = ['#ff7a59', '#ffd25e', '#3fb58f', '#5b8def', '#a46ee8', '#e66aa0'];
  for (let i = 0; i < 18; i++) {
    const p = document.createElement('i');
    p.className = 'confetti';
    const a = (Math.PI * 2 * i) / 18 + Math.random() * 0.4;
    const d = 40 + Math.random() * 50;
    p.style.left = x + 'px';
    p.style.top = y + 'px';
    p.style.background = colors[i % colors.length];
    p.style.setProperty('--dx', Math.cos(a) * d + 'px');
    p.style.setProperty('--dy', Math.sin(a) * d - 20 + 'px');
    document.body.appendChild(p);
    setTimeout(() => p.remove(), 800);
  }
}

export const SYMBOLS = ['📌', '⭐', '❤️', '🔥', '💡', '✅', '📞', '✉️', '💼', '📚', '📝', '💻', '🏠', '🛒', '🍳', '🧹', '💊', '💪', '🏃', '🧘', '💧', '🍎', '😴', '🎂', '🎁', '✈️', '🚗', '💰', '💳', '🐶', '🌱', '🎵', '🎨', '🎮', '📷', '🧾', '🦷', '👶', '🙏', '🎯'];
export const COLORS = ['#ff7a59', '#f2a93b', '#e8c93c', '#3fb58f', '#4cb8c4', '#5b8def', '#a46ee8', '#e66aa0', '#8a8f98'];

/** 이미지 첨부는 긴 변 1280px JPEG 로 줄여 저장 공간을 아낀다 */
export async function fileToAttachment(f: File): Promise<{ name: string; type: string; dataUrl: string }> {
  const read = (b: Blob) =>
    new Promise<string>((res, rej) => {
      const r = new FileReader();
      r.onload = () => res(r.result as string);
      r.onerror = () => rej(r.error);
      r.readAsDataURL(b);
    });
  if (f.type.startsWith('image/') && f.type !== 'image/gif' && f.type !== 'image/svg+xml') {
    const url = URL.createObjectURL(f);
    try {
      const img = await new Promise<HTMLImageElement>((res, rej) => {
        const i = new Image();
        i.onload = () => res(i);
        i.onerror = rej;
        i.src = url;
      });
      const scale = Math.min(1, 1280 / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * scale);
      c.height = Math.round(img.height * scale);
      c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
      return { name: f.name, type: 'image/jpeg', dataUrl: c.toDataURL('image/jpeg', 0.85) };
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  if (f.size > 8 * 1024 * 1024) throw new Error(tr('8MB 보다 큰 파일은 첨부할 수 없어요', "Files larger than 8 MB can't be attached"));
  return { name: f.name, type: f.type || 'application/octet-stream', dataUrl: await read(f) };
}

export function openDataUrl(dataUrl: string) {
  fetch(dataUrl)
    .then((r) => r.blob())
    .then((b) => window.open(URL.createObjectURL(b), '_blank'));
}

export function isTyping(e: KeyboardEvent) {
  const el = e.target as HTMLElement | null;
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable);
}
