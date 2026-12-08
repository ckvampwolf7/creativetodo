/**
 * 화면 언어 (한국어·영어).
 * - 기본값: 기기·브라우저 언어가 한국어면 ko, 아니면 en.
 * - 설정에서 고른 언어는 이 기기(localStorage)에만 저장한다.
 * - 바꾸면 구독자(main.tsx)가 화면을 다시 그리고 <html lang> 도 맞춘다.
 */
import { en } from './en';
import { ko, type MessageKey, type Messages } from './ko';

export type Locale = 'ko' | 'en';
/** 'auto' = 기기 언어를 따른다 */
export type LocalePref = Locale | 'auto';

export const LOCALES: readonly Locale[] = ['ko', 'en'];
const LOCALE_KEY = 'creativetodo.locale';

const dictionaries: Record<Locale, Messages> = { ko, en };
let locale: Locale = 'ko';
let current: Messages = ko;
const listeners = new Set<() => void>();

/** 언어 목록(가장 선호하는 것부터)에서 화면 언어를 고른다: 첫 언어가 한국어면 ko, 아니면 en */
export function detectLocale(languages?: readonly (string | undefined)[]): Locale {
  const list = languages ?? (typeof navigator !== 'undefined' ? [...(navigator.languages ?? []), navigator.language] : []);
  const first = list.find((l): l is string => !!l);
  return first && first.toLowerCase().startsWith('ko') ? 'ko' : 'en';
}

export function loadLocalePref(): LocalePref {
  try {
    const v = globalThis.localStorage?.getItem(LOCALE_KEY);
    return v === 'ko' || v === 'en' ? v : 'auto';
  } catch {
    return 'auto';
  }
}

export function resolveLocale(pref: LocalePref): Locale {
  return pref === 'auto' ? detectLocale() : pref;
}

let languageListening = false;

/** 저장한 선택(없으면 기기 언어)으로 화면 언어를 정한다. 앱을 열 때 한 번 부른다. */
export function initLocale(): Locale {
  setLocale(resolveLocale(loadLocalePref()));
  // ‘기기 언어 따르기’일 때 브라우저·기기 언어를 바꾸면 따라간다
  if (typeof window !== 'undefined' && !languageListening) {
    languageListening = true;
    window.addEventListener('languagechange', () => {
      if (loadLocalePref() === 'auto') setLocale(detectLocale());
    });
  }
  return locale;
}

/** 설정에서 언어를 고른다. 이 기기에만 저장하고 즉시 적용한다. */
export function saveLocalePref(pref: LocalePref): void {
  try {
    if (pref === 'auto') globalThis.localStorage?.removeItem(LOCALE_KEY);
    else globalThis.localStorage?.setItem(LOCALE_KEY, pref);
  } catch {
    // 저장하지 못해도 이번 실행에는 적용한다
  }
  setLocale(resolveLocale(pref));
}

export function setLocale(next: string): void {
  const l: Locale = next === 'en' ? 'en' : next === 'ko' ? 'ko' : locale;
  const changed = l !== locale;
  locale = l;
  current = dictionaries[l];
  if (typeof document !== 'undefined') document.documentElement.lang = l;
  if (changed) listeners.forEach((f) => f());
}

export function getLocale(): Locale {
  return locale;
}

/** Intl 에 넘길 언어 태그 */
export function intlLocale(): string {
  return locale === 'ko' ? 'ko-KR' : 'en-US';
}

export function onLocaleChange(f: () => void): () => void {
  listeners.add(f);
  return () => listeners.delete(f);
}

let plural: Intl.PluralRules | null = null;
let pluralLocale: Locale | null = null;
function pluralRules(): Intl.PluralRules {
  if (!plural || pluralLocale !== locale) {
    plural = new Intl.PluralRules(intlLocale());
    pluralLocale = locale;
  }
  return plural;
}

/**
 * 문구를 가져와 {이름} 자리에 값을 넣는다.
 * 복수형: {n|task|tasks} 는 n 이 1 이면 앞, 아니면 뒤 (영어 문구에서 쓴다).
 */
export function t(key: MessageKey, params?: Record<string, string | number>): string {
  let s: string = current[key] ?? ko[key] ?? key;
  if (params) {
    s = s.replace(/\{(\w+)\|([^|{}]*)\|([^{}]*)\}/g, (all, name: string, one: string, other: string) => {
      if (!(name in params)) return all;
      return pluralRules().select(Number(params[name])) === 'one' ? one : other;
    });
    for (const [k, v] of Object.entries(params)) s = s.replaceAll(`{${k}}`, String(v));
  }
  return s;
}

export type { MessageKey, Messages };
