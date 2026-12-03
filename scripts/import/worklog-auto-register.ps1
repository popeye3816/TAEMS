<#
.SYNOPSIS
  작업일지 → 지식베이스 매일 자동 등록(worklog-auto.ps1)을 Windows 작업 스케줄러에 올리거나 내린다.

.DESCRIPTION
  작업 이름: TaemsKbWorklogDaily (작업 스케줄러 라이브러리 맨 위에 보인다)
  - 지금 로그인한 사용자 계정으로, 로그인해 있을 때만 돈다 → 비밀번호를 저장하지 않는다. 관리자 권한도 필요 없다.
  - 정한 시각에 노트북이 꺼져 있었으면 다음에 켜졌을 때 한 번 돈다 (StartWhenAvailable).
  - 30분 안에 끝나지 않으면 멈춘다 (보통 수십 초).

  실행 계정: 일반 사용자, 저장소 폴더에서 실행.

.PARAMETER Action
  install  등록(이미 있으면 새 설정으로 바꿈)   uninstall  삭제
  status   상태·마지막 실행 결과·다음 실행 시각  run        지금 한 번 실행

.PARAMETER At
  매일 실행 시각 (HH:mm, 기본 22:40). 하루 작업일지가 다 쌓인 저녁으로 잡았다.

.EXAMPLE
  powershell -NoProfile -ExecutionPolicy Bypass -File scripts\import\worklog-auto-register.ps1 install
.EXAMPLE
  powershell -NoProfile -ExecutionPolicy Bypass -File scripts\import\worklog-auto-register.ps1 status
#>
[CmdletBinding()]
param(
  [Parameter(Position = 0)][ValidateSet('install', 'uninstall', 'status', 'run')][string]$Action = 'status',
  [ValidatePattern('^([01]\d|2[0-3]):[0-5]\d$')][string]$At = '22:40',
  # 시험용으로만 바꾼다 (scripts\tests\worklog-auto.test.ps1 이 다른 이름으로 등록·삭제를 시험)
  [string]$TaskName = 'TaemsKbWorklogDaily'
)

$ErrorActionPreference = 'Stop'
$script = Join-Path $PSScriptRoot 'worklog-auto.ps1'

function Show-Status {
  # 작업이 있으면 상태와 마지막 결과를 한국어로 풀어 보여 준다
  $task = Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
  if (-not $task) { Write-Output "등록돼 있지 않습니다. 등록: worklog-auto-register.ps1 install"; return }
  $info = $task | Get-ScheduledTaskInfo
  $result = switch ($info.LastTaskResult) {
    0 { '정상' }
    1 { '실패 — .import\auto\logs 의 그날 로그를 확인해 주세요' }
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
    # -WindowStyle Hidden: 실행할 때 검은 창이 오래 떠 있지 않게 한다 (잠깐 깜빡일 수는 있다)
    # 주의: 변수 이름을 $action 으로 쓰면 안 된다. PowerShell 변수는 대소문자를 가리지 않아
    # 매개변수 $Action('install')을 덮어써 검사 오류가 난다 (2026-12-03 실제로 실패).
    $taskAction = New-ScheduledTaskAction -Execute 'powershell.exe' `
      -Argument "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$script`"" `
      -WorkingDirectory (Split-Path $script)
    $trigger = New-ScheduledTaskTrigger -Daily -At $At
    $settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
      -ExecutionTimeLimit (New-TimeSpan -Minutes 30) -MultipleInstances IgnoreNew
    # Interactive: 로그인한 동안만 실행 → 비밀번호를 작업에 저장하지 않아도 된다
    $principal = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive -RunLevel Limited
    Register-ScheduledTask -TaskName $TaskName -Action $taskAction -Trigger $trigger -Settings $settings -Principal $principal `
      -Description '작업일지(C:\work\doc\claude_code\작업일지)의 새 항목을 TAEMS 지식베이스에 초안으로 등록. 기록: 저장소\.import\auto\logs' `
      -Force | Out-Null
    Write-Output "등록했습니다. 매일 $At 에 실행합니다."
    Show-Status
  }
  'uninstall' {
    if (Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue) {
      Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false
      Write-Output '삭제했습니다. 이미 등록된 초안과 등록 기록(.import\auto\등록기록.txt)은 그대로 둡니다.'
    } else { Write-Output '등록돼 있지 않아 지울 것이 없습니다.' }
  }
  'run' {
    Start-ScheduledTask -TaskName $TaskName
    Write-Output '지금 실행을 시작했습니다. 1분쯤 뒤 status 로 결과를 확인해 주세요.'
  }
  default { Show-Status }
}
