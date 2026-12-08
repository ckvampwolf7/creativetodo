import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { durationText, fullDate, monthDay, relDate } from '../ui/format';
import { en } from './en';
import { detectLocale, getLocale, initLocale, loadLocalePref, onLocaleChange, saveLocalePref, setLocale, t } from './index';
import { ko, type MessageKey } from './ko';

/** 문구 안의 {이름} 자리 (복수형 {n|a|b} 은 이름만) */
function slots(s: string): string[] {
  return [...new Set([...s.matchAll(/\{(\w+)(?:\|[^{}]*)?\}/g)].map((m) => m[1]))].sort();
}

function memoryStorage(): Storage {
  const m = new Map<string, string>();
  return {
    get length() {
      return m.size;
    },
    clear: () => m.clear(),
    getItem: (k) => m.get(k) ?? null,
    key: (i) => [...m.keys()][i] ?? null,
    removeItem: (k) => void m.delete(k),
    setItem: (k, v) => void m.set(k, String(v)),
  };
}

describe('영어 문구', () => {
  it('한국어의 모든 키가 있고 비어 있지 않다', () => {
    expect(Object.keys(en).sort()).toEqual(Object.keys(ko).sort());
    for (const [k, v] of Object.entries(en)) expect(v.trim(), k).not.toBe('');
  });

  it('값을 넣는 자리({n}, {date} 등)가 한국어와 같다', () => {
    for (const k of Object.keys(ko) as MessageKey[]) expect(slots(en[k]), k).toEqual(slots(ko[k]));
  });

  it('화면 문구에 한글이 남아 있지 않다 (언어 이름 제외)', () => {
    const allowed = new Set<MessageKey>(['lang.ko', 'settings.language']);
    for (const k of Object.keys(en) as MessageKey[]) if (!allowed.has(k)) expect(en[k], k).not.toMatch(/[가-힣]/);
  });
});

describe('언어 고르기', () => {
  let lang: { lang?: string };
  beforeEach(() => {
    vi.stubGlobal('localStorage', memoryStorage());
    lang = {};
    vi.stubGlobal('document', { documentElement: lang });
  });
  afterEach(() => {
    setLocale('ko');
    vi.unstubAllGlobals();
  });

  it('기기 언어가 한국어면 ko, 아니면 en', () => {
    expect(detectLocale(['ko-KR', 'en-US'])).toBe('ko');
    expect(detectLocale(['ko'])).toBe('ko');
    expect(detectLocale(['en-US', 'ko-KR'])).toBe('en');
    expect(detectLocale(['ja-JP'])).toBe('en');
    expect(detectLocale([])).toBe('en');
  });

  it('저장한 선택이 없으면 브라우저 언어를 따르고 <html lang> 을 맞춘다', () => {
    vi.stubGlobal('navigator', { languages: ['en-GB'], language: 'en-GB' });
    expect(loadLocalePref()).toBe('auto');
    expect(initLocale()).toBe('en');
    expect(lang.lang).toBe('en');
    expect(t('nav.inbox')).toBe('Inbox');

    vi.stubGlobal('navigator', { languages: ['ko-KR'], language: 'ko-KR' });
    expect(initLocale()).toBe('ko');
    expect(lang.lang).toBe('ko');
    expect(t('nav.inbox')).toBe('수신함');
  });

  it('설정에서 고르면 기기에 저장하고 즉시 바뀌며, 다음에 열 때도 유지된다', () => {
    vi.stubGlobal('navigator', { languages: ['ko-KR'], language: 'ko-KR' });
    initLocale();
    const seen: string[] = [];
    const stop = onLocaleChange(() => seen.push(getLocale()));

    saveLocalePref('en');
    expect(getLocale()).toBe('en');
    expect(t('settings.title')).toBe('Settings');
    expect(lang.lang).toBe('en');
    expect(seen).toEqual(['en']);

    // 앱을 다시 열어도 기기 언어(한국어) 대신 고른 언어
    setLocale('ko');
    expect(loadLocalePref()).toBe('en');
    expect(initLocale()).toBe('en');

    // ‘기기 언어 따르기’로 돌아가면 저장을 지우고 기기 언어로
    saveLocalePref('auto');
    expect(loadLocalePref()).toBe('auto');
    expect(getLocale()).toBe('ko');
    expect(t('settings.title')).toBe('설정');
    stop();
  });

  it('같은 언어를 다시 고르면 다시 그리지 않는다', () => {
    setLocale('en');
    const f = vi.fn();
    const stop = onLocaleChange(f);
    setLocale('en');
    expect(f).not.toHaveBeenCalled();
    stop();
  });
});

describe('언어별 표기', () => {
  afterEach(() => setLocale('ko'));

  it('영어 복수형', () => {
    setLocale('en');
    expect(t('search.count', { n: 1 })).toBe('1 result');
    expect(t('search.count', { n: 3 })).toBe('3 results');
    expect(t('task.carried', { n: 1 })).toBe('Carried over 1 day');
    expect(t('project.completeAsk', { n: 2 })).toBe('2 tasks are not finished yet.');
    setLocale('ko');
    expect(t('search.count', { n: 3 })).toBe('3개 찾음');
  });

  it('날짜·요일·소요 시간', () => {
    setLocale('ko');
    expect(fullDate('2026-12-09')).toBe('12월 9일 수요일');
    expect(monthDay('2026-12-09')).toBe('12월 9일');
    expect(relDate('2026-12-10', '2026-12-09')).toBe('내일');
    expect(durationText(90)).toBe('1시간 30분');
    expect(t('weekday.3')).toBe('수');

    setLocale('en');
    expect(fullDate('2026-12-09')).toBe('Wednesday, December 9');
    expect(monthDay('2026-12-09')).toBe('Dec 9');
    expect(relDate('2026-12-10', '2026-12-09')).toBe('Tomorrow');
    expect(t('task.due', { date: monthDay('2026-12-11') })).toBe('Due Dec 11');
    expect(durationText(90)).toBe('1 hr 30 min');
    expect(durationText(45)).toBe('45 min');
    expect(t('weekday.3')).toBe('Wed');
  });
});
