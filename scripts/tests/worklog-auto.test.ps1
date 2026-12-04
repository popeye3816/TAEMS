<#
.SYNOPSIS
  통합·사용자 시험: worklog-auto.ps1 (작업일지 → 지식베이스 매일 자동 등록)을 실제 DB에 붙여 처음부터 끝까지 돌린다.

.DESCRIPTION
  가짜 작업일지 폴더(임시)를 만들고, 예약 작업이 하는 것과 똑같이 worklog-auto.ps1 을 별도 프로세스로 실행한다.
  확인하는 것
    1. 미리보기(-DryRun)는 DB에 아무것도 넣지 않는다
    2. 적재하면 업무 항목만 초안으로 들어가고, 개인 작업(프로젝트 '기타')은 빠진다
    3. 다시 돌려도 중복으로 들어가지 않는다
    4. 화면에서 지운 초안은 다음 날 다시 들어가지 않는다 (등록 기록)
    5. 작업일지에 새 항목이 생기면 그것만 들어간다
    6. 시작 날짜 이전 항목은 들어가지 않는다
    7. 잘못된 입력(환경 파일·작업일지 폴더·날짜)은 종료 코드 1 과 한국어 안내를 남긴다
    8. 이미 실행 중이면 겹쳐 돌지 않고 건너뛴다
  시험용 글은 작업일 2099년으로 만들어 실제 글과 섞이지 않게 하고, 끝나면 모두 지운다.

  안전장치: 접속 주소가 이 PC(127.0.0.1·localhost·*.localhost)가 아니면 시작하지 않는다 → 운영 DB에는 붙지 않는다.
  전제: 노트북 내부 구성(bash deploy/taems.sh up)이 떠 있을 것, 저장소에 npm install.

.EXAMPLE
  powershell -NoProfile -ExecutionPolicy Bypass -File scripts\tests\worklog-auto.test.ps1 -EnvFile C:\...\.env.development.local
#>
param(
  [Parameter(Mandatory = $true)][string]$EnvFile
)
$ErrorActionPreference = 'Stop'
try { [Console]::OutputEncoding = [Text.Encoding]::UTF8 } catch { }
$repo = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
Set-Location -LiteralPath $repo
$script = Join-Path $repo 'scripts\import\worklog-auto.ps1'

# ── 안전장치: 로컬 DB 인지 확인 ──
$url = (Get-Content -LiteralPath $EnvFile -Encoding UTF8 | Where-Object { $_ -match '^NEXT_PUBLIC_SUPABASE_URL=' }) -replace '^NEXT_PUBLIC_SUPABASE_URL=', ''
$dbHost = ([Uri]$url.Trim('"')).Host
if ($dbHost -notin @('127.0.0.1', 'localhost') -and $dbHost -notlike '*.localhost') {
  throw "시험은 이 PC 의 DB 에서만 돕니다. 지금 주소: $dbHost (운영 DB 로 보이므로 멈춥니다)"
}

$pass = 0; $fail = 0
function Check([string]$name, [bool]$ok, [string]$detail = '') {
  if ($ok) { $script:pass++; Write-Output "  통과  $name" }
  else { $script:fail++; Write-Output "  실패  $name  $detail" }
}

# DB 에서 시험용 글(작업일 2099년)을 조회·삭제하는 작은 node 명령. 결과는 JSON 한 줄.
function Db([string]$op, [string]$note = '') {
  $js = @"
import { createClient } from '@supabase/supabase-js';
const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
const op = process.argv[1], note = process.argv[2];
if (op === 'list') {
  const { data, error } = await db.from('kb_articles').select('source_note,status,kind,cause,solution,updated_by').like('source_note', '작업일지 2099-%').order('source_note');
  if (error) throw error; console.log(JSON.stringify(data));
} else if (op === 'set-old') {
  // 예전 모양(한 덩어리, 원인 칸 비어 있음)으로 되돌린다 — 다시 바꾸기 시험용
  const { error } = await db.from('kb_articles').update({ cause: null, solution: '옛 모양 한 덩어리' }).like('source_note', '작업일지 2099-%'); if (error) throw error; console.log('[]');
} else if (op === 'set-edited') {
  // 사람이 화면에서 고친 것처럼 updated_by 를 채운다 (아무 계정 하나)
  const { data: p } = await db.from('profiles').select('id').limit(1).single();
  const { error } = await db.from('kb_articles').update({ updated_by: p.id }).eq('source_note', note); if (error) throw error; console.log('[]');
} else if (op === 'delete-one') {
  const { error } = await db.from('kb_articles').delete().eq('source_note', note); if (error) throw error; console.log('[]');
} else {
  const { error } = await db.from('kb_articles').delete().like('source_note', '작업일지 2099-%'); if (error) throw error; console.log('[]');
}
"@
  $out = & node "--env-file=$EnvFile" --input-type=module -e $js $op $note
  if ($LASTEXITCODE -ne 0) { throw "DB 조회 실패 ($op)" }
  # PowerShell 5.1 의 ConvertFrom-Json 은 배열을 한 덩어리로 내보낸다 → ForEach-Object 로 풀어 낱개 목록으로 만든다
  return , @(($out | ConvertFrom-Json) | ForEach-Object { $_ })
}

