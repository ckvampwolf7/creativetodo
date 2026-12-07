// 앱 이름을 src/config/app.ts 한 곳에서 바꾸면 Android 문자열이 따라가게 한다 (명세 8장).
// 웹 제목·PWA 이름은 vite.config.ts, Android 앱 이름(capacitor.config.json)은 cap sync 가 같은 값을 쓴다.
// Android 빌드(scripts/android.mjs) 전에 자동으로 실행된다. 직접 실행: npm run app-name
import { readFileSync, writeFileSync } from 'node:fs';
import { APP_NAME } from '../src/config/app.ts';

const file = new URL('../android/app/src/main/res/values/strings.xml', import.meta.url);
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/'/g, "\\'").replace(/"/g, '\\"');
const values = {
  app_name: APP_NAME,
  title_activity_main: APP_NAME,
  share_label: `${APP_NAME} 수신함에 추가`,
};

let xml = readFileSync(file, 'utf8');
const before = xml;
for (const [key, value] of Object.entries(values)) {
  const re = new RegExp(`(<string name="${key}">)[^<]*(</string>)`);
  if (!re.test(xml)) throw new Error(`strings.xml 에 ${key} 가 없습니다`);
  xml = xml.replace(re, `$1${esc(value)}$2`);
}
if (xml !== before) {
  writeFileSync(file, xml);
  console.log(`strings.xml: 앱 이름을 '${APP_NAME}'(으)로 맞췄습니다`);
}
