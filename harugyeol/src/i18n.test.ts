import { afterEach, describe, expect, it } from 'vitest';
import { fmtDate, fmtDuration, fmtLongDate, fmtMonthYear, fmtTime, wd } from './dates';
import { __setLangForTest, tr } from './i18n';
import { parseInput } from './parse';
import { describeRepeat } from './repeat';
import { badges } from './stats';
import { seed } from './store';
import type { Repeat } from './types';

const today = '2026-12-14'; // 월요일

afterEach(() => __setLangForTest('ko'));

describe('언어 전환', () => {
  it('tr 은 지금 언어의 문구를 고른다', () => {
    expect(tr('오늘', 'Today')).toBe('오늘');
    __setLangForTest('en');
    expect(tr('오늘', 'Today')).toBe('Today');
  });

  it('날짜·시간 표기', () => {
    expect(fmtDate(today, today)).toBe('오늘');
    expect(fmtDate('2026-12-18', today)).toBe('12월 18일 (금)');
    expect(fmtTime('15:05')).toBe('오후 3:05');
    expect(fmtDuration(3900)).toBe('1시간 5분');

    __setLangForTest('en');
    expect(fmtDate(today, today)).toBe('Today');
    expect(fmtDate('2026-12-15', today)).toBe('Tomorrow');
    expect(fmtDate('2026-12-18', today)).toBe('Fri, Dec 18');
    expect(fmtDate('2027-01-05', today)).toBe('Tue, Jan 5, 2027');
    expect(fmtTime('15:05')).toBe('3:05 PM');
    expect(fmtTime('00:30')).toBe('12:30 AM');
    expect(fmtDuration(3900)).toBe('1h 5m');
    expect(fmtDuration(600)).toBe('10 min');
    expect(wd(1)).toBe('Mon');
    expect(fmtLongDate(new Date(2026, 11, 14))).toBe('Monday, Dec 14');
    expect(fmtMonthYear(2026, 11)).toBe('December 2026');
  });

  it('반복 설명', () => {
    const weekdays: Repeat = { unit: 'week', every: 1, weekdays: [1, 2, 3, 4, 5] };
    const nth: Repeat = { unit: 'month', every: 1, nth: { nth: 1, weekday: 3 } };
    expect(describeRepeat({ ...weekdays })).toBe('매주 평일');
    __setLangForTest('en');
    expect(describeRepeat({ ...weekdays })).toBe('Weekly on weekdays');
    expect(describeRepeat({ unit: 'week', every: 2, weekdays: [1, 3] })).toBe('Every other week on Mon, Wed');
    expect(describeRepeat({ ...nth })).toBe('Monthly on the first Wednesday');
    expect(describeRepeat({ unit: 'month', every: 1, monthDay: 22 })).toBe('Monthly on the 22nd');
    expect(describeRepeat({ unit: 'day', every: 3 })).toBe('Every 3 days');
    expect(describeRepeat({ unit: 'year', every: 1, month: 3, monthDay: 1 })).toBe('Yearly on Mar 1');
  });

  it('영어 화면에서도 영어 빠른 입력을 알아듣는다', () => {
    __setLangForTest('en');
    const p = parseInput('Dentist tomorrow 3pm #Personal !', today);
    expect(p.title).toBe('Dentist');
    expect(p.date).toBe('2026-12-15');
    expect(p.time).toBe('15:00');
    expect(p.category).toBe('Personal');
    expect(p.flagged).toBe(true);
    expect(p.found).toContain('flag');

    const r = parseInput('Gym every Mon and Wed at 7am', today);
    expect(r.title).toBe('Gym');
    expect(r.repeat).toMatchObject({ unit: 'week', weekdays: [1, 3] });
    expect(r.time).toBe('07:00');
  });

  it('배지 이름', () => {
    __setLangForTest('en');
    expect(badges([], [], 0)[0].name).toBe('First step');
  });

  it('처음 쓰는 영어 사용자는 영어 예시 데이터로 시작한다', () => {
    __setLangForTest('en');
    const d = seed();
    expect(d.categories.map((c) => c.name)).toEqual(['Personal', 'Work', 'Routine']);
    expect(d.templates.map((t) => t.name)).toEqual(['Plan my day', 'Weekly review', 'Evening routine']);
    expect(d.tasks[0].title).toMatch(/^Welcome to Harugyeol/);
  });
});
