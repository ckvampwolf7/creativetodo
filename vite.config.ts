import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { APP_NAME, APP_SHORT_NAME, THEME_COLOR } from './src/config/app.ts';

import pkg from './package.json' with { type: 'json' };

export default defineConfig({
  base: './',
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  build: {
    rollupOptions: {
      // 개인정보처리방침·계정 삭제 주소도 앱 이름을 config/app.ts 에서 받는다 (출시: 명세 9장)
      input: {
        main: fileURLToPath(new URL('./index.html', import.meta.url)),
        privacy: fileURLToPath(new URL('./privacy.html', import.meta.url)),
        deleteAccount: fileURLToPath(new URL('./delete-account.html', import.meta.url)),
      },
    },
  },
  plugins: [
    react(),
    // 앱 이름·색은 src/config/app.ts 한 곳에서 정한다 (명세 8장)
    {
      name: 'app-config-html',
      transformIndexHtml: (html: string) => html.replaceAll('%APP_NAME%', APP_NAME).replaceAll('%APP_THEME_COLOR%', THEME_COLOR),
    },
    VitePWA({
      registerType: 'prompt',
      injectRegister: false,
      includeAssets: ['icon.svg'],
      manifest: {
        name: APP_NAME,
        short_name: APP_SHORT_NAME,
        lang: 'ko',
        start_url: './',
        scope: './',
        display: 'standalone',
        background_color: '#f6f3ee',
        theme_color: THEME_COLOR,
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        navigateFallback: 'index.html',
        // 개인정보처리방침·계정 삭제 페이지는 앱 화면으로 바꾸지 않는다
        navigateFallbackDenylist: [/privacy\.html$/, /delete-account\.html$/],
        // 새 서비스 워커는 사용자가 ‘새로고침’을 누를 때(또는 앱을 모두 닫았다 열 때) 넘겨받는다
        clientsClaim: true,
      },
    }),
  ],
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
});
