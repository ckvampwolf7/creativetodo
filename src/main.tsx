import { Fragment, StrictMode, useSyncExternalStore, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { Capacitor } from '@capacitor/core';
import { AppProvider } from './state/AppState';
import { createStore } from './storage';
import { SyncEngine } from './sync/engine';
import { setUpdateReady } from './platform/update';
import { App } from './ui/App';
import { getLocale, initLocale, onLocaleChange, t } from './i18n';
import './ui/styles.css';

/**
 * 언어를 바꾸면 화면을 새로 그린다 (데이터·경로는 그대로, 열린 화면 안의 임시 상태만 초기화).
 * 메모된 컴포넌트나 상태에 담긴 문구까지 확실히 바뀌도록 key 로 다시 마운트한다.
 */
function LocaleRoot({ children }: { children: ReactNode }) {
  const locale = useSyncExternalStore(onLocaleChange, getLocale, getLocale);
  return <Fragment key={locale}>{children}</Fragment>;
}

async function start() {
  // 기기 언어 또는 설정에서 고른 언어. <html lang> 도 여기서 맞춘다.
  initLocale();
  const root = createRoot(document.getElementById('root')!);
  // 계정 삭제 웹 페이지는 기기 저장소를 열지 않는다
  if (window.location.hash.startsWith('#/delete-account')) {
    const { DeleteAccountPage } = await import('./ui/DeleteAccountPage');
    root.render(
      <StrictMode>
        <LocaleRoot>
          <DeleteAccountPage />
        </LocaleRoot>
      </StrictMode>,
    );
    return;
  }
  try {
    const store = await createStore();
    const db = await store.load();
    // 동기화 상태는 기기에서만 읽는다. 서버 코드는 동기화를 켤 때 불러온다 (명세 6.1).
    const sync = new SyncEngine(store, async () => {
      const { createSyncApi } = await import('./sync/api');
      if (!Capacitor.isNativePlatform()) return createSyncApi();
      const { nativeAuthStorage } = await import('./sync/nativeAuth');
      return createSyncApi(await nativeAuthStorage());
    });
    await sync.load();
    root.render(
      <StrictMode>
        <AppProvider store={store} initial={db} sync={sync}>
          <LocaleRoot>
            <App />
          </LocaleRoot>
        </AppProvider>
      </StrictMode>,
    );
  } catch (e) {
    console.error(e);
    root.render(<p style={{ padding: 24 }}>{t('boot.storageFailed')}</p>);
  }
  // 웹: 오프라인에서도 열리도록 서비스 워커 등록. 새 버전은 사용자가 고를 때 적용한다 (platform/update.ts).
  if (!Capacitor.isNativePlatform() && import.meta.env.PROD) {
    const { registerSW } = await import('virtual:pwa-register');
    const updateSW = registerSW({
      immediate: true,
      onNeedRefresh: () => setUpdateReady(() => updateSW(true)),
      // 열어 둔 채로 오래 쓰는 경우를 위해 한 시간마다 새 버전을 확인한다
      onRegisteredSW: (_url, reg) => {
        if (reg) window.setInterval(() => void reg.update().catch(() => undefined), 60 * 60 * 1000);
      },
    });
  }
}

void start();
