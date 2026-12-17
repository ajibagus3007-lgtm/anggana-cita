<#
.SYNOPSIS
  Registers Windows Task Scheduler tasks so n8n, Backend, Web Dashboard, and Telegram Poller
  auto-start silently at user logon and restart on failure.
#>
param(
  [string]$ProjectRoot = "c:\Projects\Anggana Cita"
)

$ErrorActionPreference = "Stop"

$tasks = @(
  @{
    Name = "AngganaN8n"
    Execute = "wscript.exe"
    Args = "`"$ProjectRoot\script\start-n8n-hidden.vbs`""
    Desc = "Anggana Cita local n8n automation server (127.0.0.1:5678)"
  },
  @{
    Name = "AngganaBackend"
    Execute = "powershell.exe"
    Args = "-WindowStyle Hidden -ExecutionPolicy Bypass -File `"$ProjectRoot\script\start-backend.ps1`""
    Desc = "Anggana Cita local Node.js backend API (127.0.0.1:3000)"
  },
  @{
    Name = "AngganaWeb"
    Execute = "powershell.exe"
    Args = "-WindowStyle Hidden -ExecutionPolicy Bypass -File `"$ProjectRoot\script\start-web.ps1`""
    Desc = "Anggana Cita Next.js local dashboard (127.0.0.1:3001 or WEB_BIND_HOST)"
  },
  @{
    Name = "AngganaPoller"
    Execute = "powershell.exe"
    Args = "-WindowStyle Hidden -ExecutionPolicy Bypass -File `"$ProjectRoot\script\start-poller.ps1`""
    Desc = "Anggana Cita Telegram Long Polling adapter"
  }
)

$trigger = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
$settings = New-ScheduledTaskSettingsSet `
  -AllowStartIfOnBatteries `
  -DontStopIfGoingOnBatteries `
  -ExecutionTimeLimit ([TimeSpan]::Zero) `
  -RestartCount 3 `
  -RestartInterval (New-TimeSpan -Minutes 1) `
  -MultipleInstances IgnoreNew

foreach ($t in $tasks) {
  $action = New-ScheduledTaskAction -Execute $t.Execute -Argument $t.Args -WorkingDirectory $ProjectRoot
  Register-ScheduledTask `
    -TaskName $t.Name `
    -Action $action `
    -Trigger $trigger `
    -Settings $settings `
    -Description $t.Desc `
    -Force | Out-Null
  Write-Output "[OK] Registered Scheduled Task: $($t.Name)"
}