# worklog-auto.ps1 을 예약 작업처럼 새 powershell 프로세스로 실행하고 (종료 코드, 출력)을 돌려준다
function RunAuto([string[]]$extra) {
  $out = & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $script -RepoDir $repo -OutDir $outRel @extra 2>&1 | ForEach-Object { "$_" }
  return @{ Code = $LASTEXITCODE; Text = ($out -join "`n") }
}

$tmp = Join-Path $env:TEMP ('worklog-auto-test-' + [guid]::NewGuid().ToString('N').Substring(0, 8))
$logs = Join-Path $tmp '작업일지'
New-Item -ItemType Directory -Force -Path $logs | Out-Null
$outRel = '.import\auto-test'
$outAbs = Join-Path $repo $outRel
$base = @('-EnvFile', $EnvFile, '-WorklogDir', $logs, '-Since', '2099-01-02')

$month = @'
# 작업일지 2099-01

## 2099-01-01 | Liberty | 통합시험 시작일 이전 항목
- 질문: 시작일 전이라 들어가면 안 된다.
- 결론: 빠져야 함.
- 키워드: Liberty

## 2099-01-02 | Liberty | 통합시험 리버티 기동 확인
- 질문: 서버 10.1.2.3 에서 기동이 안 된다.
- 결론: server.xml 오타. 담당 hong@example.com.
- 키워드: Liberty, 기동

## 2099-01-03 | JENNIFER | 통합시험 제니퍼 에이전트 설치
- 질문: 에이전트 설치.
- 결론: 완료.
- 키워드: JENNIFER, 에이전트

## 2099-01-03 | 기타 | 통합시험 개인 작업
- 질문: 개인 작업.
- 결론: 들어가면 안 된다.
- 키워드: 개인
'@
[IO.File]::WriteAllText((Join-Path $logs '2099-01.md'), $month, (New-Object Text.UTF8Encoding($false)))

