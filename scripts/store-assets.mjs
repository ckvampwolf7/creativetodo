// Play 스토어 그래픽을 만든다 (명세 9장 ‘스토어 등록’): 휴대전화·태블릿 스크린샷과 대표 이미지(1024x500).
// 개발 서버를 띄우고, 설치된 Chrome(없으면 Edge)을 화면 없이 열어 예시 데이터(scripts/store-demo.ts)로 찍는다.
// 시각은 2026-12-09 수요일 10:20 서울로 고정한다. 결과: store/ 폴더 (git 제외)
// 사용: npm run store-assets
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'vite';
import { APP_NAME } from '../src/config/app.ts';

const OUT = new URL('../store/', import.meta.url);
const FIXED = Date.parse('2026-12-09T10:20:00+09:00');
const TZ = 'Asia/Seoul';

const browsers = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
];

// 장면: 경로, 화면 크기(CSS px), 배율. Play: 휴대전화 9:16, 7인치·10인치 태블릿
const PHONE = { width: 360, height: 640, scale: 3, mobile: true };
const TABLET7 = { width: 600, height: 960, scale: 2, mobile: true };
const TABLET10 = { width: 1280, height: 800, scale: 2, mobile: false };
const shots = [
  { name: 'phone-1-today', size: PHONE, hash: '#/today' },
  { name: 'phone-2-reschedule', size: PHONE, hash: '#/today', action: 'reschedule' },
  { name: 'phone-3-project', size: PHONE, hash: '#/project/{project}' },
  { name: 'phone-4-board', size: PHONE, hash: '#/project/{project}', action: 'board' },
  { name: 'phone-5-upcoming', size: PHONE, hash: '#/upcoming' },
  { name: 'tablet7-1-today', size: TABLET7, hash: '#/today' },
  { name: 'tablet7-2-project', size: TABLET7, hash: '#/project/{project}' },
  { name: 'tablet10-1-today', size: TABLET10, hash: '#/today?task={task}' },
  { name: 'tablet10-2-reschedule', size: TABLET10, hash: '#/today', action: 'reschedule' },
  { name: 'tablet10-3-board', size: TABLET10, hash: '#/project/{project}', action: 'board' },
];

// 고정 시각: Date 만 바꾼다 (타이머는 그대로)
const clockScript = `(() => {
  const off = ${FIXED} - Date.now();
  const D = Date;
  class FixedDate extends D {
    constructor(...a) { if (a.length === 0) super(D.now() + off); else super(...a); }
    static now() { return D.now() + off; }
  }
  globalThis.Date = FixedDate;
})();`;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const exe = browsers.find((p) => existsSync(p));
  if (!exe) throw new Error('Chrome 또는 Edge 를 찾지 못했습니다');
  mkdirSync(OUT, { recursive: true });

  const server = await createServer({ server: { port: 0, strictPort: false }, logLevel: 'error' });
  await server.listen();
  const base = server.resolvedUrls.local[0];

  const profile = mkdtempSync(join(tmpdir(), 'ct-store-'));
  const chrome = spawn(exe, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--hide-scrollbars', '--lang=ko-KR', 'about:blank'], { stdio: 'ignore' });
  try {
    let port;
    for (let i = 0; i < 100 && !port; i++) {
      await sleep(100);
      const f = join(profile, 'DevToolsActivePort');
      if (existsSync(f)) port = readFileSync(f, 'utf8').split('\n')[0];
    }
    if (!port) throw new Error('브라우저 디버깅 포트를 열지 못했습니다');
    const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
    const page = list.find((t) => t.type === 'page');
    const cdp = await connect(page.webSocketDebuggerUrl);

    await cdp('Page.enable');
    await cdp('Runtime.enable');
    await cdp('Emulation.setTimezoneOverride', { timezoneId: TZ });
    await cdp('Emulation.setLocaleOverride', { locale: 'ko-KR' });
    await cdp('Page.addScriptToEvaluateOnNewDocument', { source: clockScript });

    // 예시 데이터 넣기
    await navigate(cdp, base);
    const seeded = await evaluate(cdp, `import('/scripts/store-demo.ts').then((m) => m.seed())`);
    const ids = JSON.parse(
      await evaluate(
        cdp,
        `import('/src/storage/index.ts').then(async (m) => { const db = await (await m.createStore()).load();
          const p = Object.values(db.projects)[0]; const t = Object.values(db.tasks).find((x) => x.title === '포장재 비교표 만들기');
          return JSON.stringify({ project: p.id, task: t.id }); })`,
      ),
    );
    console.log(`예시 데이터: ${seeded}`);

    for (const s of shots) {
      const { width, height, scale, mobile } = s.size;
      await cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: scale, mobile });
      const hash = s.hash.replace('{project}', ids.project).replace('{task}', ids.task);
      await navigate(cdp, `${base}${hash}`);
      await sleep(700);
      if (s.action === 'reschedule') {
        await evaluate(cdp, `[...document.querySelectorAll('.main button')].find((b) => b.textContent.includes('남은 일정 재배치'))?.click()`);
        await sleep(700);
      }
      if (s.action === 'board') {
        await evaluate(cdp, `[...document.querySelectorAll('.main [role=tab], .main button')].find((b) => b.textContent.trim() === '보드')?.click()`);
        await sleep(500);
      }
      // 입력 커서·포커스 표시를 지운다
      await evaluate(cdp, `document.activeElement?.blur?.(); document.querySelectorAll('.toast').forEach((e) => e.remove()); true`);
      await sleep(200);
      const { data } = await cdp('Page.captureScreenshot', { format: 'png' });
      writeFileSync(new URL(`${s.name}.png`, OUT), Buffer.from(data, 'base64'));
      console.log(`  ${s.name}.png  ${width * scale}x${height * scale}`);
    }

    // 대표 이미지 1024x500
    await cdp('Emulation.setDeviceMetricsOverride', { width: 1024, height: 500, deviceScaleFactor: 1, mobile: false });
    const icon = readFileSync(new URL('../public/icon.svg', import.meta.url), 'utf8');
    const loaded = cdp.once('Page.loadEventFired');
    await cdp('Page.navigate', { url: `data:text/html;charset=utf-8,${encodeURIComponent(featureHtml(icon))}` });
    await Promise.race([loaded, sleep(10000)]);
    await sleep(400);
    const { data } = await cdp('Page.captureScreenshot', { format: 'png' });
    writeFileSync(new URL('feature-graphic.png', OUT), Buffer.from(data, 'base64'));
    console.log('  feature-graphic.png  1024x500');
    copyIcon();
  } finally {
    chrome.kill();
    await server.close();
    await sleep(300);
    try {
      rmSync(profile, { recursive: true, force: true });
    } catch {
      /* 브라우저가 늦게 닫히면 임시 폴더가 남을 수 있다 */
    }
  }
}

