<#
.SYNOPSIS
  Starts the Anggana Cita Telegram Long Polling adapter (Node.js + SQLite WAL).
  Loads environment variables from .env without printing secrets.
#>
param(
  [string]$ProjectRoot = "c:\Projects\Anggana Cita"
)

$ErrorActionPreference = "Stop"
$envFile = Join-Path $ProjectRoot ".env"
if (-not (Test-Path $envFile)) {
  throw ".env file not found at $envFile"
}

Get-Content $envFile | ForEach-Object {
  $line = $_.Trim()
  if ($line -and -not $line.StartsWith("#") -and $line.Contains("=")) {
    $parts = $line.Split("=", 2)
    [Environment]::SetEnvironmentVariable($parts[0].Trim(), $parts[1].Trim(), "Process")
  }
}

Set-Location $ProjectRoot
Write-Output "Starting Anggana Cita Telegram Long Polling adapter..."
& "C:\Program Files\nodejs\node.exe" "automation\telegram-poller\src\index.mjs"
