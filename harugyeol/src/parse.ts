/**
 * 빠른 입력 문장에서 날짜·시간·반복·알림·카테고리·깃발을 찾아낸다.
 * 예) "내일 오후 3시 치과 #개인 !" / "매주 월 수 금 7시 운동" / "매달 첫째 수요일 회의"
 */
import { tr } from './i18n';
import { addDays, addMonths, fromYMD, toYMD, weekday } from './dates';
import { firstOnOrAfter } from './repeat';
import type { Repeat, YMD } from './types';

export interface Parsed {
  title: string;
  date?: YMD;
  time?: string;
  repeat?: Repeat;
  /** 알림 오프셋(분). undefined = 말하지 않음 */
  reminder?: number;
  category?: string;
  flagged: boolean;
  /** 찾아낸 것들 (입력창 아래 칩으로 보여준다) */
  found: string[];
}

const P = '(?:에는|에|까지|부터|마다)?';
const KO_WD: Record<string, number> = { 일: 0, 월: 1, 화: 2, 수: 3, 목: 4, 금: 5, 토: 6 };
const EN_WD: Record<string, number> = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };
const EN_WD_RE = '(sun|mon|tue|wed|thu|fri|sat)(?:day|sday|nesday|rsday|urday)?';
const NTH: Record<string, number> = {
  첫: 1, 첫째: 1, 첫번째: 1, 둘째: 2, 두번째: 2, 셋째: 3, 세번째: 3, 넷째: 4, 네번째: 4, 마지막: -1,
  first: 1, '1st': 1, second: 2, '2nd': 2, third: 3, '3rd': 3, fourth: 4, '4th': 4, last: -1,
};

function pad(n: number) {
  return String(n).padStart(2, '0');
}

function koDays(s: string): number[] {
  const out = new Set<number>();
  for (const ch of s.replace(/요일/g, '')) if (ch in KO_WD) out.add(KO_WD[ch]);
  return [...out];
}
function enDays(s: string): number[] {
  const out = new Set<number>();
  for (const m of s.toLowerCase().matchAll(new RegExp(EN_WD_RE, 'g'))) out.add(EN_WD[m[1]]);
  return [...out];
}

