import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Capacitor } from '@capacitor/core';
import { AppProvider } from './state/AppState';
import { createStore } from './storage';
import { SyncEngine } from './sync/engine';
import { setUpdateReady } from './platform/update';
import { App } from './ui/App';
import './ui/styles.css';

async function start() {
  const root = createRoot(document.getElementById('root')!);
  // 계정 삭제 웹 페이지는 기기 저장소를 열지 않는다
  if (window.location.hash.startsWith('#/delete-account')) {
    const { DeleteAccountPage } = await import('./ui/DeleteAccountPage');
    root.render(
      <StrictMode>
        <DeleteAccountPage />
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
          <App />
        </AppProvider>
      </StrictMode>,
    );
  } catch (e) {
    console.error(e);
    root.render(<p style={{ padding: 24 }}>저장소를 열 수 없습니다. 앱을 다시 열어 주세요.</p>);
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
