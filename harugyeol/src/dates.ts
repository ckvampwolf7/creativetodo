import { isEn, locale, tr } from './i18n';
import type { YMD } from './types';

const pad = (n: number) => String(n).padStart(2, '0');

export function toYMD(d: Date): YMD {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
export function fromYMD(s: YMD): Date {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
}
export function todayYMD(now = new Date()): YMD {
  return toYMD(now);
}
export function addDays(s: YMD, n: number): YMD {
  const d = fromYMD(s);
  d.setDate(d.getDate() + n);
  return toYMD(d);
}
export function daysInMonth(y: number, m0: number): number {
  return new Date(y, m0 + 1, 0).getDate();
}
/** 월을 더하되 일은 그 달의 마지막 날을 넘지 않게 */
export function addMonths(s: YMD, n: number, day?: number): YMD {
  const d = fromYMD(s);
  const want = day ?? d.getDate();
  const t = new Date(d.getFullYear(), d.getMonth() + n, 1);
  t.setDate(Math.min(want, daysInMonth(t.getFullYear(), t.getMonth())));
  return toYMD(t);
}
export function weekday(s: YMD): number {
  return fromYMD(s).getDay();
}
export function diffDays(a: YMD, b: YMD): number {
  return Math.round((fromYMD(b).getTime() - fromYMD(a).getTime()) / 86400000);
}
export function startOfWeek(s: YMD, weekStart: 0 | 1): YMD {
  const wd = weekday(s);
  return addDays(s, -((wd - weekStart + 7) % 7));
}
/** y년 m0월의 n번째 weekday (n=-1 이면 마지막) */
export function nthWeekdayOfMonth(y: number, m0: number, nth: number, wd: number): YMD | null {
  if (nth === -1) {
    const last = daysInMonth(y, m0);
    const lastWd = new Date(y, m0, last).getDay();
    return toYMD(new Date(y, m0, last - ((lastWd - wd + 7) % 7)));
  }
  const firstWd = new Date(y, m0, 1).getDay();
  const day = 1 + ((wd - firstWd + 7) % 7) + (nth - 1) * 7;
  if (day > daysInMonth(y, m0)) return null;
  return toYMD(new Date(y, m0, day));
}
export function toMs(date: YMD, time: string): number {
  const [h, m] = time.split(':').map(Number);
  const d = fromYMD(date);
  d.setHours(h, m, 0, 0);
  return d.getTime();
}

export const WD_KO = ['일', '월', '화', '수', '목', '금', '토'];
const WD_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const WD_EN_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MON_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MON_EN_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** 요일 짧은 이름: 월 / Mon */
export const wd = (n: number) => (isEn() ? WD_EN[n] : WD_KO[n]);
/** 요일 긴 이름: 월요일 / Monday */
export const wdLong = (n: number) => (isEn() ? WD_EN_LONG[n] : WD_KO[n] + '요일');
/** 12월 14일 / Dec 14 */
export function fmtMonthDay(d: Date): string {
  return isEn() ? `${MON_EN[d.getMonth()]} ${d.getDate()}` : `${d.getMonth() + 1}월 ${d.getDate()}일`;
}
/** 12월 / December */
export const fmtMonth = (m0: number) => (isEn() ? MON_EN_LONG[m0] : `${m0 + 1}월`);
/** 2026년 12월 / December 2026 */
export function fmtMonthYear(y: number, m0: number): string {
  return isEn() ? `${MON_EN_LONG[m0]} ${y}` : `${y}년 ${m0 + 1}월`;
}
/** 12월 14일 월요일 / Monday, Dec 14 (withYear 면 연도까지) */
export function fmtLongDate(d: Date, withYear = false): string {
  if (isEn()) return `${WD_EN_LONG[d.getDay()]}, ${MON_EN[d.getMonth()]} ${d.getDate()}${withYear ? ', ' + d.getFullYear() : ''}`;
  return `${withYear ? d.getFullYear() + '년 ' : ''}${d.getMonth() + 1}월 ${d.getDate()}일 ${WD_KO[d.getDay()]}요일`;
}
export function fmtDate(s: YMD, today = todayYMD()): string {
  const diff = diffDays(today, s);
  if (diff === 0) return tr('오늘', 'Today');
  if (diff === 1) return tr('내일', 'Tomorrow');
  if (diff === -1) return tr('어제', 'Yesterday');
  if (diff === 2 && !isEn()) return '모레';
  const d = fromYMD(s);
  const sameYear = d.getFullYear() === fromYMD(today).getFullYear();
  if (isEn()) return `${WD_EN[d.getDay()]}, ${MON_EN[d.getMonth()]} ${d.getDate()}${sameYear ? '' : ', ' + d.getFullYear()}`;
  return `${sameYear ? '' : d.getFullYear() + '년 '}${d.getMonth() + 1}월 ${d.getDate()}일 (${WD_KO[d.getDay()]})`;
}
export function fmtTime(tm: string): string {
  const [h, m] = tm.split(':').map(Number);
  const hh = h % 12 === 0 ? 12 : h % 12;
  if (isEn()) return `${hh}:${pad(m)} ${h < 12 ? 'AM' : 'PM'}`;
  return `${h < 12 ? '오전' : '오후'} ${hh}:${pad(m)}`;
}
export function fmtDuration(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.round((sec % 3600) / 60);
  if (isEn()) return h ? `${h}h ${m}m` : `${m} min`;
  if (h) return `${h}시간 ${m}분`;
  return `${m}분`;
}
/** 시각(ms)을 언어에 맞게 */
export function fmtClock(ms: number, opts: Intl.DateTimeFormatOptions = { hour: 'numeric', minute: '2-digit' }): string {
  return new Date(ms).toLocaleString(locale(), opts);
}
