/**
 * 화면 언어 (한국어 · English). 이 기기에만 저장한다 (원본 앱과 같다).
 * 문구는 쓰는 자리에서 tr('한국어', 'English') 로 둘을 함께 적는다. (t 는 할 일 변수 이름으로 많이 써서 tr)
 * 처음 열면: 저장된 값 → 없으면 브라우저 언어가 한국어면 ko, 아니면 en.
 */
import { useSyncExternalStore } from 'react';

export type Lang = 'ko' | 'en';
const KEY = 'harugyeol.lang';

function detect(): Lang {
  // 브라우저 밖(시험)에서는 한국어
  if (typeof window === 'undefined') return 'ko';
  try {
    const saved = localStorage.getItem(KEY);
    if (saved === 'ko' || saved === 'en') return saved;
  } catch {
    // localStorage 가 없는 곳(시험 환경)
  }
  if (typeof navigator === 'undefined') return 'ko';
  const langs = navigator.languages?.length ? navigator.languages : [navigator.language];
  return langs.some((l) => l?.toLowerCase().startsWith('ko')) ? 'ko' : 'en';
}

let lang: Lang = detect();
const subs = new Set<() => void>();
if (typeof document !== 'undefined') document.documentElement.lang = lang;

export const getLang = () => lang;
export const isEn = () => lang === 'en';
export const tr = (ko: string, en: string): string => (lang === 'en' ? en : ko);
/** 날짜·시간을 브라우저가 쓸 언어 태그 */
export const locale = () => (lang === 'en' ? 'en-US' : 'ko-KR');

export function setLang(l: Lang) {
  if (l === lang) return;
  lang = l;
  try {
    localStorage.setItem(KEY, l);
  } catch {
    // 저장 못 해도 이번에는 바꾼다
  }
  if (typeof document !== 'undefined') document.documentElement.lang = l;
  subs.forEach((f) => f());
}

export function useLang(): Lang {
  return useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => subs.delete(f);
    },
    () => lang,
  );
}

/** 시험용: 언어를 저장하지 않고 바꾼다 */
export function __setLangForTest(l: Lang) {
  lang = l;
}