function featureHtml(iconSvg) {
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><style>
    html,body{margin:0;width:1024px;height:500px;overflow:hidden}
    body{display:flex;align-items:center;gap:56px;padding:0 80px;box-sizing:border-box;background:linear-gradient(120deg,#122823 0%,#2f5a4f 100%);color:#fff;
      font-family:'Pretendard Variable',Pretendard,'Apple SD Gothic Neo','Noto Sans KR','Malgun Gothic',sans-serif;word-break:keep-all}
    .icon{width:200px;height:200px;flex:none;border-radius:44px;overflow:hidden;box-shadow:0 0 0 3px rgb(255 255 255/.14),0 18px 40px rgb(0 0 0/.35)}
    .icon svg{width:100%;height:100%;display:block}
    h1{margin:0 0 14px;font-size:64px;letter-spacing:-.03em;line-height:1}
    p{margin:0;font-size:34px;line-height:1.4;color:#e2ebe5;font-weight:600}
    .sun{display:inline-block;width:18px;height:18px;border-radius:50%;background:#f2b632;margin-right:14px;vertical-align:middle;box-shadow:0 0 0 6px rgb(242 182 50/.25)}
  </style></head><body><div class="icon">${iconSvg}</div><div><h1>${APP_NAME}</h1><p><span class="sun"></span>밀린 일정을 한 번에 다시 짜는<br>할 일·시간표 앱</p></div></body></html>`;
}

function copyIcon() {
  writeFileSync(new URL('icon-512.png', OUT), readFileSync(new URL('../public/icon-512.png', import.meta.url)));
  console.log('  icon-512.png  512x512');
}

let loads = 0;
/** 매번 문서를 새로 연다 (주소의 # 만 바뀌면 load 가 오지 않으므로 질의 문자열을 바꾼다) */
async function navigate(cdp, url) {
  const u = new URL(url);
  u.searchParams.set('shot', String(++loads));
  const loaded = cdp.once('Page.loadEventFired');
  const r = await cdp('Page.navigate', { url: u.href });
  if (r.errorText) throw new Error(`${url}: ${r.errorText}`);
  await Promise.race([loaded, sleep(15000)]);
  await sleep(300);
}

async function evaluate(cdp, expression) {
  const r = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
  return r.result.value;
}

/** 아주 작은 CDP 클라이언트 (Node 의 WebSocket 사용) */
function connect(url) {
  const ws = new WebSocket(url);
  let id = 0;
  const pending = new Map();
  const waiters = [];
  ws.addEventListener('message', (e) => {
    const msg = JSON.parse(e.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message));
      else resolve(msg.result);
    } else if (msg.method) {
      for (let i = waiters.length - 1; i >= 0; i--) {
        if (waiters[i].method === msg.method) waiters.splice(i, 1)[0].resolve(msg.params);
      }
    }
  });
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const n = ++id;
      pending.set(n, { resolve, reject });
      ws.send(JSON.stringify({ id: n, method, params }));
    });
  send.once = (method) => new Promise((resolve) => waiters.push({ method, resolve }));
  return new Promise((resolve, reject) => {
    ws.addEventListener('open', () => resolve(send));
    ws.addEventListener('error', reject);
  });
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