Write-Output "시험 환경: DB $dbHost, 작업일지 $logs, 결과 $outRel"
try {
  Db 'cleanup' | Out-Null
  if (Test-Path $outAbs) { Remove-Item -Recurse -Force $outAbs }

  Write-Output '[1] 미리보기'
  $r = RunAuto ($base + '-DryRun')
  Check '종료 코드 0' ($r.Code -eq 0) $r.Text
  Check '새로 넣을 것 2건으로 보인다' ($r.Text -match '새로 넣을 것 2건') $r.Text
  Check 'DB 에는 아무것도 없다' ((Db 'list').Count -eq 0)
  Check '미리보기는 등록 기록 파일을 만들지 않는다' (-not (Test-Path (Join-Path $outAbs '등록기록.txt')))

  Write-Output '[2] 적재'
  $r = RunAuto $base
  $rows = Db 'list'
  Check '종료 코드 0' ($r.Code -eq 0) $r.Text
  Check '업무 항목 2건만 들어간다' ($rows.Count -eq 2) ($rows | ConvertTo-Json -Compress)
  Check '모두 초안·사례' (@($rows | Where-Object { $_.status -ne 'draft' -or $_.kind -ne 'case' }).Count -eq 0)
  Check '시작일 이전·개인 작업은 없다' (@($rows | Where-Object { $_.source_note -match '이전 항목|개인 작업' }).Count -eq 0)
  Check '등록 기록 파일이 생긴다' (Test-Path (Join-Path $outAbs '등록기록.txt'))
  $log = Get-Content -Raw -Encoding UTF8 (Join-Path $outAbs ('logs\' + (Get-Date -Format 'yyyy-MM-dd') + '.log'))
  Check '로그 파일에 한글이 깨지지 않고 남는다' ($log -match '적재 완료 \(2건\)') $log

  Write-Output '[3] 다시 실행 (중복 없음)'
  $r = RunAuto $base
  Check '새로 넣을 것 0건' ($r.Text -match '새로 넣을 것 0건') $r.Text
  Check 'DB 는 그대로 2건' ((Db 'list').Count -eq 2)

  Write-Output '[4] 화면에서 지운 초안은 되살리지 않는다'
  Db 'delete-one' '작업일지 2099-01-02 통합시험 리버티 기동 확인' | Out-Null
  $r = RunAuto $base
  Check '지워진 글 1건을 다시 넣지 않는다고 알린다' ($r.Text -match '지워진 글 1건') $r.Text
  Check 'DB 는 1건' ((Db 'list').Count -eq 1)

  Write-Output '[5] 새 항목만 들어간다'
  Add-Content -LiteralPath (Join-Path $logs '2099-01.md') -Encoding UTF8 -Value @'

## 2099-01-04 | WebSphere | 통합시험 새 항목
- 질문: 새로 생긴 일지.
- 결론: 다음 실행 때 들어간다.
- 키워드: WebSphere
'@
  $r = RunAuto $base
  $rows = Db 'list'
  Check '새로 넣을 것 1건' ($r.Text -match '새로 넣을 것 1건') $r.Text
  Check 'DB 는 2건 (남은 1 + 새 1)' ($rows.Count -eq 2 -and @($rows | Where-Object { $_.source_note -like '*새 항목' }).Count -eq 1)

  Write-Output '[6] 잘못된 입력'
  $r = RunAuto @('-EnvFile', 'C:\없는\환경.env', '-WorklogDir', $logs)
  Check '환경 파일이 없으면 종료 코드 1 과 안내' ($r.Code -eq 1 -and $r.Text -match 'DB 접속 정보 파일이 없습니다') $r.Text
  $r = RunAuto @('-EnvFile', $EnvFile, '-WorklogDir', (Join-Path $tmp '없는폴더'))
  Check '작업일지 폴더가 없으면 종료 코드 1 과 안내' ($r.Code -eq 1 -and $r.Text -match '작업일지 폴더가 없습니다') $r.Text
  $r = RunAuto @('-EnvFile', $EnvFile, '-WorklogDir', $logs, '-Since', '2099/01/02')
  Check '날짜 형식이 틀리면 종료 코드 1 과 예시' ($r.Code -eq 1 -and $r.Text -match '예: 2026-11-29') $r.Text
  Check '실패해도 DB 는 그대로' ((Db 'list').Count -eq 2)

  Write-Output '[7] 저장소 위치(-RepoDir)를 생략해도 스크립트 위치로 찾는다 (예약 작업이 실제로 부르는 방식)'
  $out = & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $script -OutDir $outRel -DryRun @base 2>&1 | ForEach-Object { "$_" }
  $txt = $out -join "`n"
  Check '종료 코드 0 이고 미리보기가 돈다' ($LASTEXITCODE -eq 0 -and $txt -match '\[미리보기\]') $txt

  Write-Output '[8] 겹쳐 실행 막기'
  $m = New-Object System.Threading.Mutex($false, 'Local\TaemsKbWorklogDaily')
  [void]$m.WaitOne(0)
  try { $r = RunAuto $base } finally { $m.ReleaseMutex(); $m.Dispose() }
  Check '이미 실행 중이면 건너뛰고 종료 코드 0' ($r.Code -eq 0 -and $r.Text -match '건너뜁니다') $r.Text

  Write-Output '[9] 작업 스케줄러 등록·상태·삭제 (시험용 이름 TaemsKbWorklogDaily-Test, 실행은 하지 않음)'
  $reg = Join-Path $repo 'scripts\import\worklog-auto-register.ps1'
  $tn = 'TaemsKbWorklogDaily-Test'
  $o = (& powershell.exe -NoProfile -ExecutionPolicy Bypass -File $reg install -At '03:17' -TaskName $tn 2>&1 | ForEach-Object { "$_" }) -join "`n"
  $t = Get-ScheduledTask -TaskName $tn -ErrorAction SilentlyContinue
  Check '등록되고 매일 03:17 로 잡힌다' ($null -ne $t -and ([datetime]$t.Triggers[0].StartBoundary).ToString('HH:mm') -eq '03:17') $o
  Check '로그인 중에만 실행(비밀번호 저장 안 함)·꺼져 있었으면 나중에 실행' ($t.Principal.LogonType -eq 'Interactive' -and $t.Settings.StartWhenAvailable) ''
  Check '실행 내용이 worklog-auto.ps1 을 가리킨다' ($t.Actions[0].Arguments -match 'worklog-auto\.ps1') $t.Actions[0].Arguments
  $o = (& powershell.exe -NoProfile -ExecutionPolicy Bypass -File $reg status -TaskName $tn 2>&1 | ForEach-Object { "$_" }) -join "`n"
  Check '상태를 한국어로 보여 준다' ($o -match '아직 한 번도 실행하지 않음' -and $o -match '매일 03:17') $o
  # 이 호출은 일부러 실패시킨다. 자식의 오류 출력에 시험 스크립트가 멈추지 않게 이 줄만 'Continue'
  $ErrorActionPreference = 'Continue'
  $o = (& powershell.exe -NoProfile -ExecutionPolicy Bypass -File $reg install -At '25:00' -TaskName $tn 2>&1 | ForEach-Object { "$_" }) -join "`n"
  $ErrorActionPreference = 'Stop'
  Check '시각을 잘못 주면 바꾸지 않는다' ($LASTEXITCODE -ne 0 -and ([datetime](Get-ScheduledTask -TaskName $tn).Triggers[0].StartBoundary).ToString('HH:mm') -eq '03:17') $o
  $o = (& powershell.exe -NoProfile -ExecutionPolicy Bypass -File $reg uninstall -TaskName $tn 2>&1 | ForEach-Object { "$_" }) -join "`n"
  Check '삭제된다' ($null -eq (Get-ScheduledTask -TaskName $tn -ErrorAction SilentlyContinue) -and $o -match '삭제했습니다') $o

  Write-Output '[10] 이미 들어간 초안을 새 모양으로 다시 바꾸기 (--refresh-drafts, 사람이 고친 글은 그대로)'
  # 지금 DB: 01-03(제니퍼), 01-04(새 항목) 두 건. 01-02 는 [4]에서 지웠다.
  Db 'set-old' | Out-Null
  Db 'set-edited' '작업일지 2099-01-04 통합시험 새 항목' | Out-Null
  $json = Join-Path $outRel 'worklog-kb.json'
  $ErrorActionPreference = 'Continue'
  $o = (& node "--env-file=$EnvFile" scripts/import/kb-load.mjs $json --refresh-drafts 2>&1 | ForEach-Object { "$_" }) -join "`n"
  # Db 결과는 변수에 담은 뒤 걸러야 한다 (바로 파이프로 넘기면 배열이 한 덩어리로 넘어간다)
  $before = Db 'list'
  Check '미리보기: 바꿀 1건·고친 글 1건·없는 글 1건, DB 는 그대로' ($o -match '바꿀 초안 1건' -and $o -match '사람이 고친 글 1건' -and $o -match 'DB에 없음 1건' -and @($before | Where-Object { $_.solution -eq '옛 모양 한 덩어리' }).Count -eq 2) $o
  $o = (& node "--env-file=$EnvFile" scripts/import/kb-load.mjs $json --refresh-drafts --apply 2>&1 | ForEach-Object { "$_" }) -join "`n"
  $ErrorActionPreference = 'Stop'
  $rows = Db 'list'
  $jen = $rows | Where-Object { $_.source_note -like '*제니퍼*' }
  $edited = $rows | Where-Object { $_.source_note -like '*새 항목' }
  Check '바꾸기 완료와 다시 읽어 확인 메시지' ($o -match '바꾸기 완료: 1건' -and $o -match '아직 다른 글 0건') $o
  Check '손대지 않은 초안은 새 내용으로 바뀐다' ($jen.solution -eq '완료') ($jen | ConvertTo-Json -Compress)
  Check '사람이 고친 글은 그대로다' ($edited.solution -eq '옛 모양 한 덩어리') ($edited | ConvertTo-Json -Compress)
  $o = (& node "--env-file=$EnvFile" scripts/import/kb-load.mjs $json --refresh-drafts 2>&1 | ForEach-Object { "$_" }) -join "`n"
  Check '다시 미리보기하면 바꿀 것 0건' ($o -match '바꿀 초안 0건') $o
} finally {
  Unregister-ScheduledTask -TaskName 'TaemsKbWorklogDaily-Test' -Confirm:$false -ErrorAction SilentlyContinue
  Db 'cleanup' | Out-Null
  Remove-Item -Recurse -Force $tmp, $outAbs -ErrorAction SilentlyContinue
}
Write-Output ("결과: 통과 {0}건, 실패 {1}건 (시험 글은 모두 지웠습니다)" -f $pass, $fail)
if ($fail -gt 0) { exit 1 }
