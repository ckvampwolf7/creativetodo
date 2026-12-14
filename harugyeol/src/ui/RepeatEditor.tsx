import { tr } from '../i18n';
import { fromYMD, wd, wdLong } from '../dates';
import { describeRepeat } from '../repeat';
import type { Repeat, YMD } from '../types';

const NTH_LABEL: [number, string, string][] = [[1, '첫째', 'First'], [2, '둘째', 'Second'], [3, '셋째', 'Third'], [4, '넷째', 'Fourth'], [-1, '마지막', 'Last']];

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
          aria-label={tr('반복', 'Repeat')}
        >
          <option value="none">{tr('반복 안 함', "Don't repeat")}</option>
          <option value="day">{tr('일 단위', 'Daily')}</option>
          <option value="week">{tr('주 단위', 'Weekly')}</option>
          <option value="month">{tr('월 단위', 'Monthly')}</option>
          <option value="year">{tr('년 단위', 'Yearly')}</option>
        </select>
        {value && (
          <label className="every">
            <input type="number" min={1} max={99} value={value.every} onChange={(e) => set({ every: Math.max(1, Number(e.target.value) || 1) })} aria-label={tr('간격', 'Interval')} />
            <span>{tr(`${{ day: '일', week: '주', month: '개월', year: '년' }[value.unit]}마다`, `${{ day: 'day(s)', week: 'week(s)', month: 'month(s)', year: 'year(s)' }[value.unit]}`)}</span>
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
                {wd(w)}
              </button>
            );
          })}
          <button className="link" onClick={() => set({ weekdays: [1, 2, 3, 4, 5] })}>{tr('평일', 'Weekdays')}</button>
          <button className="link" onClick={() => set({ weekdays: [6, 0] })}>{tr('주말', 'Weekends')}</button>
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
            aria-label={tr('월 반복 방식', 'Monthly repeat type')}
          >
            <option value="date">{tr('날짜 기준', 'On a date')}</option>
            <option value="nth">{tr('N번째 요일', 'Nth weekday')}</option>
          </select>
          {value.nth ? (
            <>
              <select value={value.nth.nth} onChange={(e) => set({ nth: { ...value.nth!, nth: Number(e.target.value) } })} aria-label={tr('몇 번째', 'Which')}>
                {NTH_LABEL.map(([n, l, en]) => (
                  <option key={n} value={n}>{tr(l, en)}</option>
                ))}
              </select>
              <select value={value.nth.weekday} onChange={(e) => set({ nth: { ...value.nth!, weekday: Number(e.target.value) } })} aria-label={tr('요일', 'Weekday')}>
                {[1, 2, 3, 4, 5, 6, 0].map((w) => (
                  <option key={w} value={w}>{wdLong(w)}</option>
                ))}
              </select>
            </>
          ) : (
            <label className="every">
              <input type="number" min={1} max={31} value={value.monthDay ?? d.getDate()} onChange={(e) => set({ monthDay: Math.min(31, Math.max(1, Number(e.target.value) || 1)) })} aria-label={tr('날짜', 'Day')} />
              <span>{tr('일', '')}</span>
            </label>
          )}
        </div>
      )}
      {value && <div className="repeat-desc">🔁 {describeRepeat(value)} · {tr('완료하면 다음 회차가 바로 생겨요', 'The next one appears as soon as you finish')}</div>}
    </div>
  );
}
