/**
 * 동기화 시각 (하이브리드 논리 시계). 문자열 비교만으로 순서가 정해진다: 물리 시각 → 순번 → 기기.
 * 물리 시각은 기기 시계에 서버와의 차이를 더해 보정하고(명세 6.3), 본 적 있는 가장 늦은 시각보다 항상 뒤에 둔다.
 * 그래서 다른 기기의 변경을 본 뒤에 고친 값은 기기 시계가 틀려도 ‘나중 것’이 된다.
 */
export type Clock = string;

const P = 9; // 물리 시각(ms) 36진수 자리
const N = 4; // 순번 36진수 자리

export function encodeClock(p: number, n: number, device: string): Clock {
  return `${Math.max(0, Math.floor(p)).toString(36).padStart(P, '0')}${n.toString(36).padStart(N, '0')}-${device}`;
}

export function clockTime(c: Clock): number {
  return parseInt(c.slice(0, P), 36);
}

function parts(c: Clock): { p: number; n: number } {
  return { p: parseInt(c.slice(0, P), 36), n: parseInt(c.slice(P, P + N), 36) };
}

export function maxClock(a: Clock | undefined, b: Clock | undefined): Clock | undefined {
  if (!a) return b;
  if (!b) return a;
  return a > b ? a : b;
}

export class Hlc {
  private lastP = 0;
  private lastN = 0;

  constructor(
    readonly device: string,
    /** 서버 시각 − 기기 시각 (ms) */
    public offset = 0,
    private nowFn: () => number = Date.now,
  ) {}

  now(): Clock {
    const p = Math.max(this.nowFn() + this.offset, this.lastP);
    this.lastN = p === this.lastP ? this.lastN + 1 : 0;
    this.lastP = p;
    return encodeClock(p, this.lastN, this.device);
  }

  /** 다른 기기의 시각을 보면 그보다 뒤에 서도록 맞춘다 */
  observe(c: Clock | undefined): void {
    if (!c) return;
    const { p, n } = parts(c);
    if (p > this.lastP || (p === this.lastP && n > this.lastN)) {
      this.lastP = p;
      this.lastN = n;
    }
  }
}
