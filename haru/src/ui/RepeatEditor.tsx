import { fromYMD, WD_KO } from '../dates';
import { describeRepeat } from '../repeat';
import type { Repeat, YMD } from '../types';

const NTH_LABEL: [number, string][] = [[1, '첫째'], [2, '둘째'], [3, '셋째'], [4, '넷째'], [-1, '마지막']];

export function RepeatEditor({ value, date, onChange }: { value?: Repeat | null; date?: YMD; onChange: (r: Repeat | null) => void }) {
  const d = date ? fromYMD(date) : new Date();
  const set = (p: Partial<Repeat>) => onChange({ ...(value ?? { unit: 'day', every: 1 }), ...p } as Repeat);
  const unit = value?.unit ?? 'none';
  return (
    <div className="repeat-editor">
      <div className="row">
        <select
          value={unit}
          onChange={(e) => {
            const u = e.target.value;
            if (u === 'none') return onChange(null);
            if (u === 'day') return onChange({ unit: 'day', every: 1 });
            if (u === 'week') return onChange({ unit: 'week', every: 1, weekdays: [d.getDay()] });
            if (u === 'month') return onChange({ unit: 'month', every: 1, monthDay: d.getDate() });
            if (u === 'year') return onChange({ unit: 'year', every: 1, month: d.getMonth() + 1, monthDay: d.getDate() });
          }}
          aria-label="반복"
        >
          <option value="none">반복 안 함</option>
          <option value="day">일 단위</option>
          <option value="week">주 단위</option>
          <option value="month">월 단위</option>
          <option value="year">년 단위</option>
        </select>
        {value && (
          <label className="every">
            <input type="number" min={1} max={99} value={value.every} onChange={(e) => set({ every: Math.max(1, Number(e.target.value) || 1) })} aria-label="간격" />
            <span>{{ day: '일', week: '주', month: '개월', year: '년' }[value.unit]}마다</span>
          </label>
        )}
      </div>
      {value?.unit === 'week' && (
        <div className="weekdays">
          {[1, 2, 3, 4, 5, 6, 0].map((w) => {
            const on = value.weekdays?.includes(w);
            return (
              <button
                key={w}
                className={'wd' + (on ? ' on' : '') + (w === 0 ? ' sun' : '')}
                onClick={() => {
                  const cur = new Set(value.weekdays ?? []);
                  if (on) cur.delete(w);
                  else cur.add(w);
                  if (cur.size === 0) return;
                  set({ weekdays: [...cur] });
                }}
                aria-pressed={on}
              >
                {WD_KO[w]}
              </button>
            );
          })}
          <button className="link" onClick={() => set({ weekdays: [1, 2, 3, 4, 5] })}>평일</button>
          <button className="link" onClick={() => set({ weekdays: [6, 0] })}>주말</button>
        </div>
      )}
      {value?.unit === 'month' && (
        <div className="row">
          <select
            value={value.nth ? 'nth' : 'date'}
            onChange={(e) =>
              e.target.value === 'nth'
                ? onChange({ ...value, nth: { nth: Math.min(4, Math.ceil(d.getDate() / 7)), weekday: d.getDay() }, monthDay: undefined })
                : onChange({ ...value, nth: undefined, monthDay: d.getDate() })
            }
            aria-label="월 반복 방식"
          >
            <option value="date">날짜 기준</option>
            <option value="nth">N번째 요일</option>
          </select>
          {value.nth ? (
            <>
              <select value={value.nth.nth} onChange={(e) => set({ nth: { ...value.nth!, nth: Number(e.target.value) } })} aria-label="몇 번째">
                {NTH_LABEL.map(([n, l]) => (
                  <option key={n} value={n}>{l}</option>
                ))}
              </select>
              <select value={value.nth.weekday} onChange={(e) => set({ nth: { ...value.nth!, weekday: Number(e.target.value) } })} aria-label="요일">
                {[1, 2, 3, 4, 5, 6, 0].map((w) => (
                  <option key={w} value={w}>{WD_KO[w]}요일</option>
                ))}
              </select>
            </>
          ) : (
            <label className="every">
              <input type="number" min={1} max={31} value={value.monthDay ?? d.getDate()} onChange={(e) => set({ monthDay: Math.min(31, Math.max(1, Number(e.target.value) || 1)) })} aria-label="날짜" />
              <span>일</span>
            </label>
          )}
        </div>
      )}
      {value && <div className="repeat-desc">🔁 {describeRepeat(value)} · 완료하면 다음 회차가 바로 생겨요</div>}
    </div>
  );
}
