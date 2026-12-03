<#
.SYNOPSIS
  Claude 작업일지의 새 항목을 지식베이스에 "초안"으로 등록한다 (매일 자동 실행용).

.DESCRIPTION
  하는 일 (순서대로)
    1. worklog.py 로 작업일지(C:\work\doc\claude_code\작업일지)를 지식베이스 글로 바꾼다.
       - 작업일이 -Since 날짜 이후인 항목만 본다 (그 전 글은 2026-11-29 에 사람이 검토해서 넣었다).
       - 개인 작업·이 시스템 개발 기록 등은 worklog.py 의 기준대로 뺀다. 비밀번호·IP·메일은 가린다.
    2. kb-load.mjs 로 DB에 넣는다. 전부 "초안"이라 사람이 화면에서 검토·게시하기 전에는 영업 등에게 보이지 않는다.
       - 이미 있는 글은 넣지 않는다 (출처 source_note 로 판단).
       - 등록 기록(.import\auto\등록기록.txt)에 있는 글은 화면에서 지웠더라도 다시 넣지 않는다.
    3. 실행 기록을 .import\auto\logs\YYYY-MM-DD.log 에 남긴다 (90일 지난 기록은 지운다).

  작업일지 원본은 읽기만 하고 고치지 않는다. 결과 폴더 .import\ 는 git 에서 빠져 있다.
  특정 항목을 자동 등록에서 빼려면 .import\auto\worklog-선택.txt 에 "- 날짜 | 제목" 을 적는다 (worklog.py 설명 참고).

  실행 계정: 작업일지가 있는 노트북의 일반 사용자 (관리자 권한 필요 없음).
  전제: python(3.10+), node(24+), 저장소에 npm install 이 돼 있을 것, -EnvFile 에 DB 접속 정보.
  등록: scripts\import\worklog-auto-register.ps1 (Windows 작업 스케줄러에 매일 실행으로 올린다)

.PARAMETER EnvFile
  DB 접속 정보 파일 (저장소 기준 경로). 기본 .env.local = 지금 운영 DB.
  회사 서버로 옮긴 뒤에는 그 서버 주소·키를 담은 파일로 바꾼다.

.PARAMETER Since
  이 날짜(그날 포함) 이후 작업일의 항목만 등록한다. 형식 YYYY-MM-DD.

.PARAMETER DryRun
  DB 에 넣지 않고 무엇이 들어갈지만 기록한다 (미리보기).

.EXAMPLE
  powershell -NoProfile -ExecutionPolicy Bypass -File scripts\import\worklog-auto.ps1 -DryRun
  미리보기만 한다.

.NOTES
  종료 코드: 0 정상(새 글이 0건이어도 정상), 1 실패 — 로그 파일 끝에 원인과 다음 할 일이 적힌다.
  시험: scripts\tests\worklog-auto.test.ps1
#>
[CmdletBinding()]
param(
  [string]$RepoDir = '',
  [string]$EnvFile = '.env.local',
  [string]$Since = '2026-11-29',
  [string]$WorklogDir = 'C:\work\doc\claude_code\작업일지',
  [string]$OutDir = '.import\auto',
  [switch]$DryRun
)

$ErrorActionPreference = 'Stop'

# 저장소 폴더: 주지 않으면 이 스크립트 위치(scripts\import)의 두 단계 위.
# param 기본값에서 계산하지 않는 이유: PowerShell 5.1 은 param 기본값을 계산할 때 $PSScriptRoot 가 비어 있다 (2026-12-03 실제로 실패).
if (-not $RepoDir) { $RepoDir = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path }

# 작업 스케줄러에서 돌 때 콘솔 문자 집합이 cp949 라서, UTF-8 로 출력하는 python·node 의 한글이 깨진다 → UTF-8 로 맞춘다
try { [Console]::OutputEncoding = [Text.Encoding]::UTF8 } catch { }
$env:PYTHONIOENCODING = 'utf-8'

Set-Location -LiteralPath $RepoDir
$outPath = Join-Path $RepoDir $OutDir
$logDir = Join-Path $outPath 'logs'
New-Item -ItemType Directory -Force -Path $logDir | Out-Null
$logFile = Join-Path $logDir ((Get-Date -Format 'yyyy-MM-dd') + '.log')

