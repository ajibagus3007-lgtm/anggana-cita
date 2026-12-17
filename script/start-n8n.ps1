<#
.SYNOPSIS
  Starts local n8n bound strictly to 127.0.0.1:5678 using Node.js 24 LTS.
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

$env:PATH = "C:\tools\node24;" + $env:PATH
$env:N8N_HOST = "127.0.0.1"
$env:N8N_PORT = "5678"
$env:N8N_PROTOCOL = "http"
$env:N8N_BLOCK_ENV_ACCESS_IN_NODE = "false"

$n8nBin = "C:\tools\n8n\node_modules\.bin\n8n.cmd"
if (-not (Test-Path $n8nBin)) {
  throw "n8n binary not found at $n8nBin"
}

Write-Output "Starting local n8n on http://127.0.0.1:5678 (Node 24 LTS)..."
& $n8nBin start
