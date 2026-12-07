import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Capacitor } from '@capacitor/core';
import { AppProvider } from './state/AppState';
import { createStore } from './storage';
import { App } from './ui/App';
import './ui/styles.css';

async function start() {
  const root = createRoot(document.getElementById('root')!);
  try {
    const store = await createStore();
    const db = await store.load();
    root.render(
      <StrictMode>
        <AppProvider store={store} initial={db}>
          <App />
        </AppProvider>
      </StrictMode>,
    );
  } catch (e) {
    console.error(e);
    root.render(<p style={{ padding: 24 }}>저장소를 열 수 없습니다. 앱을 다시 열어 주세요.</p>);
  }
  // 웹: 오프라인에서도 열리도록 서비스 워커 등록
  if (!Capacitor.isNativePlatform() && import.meta.env.PROD) {
    const { registerSW } = await import('virtual:pwa-register');
    registerSW({ immediate: true });
  }
}

void start();
