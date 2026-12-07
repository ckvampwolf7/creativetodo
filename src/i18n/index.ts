import { ko, type MessageKey } from './ko';

const dictionaries: Record<string, Record<MessageKey, string>> = { ko };
let current: Record<MessageKey, string> = ko;

export function setLocale(locale: string): void {
  current = dictionaries[locale] ?? ko;
}

export function t(key: MessageKey, params?: Record<string, string | number>): string {
  let s: string = current[key] ?? key;
  if (params) for (const [k, v] of Object.entries(params)) s = s.replaceAll(`{${k}}`, String(v));
  return s;
}

export type { MessageKey };
