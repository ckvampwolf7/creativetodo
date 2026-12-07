/**
 * 앱 이름은 이 파일 한 곳에서만 바꾼다 (명세 8장).
 * - 웹 제목·PWA 이름: vite.config.ts 가 이 값을 쓴다.
 * - Android 앱 이름·공유 메뉴: capacitor.config.ts 와 scripts/sync-app-name.mjs(빌드 전 자동 실행)가 이 값을 쓴다.
 * 저장소 이름(IndexedDB·SQLite·localStorage 키)은 이름이 바뀌어도 기존 데이터를 읽도록 'creativetodo' 로 고정한다.
 */
export const APP_NAME = 'creativetodo';
export const APP_SHORT_NAME = 'creativetodo';
export const APP_ID = 'com.nicholas.creativetodo';
export const THEME_COLOR = '#1f3a34';
/** 공개 웹 주소 (개인정보처리방침·계정 삭제 페이지). Android 앱은 이 주소의 페이지를 브라우저로 연다. */
export const WEB_URL = 'https://creativetodo-xi.vercel.app';
/** 백업 JSON 형식 식별자와 버전. 형식 식별자는 앱 이름이 바뀌어도 그대로 둔다 (예전 파일을 복원할 수 있게). */
export const BACKUP_FORMAT = 'creativetodo-backup';
export const BACKUP_FORMAT_VERSION = 1;
/** 저장 데이터 스키마 버전. 바꾸면 domain/migrate.ts 에 이전 규칙을 추가한다. */
export const DATA_SCHEMA_VERSION = 2;
export const TRASH_RETENTION_DAYS = 30;