export function parseInput(input: string, today: YMD): Parsed {
  let s = ' ' + input.trim() + ' ';
  const res: Parsed = { title: '', flagged: false, found: [] };
  const take = (re: RegExp, fn: (m: RegExpMatchArray) => boolean | void): boolean => {
    const m = s.match(re);
    if (!m || m.index === undefined) return false;
    if (fn(m) === false) return false;
    s = s.slice(0, m.index) + ' ' + s.slice(m.index + m[0].length);
    return true;
  };

  // ── 카테고리 #이름, 깃발 ! ──
  take(/\s#([^\s#!]+)/, (m) => {
    res.category = m[1];
    res.found.push('#' + m[1]);
  });
  take(/\s!{1,3}(?=\s)/, () => {
    res.flagged = true;
    res.found.push(tr('깃발', 'flag'));
  });

  // ── 알림 ──
  take(new RegExp(`\\s(\\d+)\\s*(분|시간)\\s*전\\s*(?:에\\s*)?알림(?:\\s*(?:줘|해줘|설정))?`), (m) => {
    res.reminder = Number(m[1]) * (m[2] === '시간' ? 60 : 1);
  }) ||
    take(/\sremind\s+me\s+(\d+)\s*(min|minutes?|h|hours?)\s+before/i, (m) => {
      res.reminder = Number(m[1]) * (m[2].startsWith('h') ? 60 : 1);
    }) ||
    take(/\s(?:알림(?:\s*(?:줘|해줘|설정))?|remind\s+me(?:\s+to)?)(?=\s)/i, () => {
      res.reminder = 0;
    });

  // ── 반복 ──
  const setRepeat = (r: Repeat, label: string) => {
    res.repeat = r;
    res.found.push(label);
  };
  const repeatRules: [RegExp, (m: RegExpMatchArray) => Repeat | null][] = [
    [new RegExp(`(?:매월|매달|every\\s+month\\s+on\\s+the)\\s*(첫\\s*번?\\s*째|첫|두\\s*번\\s*째|둘\\s*째|세\\s*번\\s*째|셋\\s*째|네\\s*번\\s*째|넷\\s*째|마지막)\\s*(?:주\\s*)?([월화수목금토일])\\s*요일${P}`), (m) => ({ unit: 'month', every: 1, nth: { nth: NTH[m[1].replace(/\s/g, '')], weekday: KO_WD[m[2]] } })],
    [new RegExp(`every\\s+(first|second|third|fourth|last|1st|2nd|3rd|4th)\\s+${EN_WD_RE}(?:\\s+of\\s+(?:the|every)\\s+month)?`, 'i'), (m) => ({ unit: 'month', every: 1, nth: { nth: NTH[m[1].toLowerCase()], weekday: EN_WD[m[2].toLowerCase()] } })],
    [new RegExp(`(?:매월|매달)\\s*(\\d{1,2})\\s*일${P}`), (m) => ({ unit: 'month', every: 1, monthDay: Number(m[1]) })],
    [/every\s+month\s+on\s+the\s+(\d{1,2})(?:st|nd|rd|th)?/i, (m) => ({ unit: 'month', every: 1, monthDay: Number(m[1]) })],
    [new RegExp(`매년\\s*(\\d{1,2})\\s*월\\s*(\\d{1,2})\\s*일${P}`), (m) => ({ unit: 'year', every: 1, month: Number(m[1]), monthDay: Number(m[2]) })],
    [new RegExp(`(\\d+)\\s*일\\s*마다|every\\s+(\\d+)\\s+days?`, 'i'), (m) => ({ unit: 'day', every: Number(m[1] ?? m[2]) })],
    [new RegExp(`(\\d+)\\s*(?:개월|달)\\s*마다|every\\s+(\\d+)\\s+months?`, 'i'), (m) => ({ unit: 'month', every: Number(m[1] ?? m[2]) })],
    [new RegExp(`(\\d+)\\s*년\\s*마다|every\\s+(\\d+)\\s+years?`, 'i'), (m) => ({ unit: 'year', every: Number(m[1] ?? m[2]) })],
    [new RegExp(`(?:매주\\s*)?평일\\s*(?:마다)?(?=\\s)|every\\s+weekdays?|on\\s+weekdays`, 'i'), () => ({ unit: 'week', every: 1, weekdays: [1, 2, 3, 4, 5] })],
    [new RegExp(`(?:매주\\s*주말|주말\\s*마다)${P}|every\\s+weekends?`, 'i'), () => ({ unit: 'week', every: 1, weekdays: [6, 0] })],
    [new RegExp(`(?:(\\d+)\\s*주\\s*마다|매주|격주|every\\s+(\\d+)\\s+weeks?)\\s*((?:[월화수목금토일](?:요일)?\\s*(?:[,·/]|와|과|및|랑|하고)?\\s*)*)${P}`, 'i'), (m) => {
      const every = m[0].startsWith('격주') ? 2 : Number(m[1] ?? m[2] ?? 1);
      return { unit: 'week', every, weekdays: koDays(m[3] ?? '') };
    }],
    [new RegExp(`every\\s+(other\\s+)?((?:${EN_WD_RE}(?:\\s*(?:,|and|&)\\s*)?)+)`, 'i'), (m) => ({ unit: 'week', every: m[1] ? 2 : 1, weekdays: enDays(m[2]) })],
    [/every\s+other\s+week|biweekly/i, () => ({ unit: 'week', every: 2 })],
    [/매일|날마다|every\s*day|daily/i, () => ({ unit: 'day', every: 1 })],
    [/(?:every\s+week|weekly)/i, () => ({ unit: 'week', every: 1 })],
    [/매월|매달|every\s+month|monthly/i, () => ({ unit: 'month', every: 1 })],
    [/매년|해마다|every\s+year|yearly|annually/i, () => ({ unit: 'year', every: 1 })],
  ];
  for (const [re, make] of repeatRules) {
    let label = '';
    const ok = take(re, (m) => {
      const r = make(m);
      if (!r) return false;
      label = m[0].trim();
      res.repeat = r;
    });
    if (ok) {
      setRepeat(res.repeat!, label.replace(/(에는|에|까지|부터)$/, ''));
      break;
    }
  }

  // ── 날짜 ──
  const setDate = (d: YMD, label: string) => {
    res.date = d;
    res.found.push(label);
  };
  const t = fromYMD(today);
  const dateRules: [RegExp, (m: RegExpMatchArray) => YMD | null][] = [
    [new RegExp(`(\\d{4})[-./](\\d{1,2})[-./](\\d{1,2})${P}`), (m) => toYMD(new Date(+m[1], +m[2] - 1, +m[3]))],
    [new RegExp(`(?:(\\d{4})\\s*년\\s*)?(\\d{1,2})\\s*월\\s*(\\d{1,2})\\s*일${P}`), (m) => {
      const y = m[1] ? +m[1] : t.getFullYear();
      let d = toYMD(new Date(y, +m[2] - 1, +m[3]));
      if (!m[1] && d < today) d = toYMD(new Date(y + 1, +m[2] - 1, +m[3]));
      return d;
    }],
    [/(?<![\d:])(\d{1,2})\/(\d{1,2})(?![\d:])/, (m) => {
      let d = toYMD(new Date(t.getFullYear(), +m[1] - 1, +m[2]));
      if (d < today) d = toYMD(new Date(t.getFullYear() + 1, +m[1] - 1, +m[2]));
      return d;
    }],
    [new RegExp(`(\\d+)\\s*(일|주|개월|달|년)\\s*(?:후|뒤)${P}`), (m) => {
      const n = +m[1];
      if (m[2] === '일') return addDays(today, n);
      if (m[2] === '주') return addDays(today, n * 7);
      if (m[2] === '년') return addMonths(today, n * 12);
      return addMonths(today, n);
    }],
    [/in\s+(\d+)\s+(day|week|month)s?/i, (m) => {
      const n = +m[1];
      const u = m[2].toLowerCase();
      return u === 'day' ? addDays(today, n) : u === 'week' ? addDays(today, n * 7) : addMonths(today, n);
    }],
    [new RegExp(`(오늘|today|tonight|내일|tomorrow|모레|내일모레|글피)${P}`, 'i'), (m) => {
      const w = m[1].toLowerCase();
      if (w === '오늘' || w === 'today') return today;
      if (w === 'tonight') {
        res.time ??= '20:00';
        return today;
      }
      if (w === '내일' || w === 'tomorrow') return addDays(today, 1);
      if (w === '모레' || w === '내일모레') return addDays(today, 2);
      return addDays(today, 3);
    }],
    [new RegExp(`(이번\\s*주|다음\\s*주|담주|다다음\\s*주)?\\s*([월화수목금토일])\\s*요일${P}`), (m) => {
      const wd = KO_WD[m[2]];
      const which = (m[1] ?? '').replace(/\s/g, '');
      if (!which) {
        const diff = (wd - weekday(today) + 7) % 7;
        return addDays(today, diff);
      }
      const mon = addDays(today, -((weekday(today) + 6) % 7)); // 이번 주 월요일
      const offset = which === '이번주' ? 0 : which === '다다음주' ? 14 : 7;
      return addDays(mon, offset + ((wd + 6) % 7));
    }],
    [new RegExp(`(?:\\b(next|this)\\s+)?\\b${EN_WD_RE}\\b`, 'i'), (m) => {
      const wd = EN_WD[m[2].toLowerCase()];
      let diff = (wd - weekday(today) + 7) % 7;
      if (m[1]?.toLowerCase() === 'next' && diff === 0) diff = 7;
      return addDays(today, diff);
    }],
    [new RegExp(`(이번\\s*)?주말${P}|this\\s+weekend`, 'i'), () => addDays(today, (6 - weekday(today) + 7) % 7)],
    [new RegExp(`(다음\\s*주|담주|next\\s+week)${P}`, 'i'), () => addDays(today, 7 - ((weekday(today) + 6) % 7))],
    [new RegExp(`(다음\\s*달|next\\s+month)${P}`, 'i'), () => toYMD(new Date(t.getFullYear(), t.getMonth() + 1, 1))],
    [new RegExp(`(?<![\\d월])(\\d{1,2})\\s*일${P}(?=\\s)`), (m) => {
      const day = +m[1];
      if (day < 1 || day > 31) return null;
      let d = addMonths(toYMD(new Date(t.getFullYear(), t.getMonth(), 1)), 0, day);
      if (d < today) d = addMonths(toYMD(new Date(t.getFullYear(), t.getMonth() + 1, 1)), 0, day);
      return d;
    }],
  ];
  for (const [re, make] of dateRules) {
    let val: YMD | null = null;
    let label = '';
    if (take(re, (m) => {
      val = make(m);
      if (!val) return false;
      label = m[0].trim().replace(/(에는|에|까지|부터|마다)$/, '');
    })) {
      setDate(val!, label);
      break;
    }
  }

  // ── 시간 ──
  const setTime = (h: number, min: number, label: string) => {
    if (h > 23 || min > 59) return false;
    res.time = `${pad(h)}:${pad(min)}`;
    res.found.push(label);
  };
  const timeRules: [RegExp, (m: RegExpMatchArray) => false | void][] = [
    [new RegExp(`(오전|오후|아침|낮|저녁|밤|새벽)?\\s*(\\d{1,2})\\s*시\\s*(?:(\\d{1,2})\\s*분|(반))?${P}`), (m) => {
      let h = +m[2];
      const min = m[4] ? 30 : m[3] ? +m[3] : 0;
      const ap = m[1];
      if ((ap === '오후' || ap === '저녁' || ap === '밤' || ap === '낮') && h < 12) h += 12;
      else if ((ap === '오전' || ap === '새벽' || ap === '아침') && h === 12) h = 0;
      else if (!ap && h >= 1 && h <= 6) h += 12;
      if (ap === '낮' && h >= 18) h -= 12;
      return setTime(h, min, m[0].trim().replace(/(에는|에|까지|부터|마다)$/, ''));
    }],
    [/(?<!\d)(\d{1,2}):(\d{2})\s*(am|pm)?/i, (m) => {
      let h = +m[1];
      const ap = m[3]?.toLowerCase();
      if (ap === 'pm' && h < 12) h += 12;
      if (ap === 'am' && h === 12) h = 0;
      return setTime(h, +m[2], m[0].trim());
    }],
    [/(?:\bat\s+)?\b(\d{1,2})\s*(am|pm)\b/i, (m) => {
      let h = +m[1];
      if (m[2].toLowerCase() === 'pm' && h < 12) h += 12;
      if (m[2].toLowerCase() === 'am' && h === 12) h = 0;
      return setTime(h, 0, m[0].trim());
    }],
    [/\bat\s+(\d{1,2})\b/i, (m) => {
      let h = +m[1];
      if (h >= 1 && h <= 6) h += 12;
      return setTime(h, 0, m[0].trim());
    }],
    [/정오|\bnoon\b/i, () => setTime(12, 0, tr('정오', 'noon'))],
    [/(아침|점심|저녁|밤)\s*에(?=\s)/, (m) => {
      const map: Record<string, number> = { 아침: 8, 점심: 12, 저녁: 19, 밤: 21 };
      return setTime(map[m[1]], 0, m[1]);
    }],
  ];
  if (!res.time) {
    for (const [re, fn] of timeRules) if (take(re, fn)) break;
  } else {
    res.found.push(tr('오후 8:00', '8:00 PM'));
  }

  // 반복인데 날짜가 없으면 오늘 이후 첫 회차, 매년 반복은 기준 날짜를 채운다
  if (res.repeat) {
    const r = res.repeat;
    if (r.unit === 'week' && (!r.weekdays || r.weekdays.length === 0)) r.weekdays = [weekday(res.date ?? today)];
    if (r.unit === 'month' && !r.nth && !r.monthDay) r.monthDay = fromYMD(res.date ?? today).getDate();
    if (r.unit === 'year' && !r.month) {
      const d = fromYMD(res.date ?? today);
      r.month = d.getMonth() + 1;
      r.monthDay = d.getDate();
    }
    res.date = firstOnOrAfter(r, res.date ?? today);
  }

  res.title = s
    .replace(/\s+/g, ' ')
    .replace(/(^|\s)(에는|에|까지|부터|on|at)(?=\s|$)/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return res;
}

/** 여러 할 일로 나누기: 줄바꿈 · 세미콜론 · 쉼표 · "그리고" */
export function splitInput(input: string): string[] {
  return input
    .split(/\n|;|,|·|\s그리고\s|\sand then\s/)
    .map((x) => x.trim())
    .filter(Boolean);
}
