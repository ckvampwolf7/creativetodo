import { describe, expect, it } from 'vitest';
import { describeRepeat, nextAfter, nextOccurrence, occurrencesBetween } from './repeat';

describe('nextAfter', () => {
  it('매일·N일', () => {
    expect(nextAfter({ unit: 'day', every: 1 }, '2026-12-31')).toBe('2027-01-01');
    expect(nextAfter({ unit: 'day', every: 3 }, '2026-12-09')).toBe('2026-12-12');
  });
  it('매주 여러 요일, 격주', () => {
    const r = { unit: 'week' as const, every: 1, weekdays: [1, 3, 5] };
    expect(nextAfter(r, '2026-12-09')).toBe('2026-12-11');
    expect(nextAfter(r, '2026-12-11')).toBe('2026-12-14');
    const r2 = { unit: 'week' as const, every: 2, weekdays: [2] };
    expect(nextAfter(r2, '2026-12-08')).toBe('2026-12-22');
  });
  it('매달 날짜(말일 보정)와 N번째 요일', () => {
    expect(nextAfter({ unit: 'month', every: 1, monthDay: 31 }, '2027-01-31')).toBe('2027-02-28');
    expect(nextAfter({ unit: 'month', every: 1, monthDay: 31 }, '2027-02-28')).toBe('2027-03-31');
    expect(nextAfter({ unit: 'month', every: 1, nth: { nth: 1, weekday: 3 } }, '2027-01-06')).toBe('2027-02-03');
    expect(nextAfter({ unit: 'month', every: 1, nth: { nth: -1, weekday: 5 } }, '2026-12-25')).toBe('2027-01-29');
  });
  it('매년', () => {
    expect(nextAfter({ unit: 'year', every: 1, month: 2, monthDay: 29 }, '2028-02-29')).toBe('2029-02-28');
  });
});

describe('nextOccurrence', () => {
  it('지난 회차는 건너뛴다', () => {
    expect(nextOccurrence({ unit: 'day', every: 1 }, '2026-12-01', '2026-12-09')).toBe('2026-12-09');
  });
});

describe('occurrencesBetween', () => {
  it('범위 안의 날짜', () => {
    expect(occurrencesBetween({ unit: 'week', every: 1, weekdays: [1] }, '2026-12-07', '2026-12-08', '2026-12-31')).toEqual(['2026-12-14', '2026-12-21', '2026-12-28']);
  });
});

describe('describeRepeat', () => {
  it('문장', () => {
    expect(describeRepeat({ unit: 'week', every: 1, weekdays: [1, 2, 3, 4, 5] })).toBe('매주 평일');
    expect(describeRepeat({ unit: 'month', every: 1, nth: { nth: 1, weekday: 3 } })).toBe('매월 첫째 수요일');
    expect(describeRepeat({ unit: 'week', every: 3, weekdays: [0] })).toBe('3주마다 일');
  });
});
