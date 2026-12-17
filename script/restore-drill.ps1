<#
.SYNOPSIS
  Anggana Cita v1.2b - Backup Restore Verification Drill (PRD §10 / Stage 1)
  Verifies SHA-256 checksums of a backup archive and tests restoring SQLite & .n8n into an isolated sandbox directory.
#>
param(
  [Parameter(Mandatory = $true)]
  [string]$BackupDir
)

$ErrorActionPreference = "Stop"
$manifestPath = Join-Path $BackupDir "backup-manifest.sha256.json"
if (-not (Test-Path $manifestPath)) {
  throw "Manifest not found: $manifestPath"
}

$entries = Get-Content -Path $manifestPath -Raw | ConvertFrom-Json
$failed = 0
foreach ($entry in $entries) {
  $filePath = Join-Path $BackupDir $entry.relativePath
  if (-not (Test-Path $filePath)) {
    Write-Output "[FAIL] Missing file: $($entry.relativePath)"
    $failed++
    continue
  }
  $actual = (Get-FileHash -Path $filePath -Algorithm SHA256).Hash
  if ($actual -ne $entry.sha256) {
    Write-Output "[FAIL] Hash mismatch: $($entry.relativePath)"
    $failed++
  }
}

if ($failed -gt 0) {
  throw "Restore drill failed: $failed file(s) missing or corrupted."
}

$sandbox = Join-Path $env:TEMP ("anggana-restore-drill-" + (Get-Date -Format "yyyyMMdd-HHmmss"))
New-Item -ItemType Directory -Path $sandbox -Force | Out-Null
Copy-Item -Path (Join-Path $BackupDir "*") -Destination $sandbox -Recurse -Force

# Verify SQLite databases integrity if present using Node.js built-in node:sqlite
foreach ($dbName in @("telegram-poller.sqlite", "anggana-local.sqlite")) {
  $restoredSqlite = Join-Path $sandbox ("data\" + $dbName)
  if (Test-Path $restoredSqlite) {
    $check = node -e "const { DatabaseSync } = require('node:sqlite'); const db = new DatabaseSync(process.argv[1], { readOnly: true }); const row = db.prepare('PRAGMA integrity_check').get(); console.log(JSON.stringify(row));" $restoredSqlite
    Write-Output "SQLite integrity_check ($dbName): $check"
  }
}

Remove-Item -Path $sandbox -Recurse -Force
Write-Output "[PASS] Restore drill succeeded ($($entries.Count) files verified)."
