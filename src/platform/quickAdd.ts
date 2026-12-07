import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';

/** Android 의 앱 아이콘 길게 누르기(바로가기)와 공유 메뉴에서 들어온 요청 */
export type QuickAddIntent = { action: 'quickAdd' } | { action: 'share'; text: string; subject?: string };

interface QuickAddPlugin {
  getPending(): Promise<{ intent?: QuickAddIntent }>;
  addListener(event: 'intent', cb: (i: QuickAddIntent) => void): Promise<PluginListenerHandle>;
}

const Native = registerPlugin<QuickAddPlugin>('QuickAdd');

/** 대기 중인 요청을 한 번 꺼내고 이후 요청을 구독한다 */
export async function listenQuickAdd(cb: (i: QuickAddIntent) => void): Promise<() => void> {
  if (Capacitor.isNativePlatform()) {
    const handle = await Native.addListener('intent', cb);
    const { intent } = await Native.getPending();
    if (intent) cb(intent);
    return () => void handle.remove();
  }
  // 웹: 설치된 PWA 바로가기 (?quickadd=1)
  const url = new URL(window.location.href);
  if (url.searchParams.get('quickadd') === '1') {
    url.searchParams.delete('quickadd');
    window.history.replaceState(null, '', url.toString());
    cb({ action: 'quickAdd' });
  }
  return () => undefined;
}
