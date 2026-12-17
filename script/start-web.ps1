<#
.SYNOPSIS
  Starts Anggana Cita Next.js Web Dashboard loading .env safely (without printing secrets).
  Defaults to 127.0.0.1:3001; set WEB_BIND_HOST and ALLOWED_WEB_ORIGINS in .env for Tailscale/LAN access.
#>
param(
  [string]$ProjectRoot = "c:\Projects\Anggana Cita"
)

$ErrorActionPreference = "Stop"
$envFile = Join-Path $ProjectRoot ".env"
if (Test-Path $envFile) {
  Get-Content $envFile | ForEach-Object {
    $line = $_.Trim()
    if ($line -and -not $line.StartsWith("#") -and $line.Contains("=")) {
      $parts = $line.Split("=", 2)
      [Environment]::SetEnvironmentVariable($parts[0].Trim(), $parts[1].Trim(), "Process")
    }
  }
}

$bindHost = if ($env:WEB_BIND_HOST) { $env:WEB_BIND_HOST } else { "127.0.0.1" }
$port = if ($env:WEB_PORT) { $env:WEB_PORT } else { "3001" }

Write-Output "Starting Anggana Cita Web Dashboard on http://${bindHost}:${port}..."
$webDir = Join-Path $ProjectRoot "apps\web"
Set-Location $webDir
& npx next start --hostname $bindHost --port $port
