import { addDays } from '../domain/dates';
import type { ISODate } from '../domain/types';
import { getLocale, intlLocale, t } from '../i18n';

// 날짜 표기는 화면 언어의 Intl 형식을 쓴다: ko ‘12월 10일 수요일’, en ‘Wednesday, December 10’
const cache = new Map<string, Intl.DateTimeFormat>();
function formatter(kind: 'monthDay' | 'full'): Intl.DateTimeFormat {
  const key = `${getLocale()}|${kind}`;
  let f = cache.get(key);
  if (!f) {
    const opts: Intl.DateTimeFormatOptions =
      kind === 'full'
        ? { timeZone: 'UTC', month: 'long', day: 'numeric', weekday: 'long' }
        : { timeZone: 'UTC', month: getLocale() === 'ko' ? 'long' : 'short', day: 'numeric' };
    f = new Intl.DateTimeFormat(intlLocale(), opts);
    cache.set(key, f);
  }
  return f;
}

/** ISO 날짜를 시간대와 무관한 UTC 자정으로 바꿔 형식만 빌린다 */
function utc(d: ISODate): Date {
  const [y, m, day] = d.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, day));
}

/** ‘12월 10일’ / ‘Dec 10’ */
export function monthDay(d: ISODate): string {
  return formatter('monthDay').format(utc(d));
}

/** ‘12월 10일 수요일’ / ‘Wednesday, December 10’ */
export function fullDate(d: ISODate): string {
  return formatter('full').format(utc(d));
}

/** 가까운 날짜는 ‘내일’처럼, 나머지는 ‘12월 10일’ */
export function relDate(d: ISODate, today: ISODate): string {
  if (d === addDays(today, 1)) return t('date.tomorrow');
  if (d === addDays(today, -1)) return t('date.yesterday');
  if (d === today) return t('nav.today');
  return monthDay(d);
}

/** 기기 시간대 기준 날짜 (동기화·삭제 시각 등) */
export function shortDateTime(ms: number): string {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, '0');
  return monthDay(`${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`);
}

/** 90 → ‘1시간 30분’ / ‘1 hr 30 min’ */
export function durationText(min: number): string {
  const h = Math.floor(min / 60);
  const m = Math.round(min % 60);
  if (h && m) return t('duration.hm', { h, m });
  if (h) return t('duration.h', { h });
  return t('duration.m', { m });
}
