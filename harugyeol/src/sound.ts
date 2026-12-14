/** 알림음은 Web Audio 로 만든다 (파일 없이). */
import { tr } from './i18n';
import type { Ringtone } from './types';

let ctx: AudioContext | null = null;
function ac(): AudioContext {
  ctx ??= new AudioContext();
  if (ctx.state === 'suspended') void ctx.resume();
  return ctx;
}
/** 첫 클릭 때 오디오를 깨워 둔다 (브라우저 자동재생 제한) */
export function unlockAudio() {
  try {
    ac();
  } catch {
    /* 오디오 없음 */
  }
}

function tone(freq: number, at: number, dur: number, type: OscillatorType = 'sine', vol = 0.25) {
  const c = ac();
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = type;
  o.frequency.value = freq;
  g.gain.setValueAtTime(0.0001, c.currentTime + at);
  g.gain.exponentialRampToValueAtTime(vol, c.currentTime + at + 0.02);
  g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + at + dur);
  o.connect(g).connect(c.destination);
  o.start(c.currentTime + at);
  o.stop(c.currentTime + at + dur + 0.05);
}

export const RINGTONES: { id: Ringtone; name: string }[] = [
  { id: 'chime', name: '차임' },
  { id: 'bell', name: '종소리' },
  { id: 'marimba', name: '마림바' },
  { id: 'digital', name: '디지털 알람' },
  { id: 'soft', name: '잔잔한' },
];
const RINGTONE_EN: Record<Ringtone, string> = { chime: 'Chime', bell: 'Bell', marimba: 'Marimba', digital: 'Digital alarm', soft: 'Soft' };
/** 화면에 보일 알림음 이름 */
export const ringtoneName = (id: Ringtone) => tr(RINGTONES.find((r) => r.id === id)?.name ?? id, RINGTONE_EN[id] ?? id);

/** 한 번 울리고 길이(초)를 돌려준다 */
export function playRingtone(r: Ringtone): number {
  try {
    switch (r) {
      case 'chime':
        [784, 988, 1175].forEach((f, i) => tone(f, i * 0.18, 0.9));
        return 1.4;
      case 'bell':
        [523, 1046, 1568].forEach((f) => tone(f, 0, 1.8, 'sine', 0.18));
        tone(523, 0.9, 1.6, 'sine', 0.15);
        return 2.4;
      case 'marimba':
        [659, 784, 880, 784, 659, 523].forEach((f, i) => tone(f, i * 0.14, 0.35, 'triangle', 0.3));
        return 1.3;
      case 'digital':
        for (let i = 0; i < 4; i++) tone(1320, i * 0.16, 0.09, 'square', 0.08);
        return 1.0;
      case 'soft':
        [440, 554, 659].forEach((f, i) => tone(f, i * 0.35, 1.4, 'sine', 0.15));
        return 2.2;
    }
  } catch {
    return 1;
  }
}

/** 멈출 때까지 반복 (전체 화면 알람) */
export function loopRingtone(r: Ringtone): () => void {
  let stopped = false;
  let timer: number | undefined;
  const play = () => {
    if (stopped) return;
    const len = playRingtone(r);
    timer = window.setTimeout(play, (len + 0.6) * 1000);
  };
  play();
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}

export function successPop() {
  try {
    tone(880, 0, 0.12, 'triangle', 0.2);
    tone(1320, 0.08, 0.18, 'triangle', 0.18);
  } catch {
    /* 무음 */
  }
}
