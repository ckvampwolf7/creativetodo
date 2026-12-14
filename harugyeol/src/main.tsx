import { Fragment, StrictMode, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import { useLang } from './i18n';
import { loadData } from './store';
import { initSync } from './sync/client';
import { App, useThemeAttrs } from './ui/App';
import { WidgetWindow } from './ui/Widgets';
import './ui/styles.css';

/** 언어를 바꾸면 화면 전체를 새 언어로 다시 그린다 */
function LangRoot({ children }: { children: ReactNode }) {
  const lang = useLang();
  return <Fragment key={lang}>{children}</Fragment>;
}

function WidgetRoot() {
  useThemeAttrs();
  return <WidgetWindow />;
}

// 오프라인 실행·설치용 서비스 워커 (새 버전이 있으면 알아서 바꾼다)
if (import.meta.env.PROD) registerSW({ immediate: true });

const isWidget = new URLSearchParams(location.search).has('widget');
loadData().finally(() => {
  // 전에 로그인했으면 이어서 맞춘다 (위젯 창에서 바꾼 것도 올라가게 위젯 창에서도 한다)
  initSync();
  createRoot(document.getElementById('root')!).render(<StrictMode>
      <LangRoot>{isWidget ? <WidgetRoot /> : <App />}</LangRoot>
    </StrictMode>,
  );
});
