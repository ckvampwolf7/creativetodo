/**
 * 계획 시간대의 벽시계 시각 ↔ 절대 시각 변환. 일광절약시간 전환일도 Intl 로 정확히 계산한다.
 * 시간 블록과 약속은 절대 시각(ms)으로 저장하고, 표시와 일과 시간 계산만 벽시계로 한다.
 */
import type { ISODate, Millis } from './types';

export const MINUTE = 60_000;

const fmtCache = new Map<string, Intl.DateTimeFormat>();
function fmt(tz: string): Intl.DateTimeFormat {
  let f = fmtCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    fmtCache.set(tz, f);
  }
  return f;
}

interface Wall {
  y: number;
  mo: number;
  d: number;
  h: number;
  mi: number;
  s: number;
}

function wall(ms: Millis, tz: string): Wall {
  const parts = fmt(tz).formatToParts(new Date(ms));
  const n = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  return { y: n('year'), mo: n('month'), d: n('day'), h: n('hour') % 24, mi: n('minute'), s: n('second') };
}

/** 그 시각의 시간대 오프셋 (ms, 동쪽이 +) */
export function tzOffset(ms: Millis, tz: string): number {
  const w = wall(ms, tz);
  const asUTC = Date.UTC(w.y, w.mo - 1, w.d, w.h, w.mi, w.s);
  return asUTC - Math.floor(ms / 1000) * 1000;
}

/** 절대 시각 → 계획 시간대의 날짜와 자정부터의 분 */
export function toZoned(ms: Millis, tz: string): { date: ISODate; minutes: number } {
  const w = wall(ms, tz);
  const p = (x: number) => String(x).padStart(2, '0');
  return { date: `${w.y}-${p(w.mo)}-${p(w.d)}`, minutes: w.h * 60 + w.mi };
}

/** 계획 시간대의 날짜 + 분 → 절대 시각. 존재하지 않는 시각(봄 전환)은 앞뒤로 밀린다. */
export function fromZoned(date: ISODate, minutes: number, tz: string): Millis {
  const [y, m, d] = date.split('-').map(Number);
  const guess = Date.UTC(y, m - 1, d) + minutes * MINUTE;
  const off1 = tzOffset(guess, tz);
  let t = guess - off1;
  const off2 = tzOffset(t, tz);
  if (off2 !== off1) t = guess - off2;
  return t;
}

export function parseHM(hm: string): number {
  const [h, m] = hm.split(':').map(Number);
  return h * 60 + (m || 0);
}

export function formatHM(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/** 절대 시각을 'HH:MM' 으로 */
export function clock(ms: Millis, tz: string): string {
  return formatHM(toZoned(ms, tz).minutes);
}

export function dayWindow(date: ISODate, dayStart: string, dayEnd: string, tz: string): { start: Millis; end: Millis } {
  return { start: fromZoned(date, parseHM(dayStart), tz), end: fromZoned(date, parseHM(dayEnd), tz) };
}

/** 5분 단위로 올림 */
export function ceil5(ms: Millis): Millis {
  const step = 5 * MINUTE;
  return Math.ceil(ms / step) * step;
}

export function floorMinute(ms: Millis): Millis {
  return Math.floor(ms / MINUTE) * MINUTE;
}

/** 두 구간이 겹치는가. 끝과 다음 시작이 같으면 겹침이 아니다. */
export function overlaps(a: { start: Millis; end: Millis }, b: { start: Millis; end: Millis }): boolean {
  return a.start < b.end && b.start < a.end;
}
