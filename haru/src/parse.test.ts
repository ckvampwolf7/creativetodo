import { describe, expect, it } from 'vitest';
import { parseInput, splitInput } from './parse';

// 2026-12-09 는 수요일
const T = '2026-12-09';

describe('parseInput', () => {
  it('오늘/내일 + 오후 시간', () => {
    const p = parseInput('내일 오후 3시에 치과', T);
    expect(p.date).toBe('2026-12-10');
    expect(p.time).toBe('15:00');
    expect(p.title).toBe('치과');
  });
  it('시 반, 분', () => {
    expect(parseInput('오전 9시 반 회의', T).time).toBe('09:30');
    expect(parseInput('7시 20분 기상', T).time).toBe('07:20');
    expect(parseInput('3시 회의', T).time).toBe('15:00');
    expect(parseInput('call mom at 5pm', T).time).toBe('17:00');
    expect(parseInput('standup 9:15', T).time).toBe('09:15');
  });
  it('요일과 다음 주', () => {
    expect(parseInput('금요일 보고서', T).date).toBe('2026-12-11');
    expect(parseInput('다음주 월요일 발표', T).date).toBe('2026-12-14');
    expect(parseInput('수요일 운동', T).date).toBe(T);
    expect(parseInput('next friday report', T).date).toBe('2026-12-11');
  });
  it('M월 D일, N일 후', () => {
    expect(parseInput('12월 25일 크리스마스', T).date).toBe('2026-12-25');
    expect(parseInput('3월 1일 개학', T).date).toBe('2027-03-01');
    expect(parseInput('3일 후 반납', T).date).toBe('2026-12-12');
    expect(parseInput('20일 월세', T).date).toBe('2026-12-20');
  });
  it('반복: 매일, 매주 요일들, 격주, N주마다', () => {
    const a = parseInput('매일 아침 8시 물 마시기', T);
    expect(a.repeat).toEqual({ unit: 'day', every: 1 });
    expect(a.time).toBe('08:00');
    expect(a.title).toBe('물 마시기');
    const b = parseInput('매주 월 수 금 7시 운동', T);
    expect(b.repeat).toMatchObject({ unit: 'week', every: 1, weekdays: [1, 3, 5] });
    expect(b.date).toBe(T);
    expect(b.title).toBe('운동');
    expect(parseInput('격주 화요일 청소', T).repeat).toMatchObject({ unit: 'week', every: 2, weekdays: [2] });
    expect(parseInput('3주마다 분리수거', T).repeat).toMatchObject({ unit: 'week', every: 3 });
    expect(parseInput('평일 출근 체크', T).repeat).toMatchObject({ weekdays: [1, 2, 3, 4, 5] });
  });
  it('반복: 매달 첫째 수요일, every first wednesday', () => {
    const a = parseInput('매달 첫째 수요일 팀 회의', T);
    expect(a.repeat).toMatchObject({ unit: 'month', nth: { nth: 1, weekday: 3 } });
    expect(a.date).toBe('2027-01-06');
    expect(a.title).toBe('팀 회의');
    expect(parseInput('every first wednesday of the month review', T).repeat).toMatchObject({ nth: { nth: 1, weekday: 3 } });
    expect(parseInput('매월 25일 카드값', T).date).toBe('2026-12-25');
  });
  it('카테고리, 깃발, 알림', () => {
    const p = parseInput('내일 10시 은행 #개인 ! 30분 전 알림', T);
    expect(p.category).toBe('개인');
    expect(p.flagged).toBe(true);
    expect(p.reminder).toBe(30);
    expect(p.time).toBe('10:00');
    expect(p.title).toBe('은행');
  });
  it('아무것도 없으면 제목만', () => {
    const p = parseInput('우유 사기', T);
    expect(p).toMatchObject({ title: '우유 사기', flagged: false });
    expect(p.date).toBeUndefined();
  });
});

describe('splitInput', () => {
  it('쉼표·줄바꿈·그리고', () => {
    expect(splitInput('우유, 계란\n빵 그리고 커피')).toEqual(['우유', '계란', '빵', '커피']);
  });
});
