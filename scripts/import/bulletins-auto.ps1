<#
.SYNOPSIS
  IBM 보안 공지를 수집·분석해 TAEMS "보안공지"에 넣고 고객사별 자동 판정을 한다 (매일 자동 실행용).

.DESCRIPTION
  하는 일
    1. bulletins-mail.mjs — 메일 분류 (2026-12-18 추가)
       - Claude 예약 작업이 저장해 둔 IBM 알림 메일(.import\bulletins\mail\inbox\*.json) 중 처음 보는 것을 분류해
         새 보안공지 번호를 번호 파일(.import\bulletins\추가번호.txt)에 더한다. iFix·일반 안내는 보고만 한다.
       - 메일이 없으면 아무것도 하지 않고 넘어간다. 이 단계가 실패해도 2번은 한다(메일과 상관없는 CSAF 수집은 해야 하므로).
    2. bulletins-collect.mjs — 수집·판정
       - IBM CSAF 폴더 목록에서 최근(-Days 일) 올라온 공지 번호 + 번호 파일의 번호
       - 아직 DB 에 없는(또는 개정된) 공지만 공지 페이지를 받아 분석·적재한다
       - 공지 전체 × 판정용 서버로 자동 판정을 다시 한다 (사람이 고친 판정은 그대로)
       - 실패하면(인터넷 끊김 등) -RetryWaitSeconds 만큼 쉬었다가 -Retries 번까지 다시 한다 (2026-12-18 추가:
         12-17 08:30 에 인터넷 연결 오류로 한 번 실패하고 그날 수집이 없었다)
    3. 실행 기록을 .import\bulletins\logs\YYYY-MM-DD.log 에 남긴다 (90일 지난 기록은 지운다).
       DB 에도 수집 기록(security_collect_runs)이 남아 보안공지 화면 위쪽에 "마지막 확인"으로 보인다.

  실행 계정: 이 노트북의 일반 사용자 (관리자 권한 필요 없음). 인터넷(ibm.com, public.dhe.ibm.com)에 나갈 수 있어야 한다.
  전제: node(24+), 저장소에 npm install, -EnvFile 에 DB 접속 정보. 비밀값은 로그에 남지 않는다.
  등록: scripts\import\bulletins-auto-register.ps1 (작업 스케줄러에 매일 실행으로 올린다)

.PARAMETER EnvFile
  DB 접속 정보 파일 (저장소 기준 경로 또는 절대 경로). 기본 .env.development.local = 노트북 랩.
  운영에 반영하기로 하면(사용자 승인 뒤) .env.local 로 바꾼다.

.PARAMETER Days
  CSAF 목록에서 며칠 전까지 올라온 공지를 볼지 (기본 14). 이미 넣은 공지는 다시 받지 않으므로 넉넉해도 된다.

.PARAMETER Retries
  수집이 실패했을 때 다시 해 볼 횟수 (기본 3, 0 이면 다시 하지 않음).

.PARAMETER RetryWaitSeconds
  다시 하기 전에 쉬는 시간(초, 기본 600 = 10분). 인터넷이 잠깐 끊긴 경우를 넘기기 위함.

.PARAMETER DryRun
  DB 에 넣지 않고 무엇이 들어갈지만 기록한다 (미리보기). 메일 분류도 미리보기만 한다.

.EXAMPLE
  powershell -NoProfile -ExecutionPolicy Bypass -File scripts\import\bulletins-auto.ps1 -DryRun
.NOTES
  종료 코드: 0 정상(새 공지가 0건이어도 정상), 1 실패 — 로그 파일 끝에 원인과 다음 할 일이 적힌다.
#>
[CmdletBinding()]
param(
  [string]$RepoDir = '',
  [string]$EnvFile = '.env.development.local',
  [ValidateRange(1, 365)][int]$Days = 14,
  [string]$OutDir = '.import\bulletins',
  [ValidateRange(0, 10)][int]$Retries = 3,
  [ValidateRange(0, 3600)][int]$RetryWaitSeconds = 600,
  [switch]$DryRun
)

$ErrorActionPreference = 'Stop'

# 저장소 폴더: 주지 않으면 이 스크립트 위치(scripts\import)의 두 단계 위.
# param 기본값에서 계산하지 않는 이유: PowerShell 5.1 은 param 기본값을 계산할 때 $PSScriptRoot 가 비어 있다 (worklog-auto.ps1 과 같은 이유).
if (-not $RepoDir) { $RepoDir = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path }

# 작업 스케줄러에서 돌 때 콘솔 문자 집합이 cp949 라서 node 의 UTF-8 한글이 깨진다 → UTF-8 로 맞춘다
try { [Console]::OutputEncoding = [Text.Encoding]::UTF8 } catch { }

Set-Location -LiteralPath $RepoDir
# 상대 경로면 저장소 기준, 절대 경로(C:\...)면 그대로 (2026-12-18: 절대 경로를 주면 저장소 경로 뒤에 붙여 잘못된 경로가 되던 것 수정)
$outPath = if ([IO.Path]::IsPathRooted($OutDir)) { $OutDir } else { Join-Path $RepoDir $OutDir }
$logDir = Join-Path $outPath 'logs'
New-Item -ItemType Directory -Force -Path $logDir | Out-Null
$logFile = Join-Path $logDir ((Get-Date -Format 'yyyy-MM-dd') + '.log')

