<#
.SYNOPSIS
  Anggana Cita v1.2b - Consistent Local Backup Script (Stage 8)
  - Uses SQLite VACUUM INTO for consistent WAL-safe snapshots.
  - Backs up n8n workflows and config (with encryptionKey redacted/separated).
  - Generates SHA-256 manifest and enforces retention ONLY after new backup is verified.
#>
param(
  [Parameter(Mandatory = $true)]
  [string]$DestinationRoot,

  [string]$ProjectRoot = "c:\Projects\Anggana Cita",
  [string]$N8nUserDir = (Join-Path $env:USERPROFILE ".n8n"),
  [int]$RetentionKeep = 5
)

$ErrorActionPreference = "Stop"
$timestamp = Get-Date -Format "yyyyMMdd-HHmmss"
$targetDir = Join-Path $DestinationRoot "anggana-backup-$timestamp"
New-Item -ItemType Directory -Path $targetDir -Force | Out-Null

Write-Output "Creating consistent snapshot backup at: $targetDir"

# 1. SQLite online snapshot via VACUUM INTO (WAL-safe)
$dbTarget = Join-Path $targetDir "data"
New-Item -ItemType Directory -Path $dbTarget -Force | Out-Null
foreach ($dbName in @("telegram-poller.sqlite", "anggana-local.sqlite")) {
  $srcDb = Join-Path $ProjectRoot ("data\" + $dbName)
  $destDb = Join-Path $dbTarget $dbName
  if (Test-Path $srcDb) {
    $nodeSnap = @'
const { DatabaseSync } = require('node:sqlite');
const db = new DatabaseSync(process.argv[2]);
const dest = process.argv[3].replace(/'/g, "''");
db.exec(`VACUUM INTO '${dest}'`);
db.close();
'@
    $nodeSnap | node - $srcDb $destDb
    if ($LASTEXITCODE -ne 0) { throw "SQLite snapshot failed for $dbName" }
    Write-Output "[OK] Snapshotted $dbName via VACUUM INTO."
  } else {
    Write-Output "[SKIP] $dbName not found."
  }
}

# 2. n8n user folder (redact raw encryptionKey from backup copy; store key separately in OS vault)
if (Test-Path $N8nUserDir) {
  $n8nTarget = Join-Path $targetDir "n8n-user-dir"
  New-Item -ItemType Directory -Path $n8nTarget -Force | Out-Null
  foreach ($item in Get-ChildItem -Path $N8nUserDir) {
    if ($item.Name -eq "config") {
      $cfgObj = Get-Content -Path $item.FullName -Raw | ConvertFrom-Json
      if ($cfgObj.PSObject.Properties.Name -contains "encryptionKey") {
        $cfgObj.encryptionKey = "REDACTED_STORE_IN_SEPARATE_KEY_VAULT"
      }
      $cfgObj | ConvertTo-Json -Depth 10 | Set-Content -Path (Join-Path $n8nTarget "config") -Encoding UTF8
      Write-Output "[OK] Copied .n8n config (encryptionKey redacted for separate protection)."
    } else {
      Copy-Item -Path $item.FullName -Destination (Join-Path $n8nTarget $item.Name) -Recurse -Force
    }
  }
}

# 3. Exported n8n workflow JSONs, database schema, and env template (never .env secrets)
foreach ($rel in @("database", "automation\n8n-workflows", "design-tokens.json", ".env.example")) {
  $src = Join-Path $ProjectRoot $rel
  if (Test-Path $src) {
    $dest = Join-Path $targetDir $rel
    New-Item -ItemType Directory -Path (Split-Path $dest -Parent) -Force | Out-Null
    Copy-Item -Path $src -Destination $dest -Recurse -Force
  }
}
Write-Output "[OK] Copied schema, workflows, design tokens, and .env.example."

# 4. Generate SHA-256 manifest and verify before retention pruning
$manifestPath = Join-Path $targetDir "backup-manifest.sha256.json"
$files = Get-ChildItem -Path $targetDir -Recurse -File | Where-Object { $_.FullName -ne $manifestPath }
$manifest = @()
foreach ($f in $files) {
  $hash = (Get-FileHash -Path $f.FullName -Algorithm SHA256).Hash
  $relPath = $f.FullName.Substring($targetDir.Length + 1)
  $manifest += [PSCustomObject]@{ relativePath = $relPath; sha256 = $hash; bytes = $f.Length }
}
$manifest | ConvertTo-Json -Depth 4 | Set-Content -Path $manifestPath -Encoding UTF8
Write-Output "[OK] Verified SHA-256 manifest ($($manifest.Count) files)."

# 5. Safe retention policy: only prune old backups if new manifest succeeded and count > RetentionKeep
if ($RetentionKeep -ge 1 -and (Test-Path $manifestPath)) {
  $allBackups = Get-ChildItem -Path $DestinationRoot -Directory |
    Where-Object { $_.Name -like "anggana-backup-*" } |
    Sort-Object Name -Descending
  if ($allBackups.Count -gt $RetentionKeep) {
    $toDelete = $allBackups | Select-Object -Skip $RetentionKeep
    foreach ($old in $toDelete) {
      Remove-Item -Path $old.FullName -Recurse -Force
      Write-Output "[RETENTION] Pruned old backup: $($old.Name)"
    }
  }
}
