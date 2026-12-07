// 웹 앱을 Vercel 에 프로덕션으로 직접 올린다 (명세 8장 6단계 ‘웹 공개’).
// 보통은 GitHub main 에 push 하면 Vercel 이 vercel.json 대로 빌드해 자동 배포한다. 이 스크립트는 그 밖의 경우용이다.
// 빌드 결과(dist/)만 올린다: 저장소의 다른 파일(시험 계정 파일, android/ 등)은 보내지 않는다.
// 처음 한 번은 Vercel 로그인이 필요하다 (npx vercel login). 프로젝트 creativetodo 는 없으면 만든다.
// 사용: npm run deploy:web
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const dist = new URL('../dist/', import.meta.url);
if (!existsSync(new URL('index.html', dist))) {
  console.error('dist/ 가 없습니다. npm run build 를 먼저 실행하세요.');
  process.exit(1);
}

// 캐시 설정은 GitHub 자동 배포와 같게 저장소의 vercel.json 에서 가져온다 (빌드 설정은 이미 빌드했으므로 뺀다)
const { cleanUrls, headers } = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'));
writeFileSync(new URL('vercel.json', dist), JSON.stringify({ cleanUrls, headers }, null, 2));

// 프로젝트 이름을 정해 두어 묻지 않게 한다 (처음에는 프로젝트를 만든다)
const args = ['--yes', 'vercel@latest', 'deploy', 'dist', '--prod', '--yes', '--project', 'creativetodo', '--create-if-missing'];
const r = spawnSync('npx', args, { stdio: 'inherit', shell: process.platform === 'win32' });
process.exit(r.status ?? 1);
