# 6단계 출시 체크리스트

명세 8장 6단계 ‘출시: 웹 공개, 9장의 출시 준비와 비공개 테스트’, 다음 단계 조건은 Play 프로덕션 승인이다.
요건은 2026-12-07 기준이며 제출 직전에 다시 확인한다.

결정 사항 (2026-12-07):
- 웹 호스팅: Vercel
- 동기화 서버: 지금의 Supabase 프로젝트 creativetodo(서울, 무료)를 출시에도 쓴다
- 개인정보처리방침: 운영자 이름·연락처는 빈칸으로 두고 채운다
- Play 계정: 개인 계정 → 비공개 테스트 12명 이상 14일 연속이 필요하다

## 1. 저장소에 준비된 것

| 항목 | 위치 |
| --- | --- |
| 개인정보처리방침 페이지 | `privacy.html` → `/privacy.html` (앱 설정 > 정보에서도 연다) |
| 계정 삭제 페이지 (앱 없이) | `delete-account.html` → `/#/delete-account` (삭제 방법·지워지는 데이터·남는 데이터 안내) |
| 출시 서명 설정 | `android/app/build.gradle` — `android/keystore.properties` 또는 환경 변수 `CT_UPLOAD_*` |
| 서명된 AAB 만들기 | `npm run android:release` → `android/app/build/outputs/bundle/release/app-release.aab` |
| 버전 | `package.json` 의 version 하나. 올릴 때마다 높인다 (1.2.3 → versionCode 10203) |
| 대상 API | 36 (Android 16) — `android/variables.gradle` |
| 권한 | 인터넷, 알림, 기기 재시작 감지, 선택 사항인 정확한 알람만 (생체 인증·WAKE_LOCK 제거) |
| 스토어 그래픽 | `npm run store-assets` → `store/` |
| 스토어 문구·양식 답 | `docs/release/play-listing.md` |
| 앱 이름 | `src/config/app.ts` 한 곳 |
| 웹 배포 | GitHub `main` 에 push → Vercel 자동 배포 (`vercel.json`). 직접 올릴 때는 `npm run deploy:web` |

## 2. 직접 해야 하는 것 (순서대로)

### 2.0 웹 공개 (Vercel)
- [x] 2026-12-07 첫 배포: Vercel 팀 superspreader, 프로젝트 `creativetodo`, 주소 https://creativetodo-xi.vercel.app (`creativetodo.vercel.app` 은 다른 사람이 쓰고 있다). `/`, `/privacy.html`, `/delete-account.html` 확인.
- 2026-12-07 GitHub 연결: https://github.com/ckvampwolf7/creativetodo 의 `main` 에 push 하면 Vercel 이 `vercel.json` 대로 빌드(`npm ci`, `npm run build`, `dist/`)해 프로덕션에 올린다. 다른 브랜치는 미리보기 배포가 된다.
- GitHub 없이 바로 올릴 때: `npm run deploy:web` (빌드한 `dist/` 를 같은 프로젝트에 올린다). 이 컴퓨터에 Vercel 로그인이 없으면 먼저 `npx vercel login`.
- 주소를 바꾸면(자체 도메인 등) `src/config/app.ts` 의 `WEB_URL` 과 `play-listing.md` 의 두 주소를 고치고, 웹을 다시 배포하고 앱도 다시 빌드한다 (앱의 설정 > 정보 링크가 이 주소를 쓴다).

### 2.1 이름과 방침
- [ ] ‘creativetodo’ 상표와 Play 의 같은 이름 앱 확인 (명세 10장). 바꾸면 `src/config/app.ts` 만 고친다.
- [ ] `privacy.html` 의 [운영자 이름]·[연락처 이메일] 을 채우고 다시 배포한다. 법률 검토가 필요하면 이때 받는다.