function Write-Log([string]$text) {
  # 로그 한 줄: "시각 내용". 화면(직접 실행할 때)과 파일 양쪽에 남긴다.
  $line = '{0} {1}' -f (Get-Date -Format 'HH:mm:ss'), $text
  Write-Output $line
  Add-Content -LiteralPath $logFile -Value $line -Encoding UTF8
}

function Invoke-Node([string[]]$nodeArgs) {
  <#
    node 스크립트 하나를 실행하고 출력 전부를 로그에 남긴 뒤 종료 코드를 돌려준다.
    PowerShell 5.1 은 외부 명령의 오류 출력(stderr)을 오류 개체로 감싸 'Stop' 이면 바로 멈춘다 → 이 안에서만 'Continue'
  #>
  $saved = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try {
    $output = & node @nodeArgs 2>&1 | ForEach-Object { "$_" }
    $exit = $LASTEXITCODE
  } finally { $ErrorActionPreference = $saved }
  # Write-Log 는 화면 출력 스트림에 쓰므로, 함수 안에서 그냥 부르면 그 줄들이 돌려주는 값에 섞여 종료 코드가 배열이 된다
  # → Out-Host 로 화면에만 보낸다 (파일 기록은 Write-Log 안에서 이미 한다)
  foreach ($l in $output) { Write-Log "   $l" | Out-Host }
  return $exit
}

# 같은 시각에 두 번 겹쳐 돌면(수동 실행 + 예약 실행) 하나만 돌게 한다
$mutex = New-Object System.Threading.Mutex($false, 'Local\TaemsSecurityBulletinDaily')
if (-not $mutex.WaitOne(0)) {
  Write-Log '이미 다른 보안공지 수집이 실행 중이라 이번 실행은 건너뜁니다.'
  exit 0
}

$exitCode = 0
try {
  Write-Log ('===== 보안공지 수집 시작 ({0}) =====' -f $(if ($DryRun) { '미리보기' } else { '적재' }))
  $envPath = if ([IO.Path]::IsPathRooted($EnvFile)) { $EnvFile } else { Join-Path $RepoDir $EnvFile }
  if (-not (Test-Path -LiteralPath $envPath)) { throw "DB 접속 정보 파일이 없습니다: $envPath. -EnvFile 로 위치를 알려 주세요." }
  if (-not (Get-Command node -ErrorAction SilentlyContinue)) { throw 'node 를 찾을 수 없습니다. 설치 여부와 PATH 를 확인해 주세요.' }

  # 1. 메일 분류 — 실패해도 경고만 하고 수집은 한다
  $mailArgs = @("--env-file=$envPath", 'scripts/import/bulletins-mail.mjs', '--dir', $OutDir)
  if (-not $DryRun) { $mailArgs += '--apply' }
  Write-Log '▶ 1/2 메일 분류 (bulletins-mail.mjs)'
  $code = Invoke-Node $mailArgs
  if ($code -ne 0) { Write-Log "   경고: 메일 분류 실패 (종료 코드 $code). 수집은 계속합니다. 메일 파일·DB 연결을 확인해 주세요." }

  # 2. 수집·판정 — 실패하면 쉬었다가 다시
  $since = (Get-Date).AddDays(-$Days).ToString('yyyy-MM-dd')
  $collectArgs = @("--env-file=$envPath", 'scripts/import/bulletins-collect.mjs', '--since', $since, '--list', (Join-Path $OutDir '추가번호.txt'))
  if (-not $DryRun) { $collectArgs += '--apply' }
  for ($try = 1; $try -le $Retries + 1; $try++) {
    Write-Log "▶ 2/2 수집·자동 판정 (bulletins-collect.mjs, CSAF $since 이후) — $try 번째"
    $code = Invoke-Node $collectArgs
    if ($code -eq 0) { break }
    if ($try -le $Retries) {
      Write-Log "   실패(종료 코드 $code) — $RetryWaitSeconds 초 뒤 다시 합니다 (남은 횟수 $($Retries - $try + 1))."
      Start-Sleep -Seconds $RetryWaitSeconds
    }
  }
  if ($code -ne 0) { throw "수집 실패 (종료 코드 $code, $($Retries + 1)번 시도). 위 출력의 '실패' 줄을 보고 고친 뒤 다시 실행해 주세요. 인터넷 연결·IBM 사이트 응답도 확인." }
  Write-Log '===== 끝 (정상) ====='
} catch {
  Write-Log "실패: $($_.Exception.Message)"
  Write-Log '===== 끝 (실패) ====='
  $exitCode = 1
} finally {
  # 90일 지난 실행 기록 정리
  Get-ChildItem -LiteralPath $logDir -Filter '*.log' -ErrorAction SilentlyContinue |
    Where-Object { $_.LastWriteTime -lt (Get-Date).AddDays(-90) } |
    Remove-Item -Force -ErrorAction SilentlyContinue
  $mutex.ReleaseMutex()
  $mutex.Dispose()
}
exit $exitCode
