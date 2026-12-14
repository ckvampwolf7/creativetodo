import { useEffect, useRef } from 'react';
import { fmtTime } from '../dates';
import { dismissAlert, endFocus, getData, markReminded, snooze, useData } from '../store';
import { loopRingtone, playRingtone } from '../sound';
import type { Task } from '../types';
import { completeTask } from './actions';
import { Icon, toast } from './common';
import { useNow } from './hooks';

function notify(title: string, body: string, tag: string, sticky: boolean, onClick?: () => void) {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  const opts = { body, tag, requireInteraction: sticky, icon: './icon-192.png' };
  try {
    const n = new Notification(title, opts);
    n.onclick = () => {
      window.focus();
      onClick?.();
      n.close();
    };
  } catch {
    // 휴대폰 Chrome 등은 서비스 워커로만 알림을 띄울 수 있다
    navigator.serviceWorker?.ready.then((reg) => reg.showNotification(title, opts)).catch(() => {});
  }
}

/** 알림 엔진: 여러 탭 중 하나(leader)만 돌린다 */
export function useReminderEngine(leader: boolean, onOpen: (id: string) => void) {
  const lastNotified = useRef(new Map<string, number>());
  useEffect(() => {
    if (!leader) return;
    const tick = () => {
      const d = getData();
      const now = Date.now();
      const due = d.tasks.filter((t) => !t.done && t.remindAt && t.remindAt <= now && !t.reminded);
      if (due.length) {
        for (const t of due) {
          const when = t.time ? fmtTime(t.time) : '';
          notify(`⏰ ${t.title}`, when ? `${when} 할 일이에요` : '할 일 알림', t.id, t.alertStyle !== 'notify', () => onOpen(t.id));
          lastNotified.current.set(t.id, now);
          if (t.alertStyle === 'notify') {
            playRingtone(d.settings.ringtone);
            toast(`⏰ ${t.title}`, { kind: 'info', action: { label: '보기', run: () => onOpen(t.id) } }, 8000);
          }
          if (t.alertStyle === 'persistent') playRingtone(d.settings.ringtone);
        }
        markReminded(due.map((t) => t.id));
      }
      // 계속 알림: 처리할 때까지 5분마다 다시
      for (const t of d.tasks) {
        if (t.done || !t.reminded || !t.remindAt || t.alertStyle !== 'persistent') continue;
        const last = lastNotified.current.get(t.id) ?? 0;
        if (now - last > 5 * 60000) {
          lastNotified.current.set(t.id, now);
          notify(`🔔 아직 남았어요: ${t.title}`, '완료하거나 미루기를 눌러 주세요', t.id, true, () => onOpen(t.id));
          playRingtone(d.settings.ringtone);
        }
      }
      // 집중 타이머 끝
      const f = d.focus;
      if (f?.endAt && f.endAt <= now) {
        endFocus(true);
        playRingtone(d.settings.ringtone);
        notify('🎯 집중 완료!', `${f.title} · ${Math.round(f.plannedSec / 60)}분`, 'focus', false);
        toast(`🎯 집중 완료! ${Math.round(f.plannedSec / 60)}분 동안 잘 해냈어요`, { kind: 'ok' }, 8000);
      }
    };
    tick();
    const id = setInterval(tick, 5000);
    return () => clearInterval(id);
  }, [leader, onOpen]);
}

/** 화면 위 알림: 전체 화면 알람 + 계속 알림 띠 */
export function AlertLayer({ onOpen, demo, onDemoClose }: { onOpen: (id: string) => void; demo: Task | null; onDemoClose: () => void }) {
  const data = useData();
  useNow(5000);
  const now = Date.now();
  const active = data.tasks.filter((t) => !t.done && t.reminded && t.remindAt && t.remindAt <= now && t.alertStyle !== 'notify');
  const alarm = demo ?? active.find((t) => t.alertStyle === 'alarm');
  const banners = active.filter((t) => t.alertStyle === 'persistent');

  useEffect(() => {
    if (!alarm) return;
    return loopRingtone(data.settings.ringtone);
  }, [alarm?.id, data.settings.ringtone]);

  const close = (fn: () => void) => () => {
    if (demo) onDemoClose();
    else fn();
  };

  return (
    <>
      {banners.length > 0 && (
        <div className="alert-banners">
          {banners.map((t) => (
            <div key={t.id} className="alert-banner">
              <Icon name="bell" />
              <span className="grow" onClick={() => onOpen(t.id)}>
                <b>{t.title}</b> {t.time && <small>{fmtTime(t.time)}</small>}
              </span>
              <button className="btn sm primary" onClick={(e) => completeTask(t.id, e.currentTarget)}>완료</button>
              <button className="btn sm" onClick={() => snooze(t.id, 10)}>10분 뒤</button>
              <button className="btn sm ghost" onClick={() => dismissAlert(t.id)}>확인</button>
            </div>
          ))}
        </div>
      )}
      {alarm && (
        <div className="alarm" role="alertdialog" aria-label="알람">
          <div className="alarm-inner">
            <div className="alarm-clock">{new Date().toLocaleTimeString('ko-KR', { hour: 'numeric', minute: '2-digit' })}</div>
            <div className="alarm-bell">⏰</div>
            <h2>{alarm.symbol} {alarm.title}</h2>
            {alarm.notes && <p className="pre">{alarm.notes}</p>}
            <div className="alarm-actions">
              <button className="btn big primary" onClick={close(() => completeTask(alarm.id))}><Icon name="check" /> 완료</button>
              <div className="row gap">
                {[5, 10, 30, 60].map((m) => (
                  <button key={m} className="btn" onClick={close(() => snooze(alarm.id, m))}>{m < 60 ? `${m}분` : '1시간'} 뒤</button>
                ))}
              </div>
              <button className="btn ghost" onClick={close(() => dismissAlert(alarm.id))}>알람 끄기</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
