# Play 업로드 키를 만들고 android/keystore.properties 를 쓴다 (명세 9장, CHECKLIST.md 2.3).
# 비밀번호는 이 창에서 직접 입력한다. 키(.jks)는 저장소 밖 %USERPROFILE%\keys 에 둔다.
# 사용: npm run android:key
$ErrorActionPreference = 'Stop'

$keytool = 'C:\Program Files\Android\Android Studio\jbr\bin\keytool.exe'
$dir = Join-Path $env:USERPROFILE 'keys'
$jks = Join-Path $dir 'creativetodo-upload.jks'
$props = Join-Path (Split-Path $PSScriptRoot -Parent) 'android\keystore.properties'

if (-not (Test-Path $keytool)) { throw "keytool 을 찾지 못했습니다: $keytool" }
if (Test-Path $jks) { throw "키가 이미 있습니다: $jks (덮어쓰지 않습니다)" }
if (Test-Path $props) { throw "설정 파일이 이미 있습니다: $props (덮어쓰지 않습니다)" }

function Read-Plain([string]$prompt) {
  $secure = Read-Host $prompt -AsSecureString
  $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
  try { return [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr) } finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr) }
}

Write-Host ''
Write-Host '업로드 키 비밀번호를 정하세요. 영문·숫자·기호 6자 이상 (한글 불가). 화면에는 보이지 않습니다.'
$pass = Read-Plain '비밀번호'
$again = Read-Plain '비밀번호 확인'
if ($pass -ne $again) { throw '두 비밀번호가 다릅니다. 다시 실행하세요.' }
if ($pass.Length -lt 6) { throw '6자 이상이어야 합니다.' }
if ($pass -match '[^\x21-\x7E]') { throw '영문·숫자·기호만 쓸 수 있습니다 (공백·한글 불가).' }

New-Item -ItemType Directory -Force $dir | Out-Null
$env:CT_KEY_PASS = $pass
try {
  & $keytool -genkeypair -keystore $jks -storetype PKCS12 -alias upload -keyalg RSA -keysize 2048 -validity 10000 `
    -dname 'CN=creativetodo' -storepass:env CT_KEY_PASS -keypass:env CT_KEY_PASS
  if ($LASTEXITCODE -ne 0) { throw "keytool 이 실패했습니다 (코드 $LASTEXITCODE)" }
} finally {
  Remove-Item Env:CT_KEY_PASS -ErrorAction SilentlyContinue
}

# Java properties 형식: 역슬래시는 두 번 쓴다
$escaped = $pass.Replace('\', '\\')
$lines = @(
  '# npm run android:key 가 만든 파일. git 에 올라가지 않는다.',
  ('storeFile=' + $jks.Replace('\', '/')),
  ('storePassword=' + $escaped),
  'keyAlias=upload',
  ('keyPassword=' + $escaped)
)
[IO.File]::WriteAllLines($props, $lines, (New-Object Text.UTF8Encoding $false))

Write-Host ''
Write-Host "완료: 키 $jks"
Write-Host "      설정 $props"
Write-Host '키 파일과 비밀번호를 저장소 밖(비밀번호 관리자, 다른 드라이브 등)에 꼭 따로 백업하세요.'
