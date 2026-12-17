import { existsSync, statSync, statfsSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

const PROCESS_STARTED_AT = Date.now();

/**
 * Collects live System Monitor status for Anggana Cita.
 * Never reports 'healthy' if a check failed, and never exposes secrets.
 */
export async function collectSystemMonitorStatus({
  n8nHealthUrl,
  pollerQueueDbPath,
  memoryDbPath,
  aiProvider,
  opsStore = null,
  ownerId = null,
  workDir = process.cwd(),
  env = process.env
}) {
  const checkedAt = new Date().toISOString();
  const uptimeSeconds = Math.floor((Date.now() - PROCESS_STARTED_AT) / 1000);

  // 1. Backend API
  const backend = {
    status: 'healthy',
    checkedAt,
    source: 'node:process',
    uptimeSeconds,
    memoryRssMb: Math.round(process.memoryUsage().rss / (1024 * 1024))
  };

  // 2. SQLite database integrity & size
  let sqlite = { status: 'unavailable', checkedAt, source: 'node:sqlite', sizeMb: null };
  if (memoryDbPath && existsSync(memoryDbPath)) {
    try {
      const st = statSync(memoryDbPath);
      const db = new DatabaseSync(memoryDbPath, { readOnly: true });
      const row = db.prepare('PRAGMA integrity_check').get();
      db.close();
      const ok = row?.integrity_check === 'ok';
      sqlite = {
        status: ok ? 'healthy' : 'critical',
        checkedAt,
        source: memoryDbPath,
        sizeMb: Math.round((st.size / (1024 * 1024)) * 100) / 100,
        integrity: row?.integrity_check || 'unknown'
      };
    } catch {
      sqlite = { status: 'critical', checkedAt, source: memoryDbPath, sizeMb: null };
    }
  }

  // 3. Telegram Poller spool
  let telegramPoller = { status: 'unavailable', checkedAt, source: 'telegram-poller.sqlite', pendingQueue: null };
  if (pollerQueueDbPath && existsSync(pollerQueueDbPath)) {
    try {
      const qdb = new DatabaseSync(pollerQueueDbPath, { readOnly: true });
      const pendingRow = qdb.prepare("SELECT count(*) AS cnt FROM telegram_updates WHERE status IN ('queued','failed')").get();
      const pendingQueue = Number(pendingRow?.cnt ?? 0);
      qdb.close();
      telegramPoller = {
        status: pendingQueue > 10 ? 'warning' : 'healthy',
        checkedAt,
        source: 'telegram-poller.sqlite',
        pendingQueue
      };
    } catch {
      telegramPoller = { status: 'unavailable', checkedAt, source: 'telegram-poller.sqlite', pendingQueue: null };
    }
  }

  // 4. n8n local
  let n8n = { status: 'unavailable', checkedAt, source: n8nHealthUrl };
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 1500);
    const nr = await fetch(n8nHealthUrl, { signal: ctrl.signal });
    clearTimeout(t);
    n8n = { status: nr.ok ? 'healthy' : 'warning', checkedAt, source: n8nHealthUrl, httpStatus: nr.status };
  } catch {
    n8n = { status: 'offline', checkedAt, source: n8nHealthUrl, note: 'n8n unreachable' };
  }

  // 5. AI provider & budget
  const budgetSummary = aiProvider?.budgetManager?.getMonthlySummary?.() || null;
  const geminiOpen = Boolean(aiProvider?.circuitBreaker?.getStatus?.('gemini')?.open);
  const aiStatus = !aiProvider?.configured
    ? 'unavailable'
    : geminiOpen
      ? 'warning'
      : (budgetSummary?.warnings?.length > 0 ? 'warning' : 'healthy');

  const gemini = {
    status: aiStatus,
    checkedAt,
    source: 'hybrid-router',
    routingMode: aiProvider?.routingMode || 'disabled',
    budget: budgetSummary
  };

  // 6. Disk capacity
  let disk = { status: 'unavailable', checkedAt, source: workDir, freeGb: null, totalGb: null };
  try {
    const fsStats = statfsSync(workDir);
    const totalBytes = fsStats.blocks * fsStats.bsize;
    const freeBytes = fsStats.bavail * fsStats.bsize;
    const freeGb = Math.round((freeBytes / (1024 ** 3)) * 100) / 100;
    const totalGb = Math.round((totalBytes / (1024 ** 3)) * 100) / 100;
    disk = {
      status: freeGb < 2 ? 'critical' : freeGb < 10 ? 'warning' : 'healthy',
      checkedAt,
      source: workDir,
      freeGb,
      totalGb
    };
  } catch {
    disk = { status: 'unavailable', checkedAt, source: workDir, freeGb: null, totalGb: null };
  }

  // 7. Backup & Restore status
  const lastBackup = opsStore ? opsStore.getSystemRecord('last_backup') : null;
  const lastRestore = opsStore ? opsStore.getSystemRecord('last_restore_drill') : null;
  const lastHeartbeat = opsStore ? opsStore.getSystemRecord('last_heartbeat') : null;
  const backup = {
    status: lastBackup ? 'healthy' : 'unavailable',
    checkedAt,
    source: 'system_records',
    lastBackupAt: lastBackup?.timestamp || null,
    lastRestoreAt: lastRestore?.timestamp || null
  };

  // 8. Failed Jobs count
  let failedCount = 0;
  if (opsStore && ownerId) {
    failedCount =
      opsStore.listExecutions(ownerId, { status: 'failed', limit: 50 }).length +
      opsStore.listReminders(ownerId, { status: 'failed' }).length;
  }
  const failedJobs = {
    status: failedCount > 0 ? 'warning' : 'healthy',
    checkedAt,
    source: 'automation_executions + reminders',
    count: failedCount
  };

  // 9. Google Calendar integration status (never assumes connected without token)
  const gcalConnected = Boolean(
    env.GOOGLE_CALENDAR_CONNECTED === 'true' &&
    env.GOOGLE_CLIENT_ID &&
    !String(env.GOOGLE_CLIENT_ID).startsWith('YOUR_')
  );
  const googleCalendar = {
    status: gcalConnected ? 'healthy' : 'disconnected',
    checkedAt,
    source: 'env:GOOGLE_CALENDAR',
    note: gcalConnected ? 'Terhubung' : 'Belum terhubung (OAuth token belum dikonfigurasi)'
  };

  const errorHistory = opsStore ? opsStore.listSystemErrors(15) : [];

  return {
    checkedAt,
    uptimeSeconds,
    lastHeartbeatAt: lastHeartbeat?.timestamp || null,
    errorHistory,
    components: {
      backend,
      sqlite,
      telegramPoller,
      n8n,
      gemini,
      disk,
      backup,
      failedJobs,
      googleCalendar
    }
  };
}
