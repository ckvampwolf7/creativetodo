// Android 빌드 도우미: 웹 빌드 → cap sync → Gradle.
// JAVA_HOME 이 없으면 Android Studio 에 들어 있는 JDK 를 쓴다. (Java 21 도구는 Gradle 이 자동으로 받는다)
// 사용: node scripts/android.mjs [assembleDebug|bundleRelease|installDebug]
import { execSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { delimiter, join } from 'node:path';

const task = process.argv[2] ?? 'assembleDebug';
const env = { ...process.env };
if (!env.JAVA_HOME) {
  const candidates = ['C:/Program Files/Android/Android Studio/jbr', '/Applications/Android Studio.app/Contents/jbr/Contents/Home', '/opt/android-studio/jbr'];
  const found = candidates.find((p) => existsSync(p));
  if (found) env.JAVA_HOME = found;
}
const run = (cmd, cwd = process.cwd()) => execSync(cmd, { stdio: 'inherit', cwd, env: { ...env, PATH: `${cwd}${delimiter}${env.PATH ?? env.Path ?? ''}` } });
run('node scripts/sync-app-name.mjs');
run('npm run build');
run('npx cap sync android');
run(`${process.platform === 'win32' ? 'gradlew.bat' : './gradlew'} ${task}`, join(process.cwd(), 'android'));
