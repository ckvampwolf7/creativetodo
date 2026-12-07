# creativetodo

구현 명세: [Planner_TREE.md](Planner_TREE.md) (v2.4). 지금은 **1단계(빠른 시작)** 까지 구현했다.

## 실행과 빌드

| 하는 일 | 명령 |
| --- | --- |
| 의존성 설치 | `npm install` |
| 웹 개발 서버 | `npm run dev` |
| 자동 테스트 | `npm test` |
| 타입 검사 | `npm run typecheck` |
| 웹 배포 파일 (`dist/`) | `npm run build` → `npm run preview` 로 확인 |
| Android 디버그 APK | `npm run android:build` → `android/app/build/outputs/apk/debug/app-debug.apk` |
| 연결된 기기에 설치 | `npm run android:install` |
| 앱 아이콘 다시 만들기 | `npm run icons` |

Android 빌드 환경: Android SDK 36, Gradle 9.4.1(래퍼), `JAVA_HOME` 이 없으면 Android Studio 의 JDK 를 쓴다. Capacitor 플러그인이 요구하는 Java 21 은 Gradle 이 자동으로 받는다. `android/local.properties` 에 SDK 경로가 있어야 한다.

## 구조

```
src/
  config/app.ts        앱 이름·패키지·형식 버전 (이름은 여기서 한 번에 바꾼다)
  domain/              화면과 분리된 순수 TypeScript (웹·Android 공통)
    types.ts           Task, Project, Area, Section, 트랜잭션
    rules.ts           상태 규칙: 분류, 완료, 삭제·복원, 프로젝트 완료, 휴지통 정리
    views.ts           목록 조회: 수신함, 오늘(이월 계산), 예정, 언제든지, 언젠가, 완료 기록, 휴지통
    db.ts              트랜잭션 적용과 실행 취소(역 트랜잭션)
    backup.ts          JSON 백업 내보내기·검사
    migrate.ts         데이터 이전 규칙
  storage/             저장 인터페이스: 웹 IndexedDB, Android SQLite. 모든 변경을 changes 대기열에 기록(4단계 동기화용)
  state/               화면 상태, 저장 대기열·재시도, 실행 취소 토스트, 해시 라우팅
  platform/            Android 바로가기·공유, 파일 저장, 영구 저장 요청, 입력 초안 보관
  i18n/ko.ts           화면 문구 (코드와 분리)
  ui/                  React 화면
android/               Capacitor 8 Android 프로젝트 (QuickAddPlugin.java: 바로가기·공유 처리)
scripts/               아이콘 생성, Android 빌드 도우미
```

## 1단계 인수 테스트 현황

| ID | 결과 | 확인 방법 |
| --- | --- | --- |
| E1 | 웹 통과 | 브라우저에서 입력·Enter·새로고침, 자동 테스트 |
| E2 | 웹 통과 | 브라우저에서 영역/프로젝트 배정, 자동 테스트 |
| B1 | 웹 통과 | 브라우저에서 완료→완료 기록→다시 열기, 자동 테스트 |
| B3 | 웹 통과 | 브라우저에서 프로젝트 삭제·복원, 자동 테스트(영역·섹션 삭제 포함) |
| B5 | 부분 | 자동 테스트(왕복·잘못된 파일), 브라우저에서 잘못된 파일 거부와 확인 창. 실제 다운로드·새 브라우저 복원은 미확인 |
| W1 | 웹 통과 | 운영 빌드에서 서버를 끄고 다시 열어 추가·저장 |
| W3 | 웹 통과 | N 키 → ‘N’ 입력 → 수신함 1건 |
| A4, A5 | 미확인 | APK 빌드는 성공. 이 PC 에서 에뮬레이터가 실행되지 않아(하이퍼바이저 드라이버 없음) 기기 확인을 하지 못함 |
