<#
.SYNOPSIS
  Starts the Anggana Cita local backend API bound strictly to 127.0.0.1:3000.
  Loads environment variables from .env once without printing secrets.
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
Write-Output "Starting Anggana Cita backend on http://127.0.0.1:3000..."
& "C:\Program Files\nodejs\node.exe" "apps\backend\src\server.mjs"