function Write-Log([string]$text) {
  # 로그 한 줄: "시각 내용". 화면(직접 실행할 때)과 파일 양쪽에 남긴다.
  $line = '{0} {1}' -f (Get-Date -Format 'HH:mm:ss'), $text
  Write-Output $line
  Add-Content -LiteralPath $logFile -Value $line -Encoding UTF8
}

function Invoke-Step([string]$name, [string]$exe, [string[]]$arguments) {
  <#
    외부 명령(python·node) 하나를 실행하고 출력 전부를 로그에 남긴다.
    실패(종료 코드 0 이 아님)하면 예외를 던져 뒤 단계를 막는다 — 변환이 실패했는데 옛 파일을 적재하는 일을 막기 위함.
  #>
  Write-Log "▶ $name"
  # PowerShell 5.1 은 외부 명령의 오류 출력(stderr)을 오류 개체로 감싸 'Stop' 이면 바로 멈춘다.
  # 출력은 끝까지 받아 로그에 남겨야 하므로 이 구간만 'Continue' 로 둔다.
  $saved = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try {
    $output = & $exe @arguments 2>&1 | ForEach-Object { "$_" }
    $code = $LASTEXITCODE
  } finally {
    $ErrorActionPreference = $saved
  }
  foreach ($l in $output) { Write-Log "   $l" }
  if ($code -ne 0) { throw "$name 실패 (종료 코드 $code). 위 출력의 '오류:' 줄을 보고 고친 뒤 다시 실행해 주세요." }
}

# 같은 시각에 두 번 겹쳐 돌면(수동 실행 + 예약 실행) 같은 글이 두 번 들어갈 수 있어 하나만 돌게 한다
$mutex = New-Object System.Threading.Mutex($false, 'Local\TaemsKbWorklogDaily')
if (-not $mutex.WaitOne(0)) {
  Write-Log '이미 다른 자동 등록이 실행 중이라 이번 실행은 건너뜁니다.'
  exit 0
}

$exitCode = 0
try {
  Write-Log ('===== 작업일지 → 지식베이스 자동 등록 시작 ({0}) =====' -f $(if ($DryRun) { '미리보기' } else { '적재' }))
  # 시작 전 점검: 빠진 것이 있으면 무엇을 하면 되는지 알려 주고 멈춘다
  # 상대 경로면 저장소 폴더 기준, 절대 경로(C:\...)면 그대로 본다
  $envPath = if ([IO.Path]::IsPathRooted($EnvFile)) { $EnvFile } else { Join-Path $RepoDir $EnvFile }
  if (-not (Test-Path -LiteralPath $envPath)) {
    throw "DB 접속 정보 파일이 없습니다: $envPath. -EnvFile 로 위치를 알려 주세요."
  }
  if (-not (Test-Path -LiteralPath $WorklogDir)) { throw "작업일지 폴더가 없습니다: $WorklogDir" }
  foreach ($cmd in 'python', 'node') {
    if (-not (Get-Command $cmd -ErrorAction SilentlyContinue)) { throw "$cmd 를 찾을 수 없습니다. 설치 여부와 PATH 를 확인해 주세요." }
  }
  if ($Since -notmatch '^\d{4}-\d{2}-\d{2}$') { throw "-Since 형식이 틀렸습니다: $Since (예: 2026-11-29)" }

  Invoke-Step '1/2 작업일지 변환 (worklog.py)' 'python' @(
    'scripts/import/worklog.py', '--worklog', $WorklogDir, '--since', $Since, '--out', $OutDir)

  $loadArgs = @("--env-file=$envPath", 'scripts/import/kb-load.mjs',
    (Join-Path $OutDir 'worklog-kb.json'), '--ledger', (Join-Path $OutDir '등록기록.txt'))
  if (-not $DryRun) { $loadArgs += '--apply' }
  Invoke-Step '2/2 지식베이스 초안 등록 (kb-load.mjs)' 'node' $loadArgs

  Write-Log '===== 끝 (정상) ====='
} catch {
  Write-Log "실패: $($_.Exception.Message)"
  Write-Log '===== 끝 (실패) ====='
  $exitCode = 1
} finally {
  # 90일 지난 실행 기록 정리 (기록이 끝없이 쌓이지 않게)
  Get-ChildItem -LiteralPath $logDir -Filter '*.log' -ErrorAction SilentlyContinue |
    Where-Object { $_.LastWriteTime -lt (Get-Date).AddDays(-90) } |
    Remove-Item -Force -ErrorAction SilentlyContinue
  $mutex.ReleaseMutex()
  $mutex.Dispose()
}
exit $exitCode
