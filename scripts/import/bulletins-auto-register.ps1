<#
.SYNOPSIS
  보안공지 매일 자동 수집(bulletins-auto.ps1)을 Windows 작업 스케줄러에 올리거나 내린다.

.DESCRIPTION
  작업 이름: TaemsSecurityBulletinDaily
  - 지금 로그인한 사용자 계정으로, 로그인해 있을 때만 돈다 → 비밀번호를 저장하지 않는다. 관리자 권한도 필요 없다.
  - 정한 시각에 노트북이 꺼져 있었으면 다음에 켜졌을 때 한 번 돈다 (StartWhenAvailable).
  - 60분 안에 끝나지 않으면 멈춘다 (보통 1분 안. 인터넷 오류로 10분 간격 다시 시도를 3번 하면 30분 넘게 걸릴 수 있어 2026-12-18 에 30분 → 60분).
  기본 시각 08:30: IBM 공지는 미국 근무 시간(한국 밤~새벽)에 나오므로 출근 무렵이면 전날 공지가 모두 들어온다.

.PARAMETER Action
  install  등록(이미 있으면 새 설정으로 바꿈)   uninstall  삭제
  status   상태·마지막 실행 결과·다음 실행 시각  run        지금 한 번 실행

.PARAMETER At
  매일 실행 시각 (HH:mm, 기본 08:30).

.PARAMETER EnvFile
  bulletins-auto.ps1 에 넘길 DB 접속 정보 파일. 기본 .env.development.local (노트북 랩). 운영은 사용자 승인 뒤 .env.local.

.EXAMPLE
  powershell -NoProfile -ExecutionPolicy Bypass -File scripts\import\bulletins-auto-register.ps1 install
.EXAMPLE
  powershell -NoProfile -ExecutionPolicy Bypass -File scripts\import\bulletins-auto-register.ps1 status
#>
[CmdletBinding()]
param(
  [Parameter(Position = 0)][ValidateSet('install', 'uninstall', 'status', 'run')][string]$Action = 'status',
  [ValidatePattern('^([01]\d|2[0-3]):[0-5]\d$')][string]$At = '08:30',
  [string]$EnvFile = '.env.development.local',
  # 시험용으로만 바꾼다 (다른 이름으로 등록·삭제를 시험)
  [string]$TaskName = 'TaemsSecurityBulletinDaily'
)

$ErrorActionPreference = 'Stop'
$script = Join-Path $PSScriptRoot 'bulletins-auto.ps1'

function Show-Status {
  # 작업이 있으면 상태와 마지막 결과를 한국어로 풀어 보여 준다
  $task = Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
  if (-not $task) { Write-Output "등록돼 있지 않습니다. 등록: bulletins-auto-register.ps1 install"; return }
  $info = $task | Get-ScheduledTaskInfo
  $result = switch ($info.LastTaskResult) {
    0 { '정상' }
    1 { '실패 — .import\bulletins\logs 의 그날 로그를 확인해 주세요' }
    267011 { '아직 한 번도 실행하지 않음' }
    267009 { '지금 실행 중' }
    default { "코드 $($info.LastTaskResult)" }
  }
  Write-Output "작업 이름   : $TaskName"
  Write-Output "상태        : $($task.State)"
  Write-Output "실행 시각   : 매일 $(([datetime]$task.Triggers[0].StartBoundary).ToString('HH:mm'))"
  Write-Output "마지막 실행 : $($info.LastRunTime)  결과: $result"
  Write-Output "다음 실행   : $($info.NextRunTime)"
  Write-Output "실행 내용   : $($task.Actions[0].Arguments)"
}

switch ($Action) {
  'install' {
    if (-not (Test-Path -LiteralPath $script)) { throw "실행할 스크립트가 없습니다: $script" }
    # 변수 이름을 $action 으로 쓰지 않는다 — PowerShell 변수는 대소문자를 가리지 않아 매개변수 $Action 을 덮어쓴다
    $taskAction = New-ScheduledTaskAction -Execute 'powershell.exe' `
      -Argument "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$script`" -EnvFile `"$EnvFile`"" `
      -WorkingDirectory (Split-Path $script)
    $trigger = New-ScheduledTaskTrigger -Daily -At $At
    $settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
      -ExecutionTimeLimit (New-TimeSpan -Minutes 60) -MultipleInstances IgnoreNew
    # Interactive: 로그인한 동안만 실행 → 비밀번호를 작업에 저장하지 않아도 된다
    $principal = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive -RunLevel Limited
    Register-ScheduledTask -TaskName $TaskName -Action $taskAction -Trigger $trigger -Settings $settings -Principal $principal `
      -Description 'IBM 보안 공지를 수집·분석해 TAEMS 보안공지에 넣고 고객사별로 자동 판정. 기록: 저장소\.import\bulletins\logs' `
      -Force | Out-Null
    Write-Output "등록했습니다. 매일 $At 에 실행합니다 (DB: $EnvFile)."
    Show-Status
  }
  'uninstall' {
    if (Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue) {
      Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false
      Write-Output '삭제했습니다. 이미 넣은 공지·판정과 번호 파일은 그대로 둡니다.'
    } else { Write-Output '등록돼 있지 않아 지울 것이 없습니다.' }
  }
  'run' {
    if (-not (Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue)) { throw "등록돼 있지 않습니다. 먼저 install 하세요." }
    Start-ScheduledTask -TaskName $TaskName
    Write-Output '지금 실행을 시작했습니다. 1분쯤 뒤 status 로 결과를 확인해 주세요.'
  }
  default { Show-Status }
}
