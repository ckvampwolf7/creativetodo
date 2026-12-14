import { addDays, addMonths, diffDays, fmtMonthDay, fromYMD, nthWeekdayOfMonth, startOfWeek, toYMD, wd, wdLong, weekday, WD_KO } from './dates';
import { isEn } from './i18n';
import type { Repeat, YMD } from './types';

/** date 이상인 첫 반복 날짜 (반복 시작일 정하기) */
export function firstOnOrAfter(r: Repeat, date: YMD): YMD {
  if (r.unit === 'week' && r.weekdays?.length) {
    for (let i = 0; i < 7; i++) {
      const d = addDays(date, i);
      if (r.weekdays.includes(weekday(d))) return d;
    }
  }
  if (r.unit === 'month') {
    const base = fromYMD(date);
    for (let i = 0; i < 24; i++) {
      const y = base.getFullYear();
      const m0 = base.getMonth() + i;
      const cand = candidateInMonth(r, new Date(y, m0, 1).getFullYear(), new Date(y, m0, 1).getMonth());
      if (cand && cand >= date) return cand;
    }
  }
  if (r.unit === 'year' && r.month && r.monthDay) {
    const y = fromYMD(date).getFullYear();
    for (let i = 0; i < 2; i++) {
      const c = addMonths(toYMD(new Date(y + i, r.month - 1, 1)), 0, r.monthDay);
      if (c >= date) return c;
    }
  }
  return date;
}

function candidateInMonth(r: Repeat, y: number, m0: number): YMD | null {
  if (r.nth) return nthWeekdayOfMonth(y, m0, r.nth.nth, r.nth.weekday);
  return addMonths(toYMD(new Date(y, m0, 1)), 0, r.monthDay ?? 1);
}

/** from 다음(초과) 반복 날짜 */
export function nextAfter(r: Repeat, from: YMD): YMD {
  const every = Math.max(1, r.every || 1);
  switch (r.unit) {
    case 'day':
      return addDays(from, every);
    case 'week': {
      const days = r.weekdays?.length ? r.weekdays : [weekday(from)];
      const anchor = startOfWeek(from, 0);
      for (let i = 1; i <= 7 * every + 7; i++) {
        const d = addDays(from, i);
        const weeks = Math.floor(diffDays(anchor, startOfWeek(d, 0)) / 7);
        if (weeks % every === 0 && days.includes(weekday(d))) return d;
      }
      return addDays(from, 7 * every);
    }
    case 'month': {
      const f = fromYMD(from);
      for (let k = 1; k <= 24; k++) {
        const t = new Date(f.getFullYear(), f.getMonth() + every * k, 1);
        const c = candidateInMonth({ ...r, monthDay: r.monthDay ?? f.getDate() }, t.getFullYear(), t.getMonth());
        if (c && c > from) return c;
      }
      return addMonths(from, every);
    }
    case 'year': {
      const f = fromYMD(from);
      const month = r.month ?? f.getMonth() + 1;
      const day = r.monthDay ?? f.getDate();
      return addMonths(toYMD(new Date(f.getFullYear() + every, month - 1, 1)), 0, day);
    }
  }
}

/** 완료 후 다음 날짜: 이미 지나간 회차는 건너뛰고 오늘 이후 첫 회차 */
export function nextOccurrence(r: Repeat, from: YMD, today: YMD): YMD {
  let n = nextAfter(r, from);
  let guard = 0;
  while (n < today && guard++ < 1000) n = nextAfter(r, n);
  return n;
}

/** start(포함)부터 end(포함)까지 반복 날짜 목록 */
export function occurrencesBetween(r: Repeat, first: YMD, start: YMD, end: YMD, limit = 200): YMD[] {
  const out: YMD[] = [];
  let d = first;
  let guard = 0;
  while (d <= end && guard++ < 2000 && out.length < limit) {
    if (d >= start) out.push(d);
    d = nextAfter(r, d);
  }
  return out;
}

const NTH_KO: Record<number, string> = { 1: '첫째', 2: '둘째', 3: '셋째', 4: '넷째', [-1]: '마지막' };
const NTH_EN: Record<number, string> = { 1: 'first', 2: 'second', 3: 'third', 4: 'fourth', [-1]: 'last' };
const ord = (n: number) => n + (n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th');

export function describeRepeat(r: Repeat): string {
  return isEn() ? describeEn(r) : describeKo(r);
}

function describeKo(r: Repeat): string {
  const e = r.every > 1;
  switch (r.unit) {
    case 'day':
      return e ? `${r.every}일마다` : '매일';
    case 'week': {
      const ds = [...(r.weekdays ?? [])].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7));
      let days = ds.map((d) => WD_KO[d]).join('·');
      if (ds.join() === '1,2,3,4,5') days = '평일';
      if (ds.length === 2 && ds.includes(0) && ds.includes(6)) days = '주말';
      if (ds.length === 7) days = '모든 요일';
      const head = r.every === 2 ? '격주' : e ? `${r.every}주마다` : '매주';
      return days ? `${head} ${days}` : head;
    }
    case 'month': {
      const head = e ? `${r.every}개월마다` : '매월';
      if (r.nth) return `${head} ${NTH_KO[r.nth.nth]} ${WD_KO[r.nth.weekday]}요일`;
      return r.monthDay ? `${head} ${r.monthDay}일` : head;
    }
    case 'year':
      return (e ? `${r.every}년마다` : '매년') + (r.month && r.monthDay ? ` ${r.month}월 ${r.monthDay}일` : '');
  }
}

function describeEn(r: Repeat): string {
  const e = r.every > 1;
  switch (r.unit) {
    case 'day':
      return e ? `Every ${r.every} days` : 'Daily';
    case 'week': {
      const ds = [...(r.weekdays ?? [])].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7));
      let days = ds.map((d) => wd(d)).join(', ');
      if (ds.join() === '1,2,3,4,5') days = 'weekdays';
      if (ds.length === 2 && ds.includes(0) && ds.includes(6)) days = 'weekends';
      if (ds.length === 7) days = 'every day';
      const head = r.every === 2 ? 'Every other week' : e ? `Every ${r.every} weeks` : 'Weekly';
      return days ? `${head} on ${days}` : head;
    }
    case 'month': {
      const head = e ? `Every ${r.every} months` : 'Monthly';
      if (r.nth) return `${head} on the ${NTH_EN[r.nth.nth]} ${wdLong(r.nth.weekday)}`;
      return r.monthDay ? `${head} on the ${ord(r.monthDay)}` : head;
    }
    case 'year':
      return (e ? `Every ${r.every} years` : 'Yearly') + (r.month && r.monthDay ? ` on ${fmtMonthDay(new Date(2000, r.month - 1, r.monthDay))}` : '');
  }
}
