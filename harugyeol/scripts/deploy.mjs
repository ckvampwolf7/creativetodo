// 하루결을 Vercel 에 프로덕션으로 올린다. 빌드 결과(dist/)만 보낸다.
// 처음 한 번은 Vercel 로그인이 필요하다 (npx vercel login). 프로젝트 harugyeol 은 없으면 만든다.
// 사용: npm run deploy   (빌드까지 같이 한다)
import { spawnSync } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';

const dist = new URL('../dist/', import.meta.url);
if (!existsSync(new URL('index.html', dist))) {
  console.error('dist/ 가 없습니다. npm run build 를 먼저 실행하세요.');
  process.exit(1);
}

// 해시가 붙은 파일은 오래 캐시하고, 서비스 워커와 index.html 은 늘 새로 받게 한다 (새 버전이 바로 퍼지도록)
writeFileSync(
  new URL('vercel.json', dist),
  JSON.stringify(
    {
      headers: [
        { source: '/assets/(.*)', headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }] },
        { source: '/(sw.js|workbox-.*\\.js|index.html|manifest.webmanifest)', headers: [{ key: 'Cache-Control', value: 'no-cache' }] },
      ],
    },
    null,
    2,
  ),
);

const args = ['--yes', 'vercel@latest', 'deploy', 'dist', '--prod', '--yes', '--project', 'harugyeol', '--create-if-missing'];
const r = spawnSync('npx', args, { stdio: 'inherit', shell: process.platform === 'win32' });
process.exit(r.status ?? 1);
