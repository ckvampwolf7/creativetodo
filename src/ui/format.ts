import { addDays, weekday } from '../domain/dates';
import type { ISODate } from '../domain/types';
import { t, type MessageKey } from '../i18n';

export function monthDay(d: ISODate): string {
  const [, m, day] = d.split('-').map(Number);
  return t('date.monthDay', { m, d: day });
}

export function fullDate(d: ISODate): string {
  const [, m, day] = d.split('-').map(Number);
  return t('date.full', { m, d: day, w: t(`weekday.${weekday(d)}` as MessageKey) });
}

/** 가까운 날짜는 ‘내일’처럼, 나머지는 ‘12월 10일’ */
export function relDate(d: ISODate, today: ISODate): string {
  if (d === addDays(today, 1)) return t('date.tomorrow');
  if (d === addDays(today, -1)) return t('date.yesterday');
  if (d === today) return t('nav.today');
  return monthDay(d);
}

export function shortDateTime(ms: number): string {
  const d = new Date(ms);
  return `${d.getMonth() + 1}월 ${d.getDate()}일`;
}

/** 90 → ‘1시간 30분’ */
export function durationText(min: number): string {
  const h = Math.floor(min / 60);
  const m = Math.round(min % 60);
  if (h && m) return t('duration.hm', { h, m });
  if (h) return t('duration.h', { h });
  return t('duration.m', { m });
}
