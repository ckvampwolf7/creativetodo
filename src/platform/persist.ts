import { Capacitor } from '@capacitor/core';

const isFirefox = () => typeof navigator !== 'undefined' && /firefox/i.test(navigator.userAgent);

/**
 * 브라우저에 영구 저장을 요청한다 (명세 4장).
 * Firefox 는 요청 시 권한 창을 띄우므로 자동 요청하지 않고 설정의 버튼으로만 요청한다 (첫 실행 권한 요청 금지).
 */
export async function requestPersistence(userInitiated: boolean): Promise<boolean> {
  if (Capacitor.isNativePlatform()) return true;
  const s = navigator.storage;
  if (!s?.persist || !s.persisted) return false;
  if (await s.persisted()) return true;
  if (!userInitiated && isFirefox()) return false;
  return s.persist();
}

export async function isPersisted(): Promise<boolean> {
  if (Capacitor.isNativePlatform()) return true;
  return (await navigator.storage?.persisted?.()) ?? false;
}