### 2.2 동기화 서버 (Supabase 대시보드, 프로젝트 creativetodo)
- [ ] **메일 발송 서비스(SMTP) 연결.** 기본 메일은 조직 구성원에게만 보내므로, 이것 없이는 일반 사용자가 가입·비밀번호 재설정을 할 수 없다. Authentication > Emails > SMTP Settings 에 발송 서비스(예: Resend, Amazon SES, SendGrid) 계정의 값을 넣는다.
- [ ] 가입 확인·비밀번호 재설정 메일 템플릿에 `{{ .Token }}` (6자리 코드)이 들어가게 고친다. 앱은 링크가 아니라 코드를 입력받는다.
- [ ] Authentication > Rate Limits 에서 시간당 메일 발송 수를 테스트 인원에 맞게 확인한다.
- [ ] 무료 프로젝트는 7일 동안 요청이 없으면 일시 중지되고 자동 백업이 없다. 프로덕션 전에 Pro 전환(정기 백업)을 다시 판단한다 (명세 10장 ‘서버 요금제’).

### 2.3 업로드 키 (한 번만, 비밀번호는 직접 입력)
PowerShell 에서 실행하면 keytool 이 비밀번호를 묻는다. 비밀번호와 .jks 파일은 저장소 밖에 보관하고 따로 백업한다.

```powershell
New-Item -ItemType Directory -Force "$env:USERPROFILE\keys"
& "C:\Program Files\Android\Android Studio\jbr\bin\keytool.exe" -genkeypair -v -keystore "$env:USERPROFILE\keys\creativetodo-upload.jks" -alias upload -keyalg RSA -keysize 2048 -validity 10000
```

그다음 `android/keystore.properties.example` 을 `android/keystore.properties` 로 복사해 경로와 비밀번호를 채운다 (git 에 올라가지 않는다). Play 앱 서명은 기본값(Google 이 앱 서명 키 관리)을 쓴다.

### 2.4 심사 계정
- [ ] Play 심사자가 동기화를 확인할 테스트 계정이 필요하다 (명세 9장 ‘Play 심사’). 만들 때마다 승인이 필요하므로 Claude 에게 ‘심사 계정을 만들어도 된다’고 알려 주거나 직접 가입한다. 주소·비밀번호는 Play Console > 앱 액세스에만 적는다.

### 2.5 Play Console
- [ ] 앱 만들기: 이름, 한국어, 앱, 무료
- [ ] 스토어 등록: `play-listing.md` 의 문구와 `store/` 그래픽
- [ ] 앱 콘텐츠: 개인정보처리방침 URL, 앱 액세스(심사 계정), 광고 없음, 콘텐츠 등급, 타겟층, 데이터 보안, 계정 삭제 URL
- [ ] 내부 테스트 트랙에 `app-release.aab` 업로드 → 본인 기기에 설치해 3장 점검
- [ ] 비공개 테스트 트랙: 테스터 12명 이상이 **14일 연속** 참여 (이메일 목록 또는 Google 그룹). 중간에 빠지면 다시 센다.
- [ ] 14일이 지나면 ‘프로덕션 액세스 신청’ 설문(테스트 방법, 받은 의견, 출시 준비)을 제출한다.
- [ ] 프로덕션 승인 → 6단계 완료

## 3. 실제 기기에서 확인할 것 (에뮬레이터를 쓸 수 없어 아직 미검증)

- A1 알림 권한(처음 시간 블록 때만 묻기, 거절해도 동작), A2 알림의 ‘시작’·‘재배치’, A3 재부팅 후 알림 유지와 실행 취소 시 제거
- A4 입력 중 화면 회전·시스템 종료 후 복원, A5 아이콘 길게 누르기·공유로 추가
- A6 이전 버전 위에 새 버전 설치 (version 을 올린 AAB/APK) → 항목과 예약 알림 유지
- B6 TalkBack, Android 글꼴 200%, 태블릿
- R7 다른 기기·알림에서 바꾼 일정으로 오래된 제안이 막히는지
- 설정 > 정보의 개인정보처리방침·계정 삭제 링크가 시스템 브라우저로 열리는지
- 웹 두 브라우저(또는 휴대전화와 PC)로 S1~S7 동기화

## 4. 명령

```powershell
npm test
npm run build
npm run android:build
npm run android:install
npm run android:release
npm run store-assets
npm run deploy:web
```
