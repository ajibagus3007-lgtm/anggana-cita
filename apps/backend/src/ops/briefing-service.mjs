/**
 * Builds an accurate Daily Briefing from real SQLite data (Tasks, Projects/Milestones,
 * Calendar Events, Approvals, and System Health). Never fabricates recommendations
 * from missing data.
 */
export function getWibDateBounds(now = new Date()) {
  const wibDate = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(now); // YYYY-MM-DD in Asia/Jakarta

  const startUtc = new Date(`${wibDate}T00:00:00+07:00`).toISOString();
  const endUtc = new Date(`${wibDate}T23:59:59.999+07:00`).toISOString();
  const next72hUtc = new Date(now.getTime() + 72 * 3600_000).toISOString();
  return { wibDate, startUtc, endUtc, next72hUtc };
}

export function buildDailyBriefing({
  ownerId,
  taskStore = null,
  opsStore = null,
  interactionStore = null,
  store = null,
  systemStatus = null,
  now = new Date()
}) {
  const { wibDate, startUtc, endUtc, next72hUtc } = getWibDateBounds(now);
  const priorityRank = { urgent: 0, high: 1, medium: 2, low: 3 };

  // 1. Agenda Today
  const agendaToday = opsStore
    ? opsStore.listCalendarEvents(ownerId, { from: startUtc, to: endUtc })
    : [];

  // 2. Tasks (priorities, overdue, upcoming deadlines)
  const allTasks = taskStore
    ? taskStore.listTasks(ownerId, { limit: 100, offset: 0 }).data
    : (store ? store.listTasks(ownerId) : []);

  const activeTasks = allTasks.filter((t) => t.status !== 'done' && t.status !== 'cancelled');
  const sortedActive = [...activeTasks].sort((a, b) => {
    const rDiff = (priorityRank[a.priority] ?? 9) - (priorityRank[b.priority] ?? 9);
    if (rDiff !== 0) return rDiff;
    if (a.dueAt && b.dueAt) return new Date(a.dueAt) - new Date(b.dueAt);
    return a.dueAt ? -1 : b.dueAt ? 1 : 0;
  });

  const topPriorities = sortedActive.slice(0, 3);
  const overdueTasks = activeTasks.filter((t) => t.dueAt && new Date(t.dueAt).getTime() < now.getTime());
  const upcomingDeadlines = activeTasks
    .filter((t) => t.dueAt && new Date(t.dueAt).getTime() >= now.getTime() && t.dueAt <= next72hUtc)
    .sort((a, b) => new Date(a.dueAt) - new Date(b.dueAt))
    .slice(0, 5);

  // 3. Project Milestones (upcoming or pending in active projects)
  const projects = taskStore ? taskStore.listProjects(ownerId, 'active', { limit: 20 }).data : [];
  const milestones = [];
  if (taskStore) {
    for (const p of projects) {
      for (const m of taskStore.listMilestones(ownerId, p.id)) {
        if (m.status !== 'completed') {
          milestones.push({ ...m, projectName: p.name });
        }
      }
    }
  }
  milestones.sort((a, b) => {
    if (a.dueAt && b.dueAt) return new Date(a.dueAt) - new Date(b.dueAt);
    return a.dueAt ? -1 : b.dueAt ? 1 : 0;
  });

  // 4. Pending Approvals
  const approvalBackend = interactionStore || store;
  const pendingApprovals = approvalBackend ? approvalBackend.listApprovals(ownerId, 'pending').length : 0;

  // 5. System Warnings
  const systemWarnings = [];
  if (systemStatus?.components) {
    for (const [name, comp] of Object.entries(systemStatus.components)) {
      if (comp && !['healthy', 'disconnected'].includes(comp.status)) {
        systemWarnings.push({ component: name, status: comp.status, note: comp.note || null });
      }
    }
  }

  return {
    date: wibDate,
    timezone: 'Asia/Jakarta',
    generatedAt: now.toISOString(),
    agendaToday,
    topPriorities,
    overdueTasks,
    upcomingDeadlines,
    projectMilestones: milestones.slice(0, 5),
    pendingApprovals,
    systemWarnings,
    dataSources: {
      agenda: 'calendar_events (SQLite lokal)',
      tasksAndMilestones: 'tasks & project_milestones (SQLite lokal)',
      approvals: 'approval_requests (SQLite lokal)',
      system: 'live health check (Backend, SQLite, Poller, n8n, Disk, AI)'
    }
  };
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function formatBriefingTelegramHtml(briefing) {
  const lines = [
    `<b>Daily Briefing (${escapeHtml(briefing.date)} WIB)</b>`,
    `Agenda hari ini: ${briefing.agendaToday.length}`,
    `Prioritas utama: ${briefing.topPriorities.length}`,
    `Overdue task: ${briefing.overdueTasks.length}`,
    `Pending approval: ${briefing.pendingApprovals}`
  ];

  if (briefing.agendaToday.length > 0) {
    lines.push('', '<b>Agenda Hari Ini:</b>');
    for (const ev of briefing.agendaToday.slice(0, 3)) {
      const jam = new Intl.DateTimeFormat('id-ID', {
        timeZone: 'Asia/Jakarta',
        hour: '2-digit',
        minute: '2-digit'
      }).format(new Date(ev.startAt));
      lines.push(`- ${jam} WIB: ${escapeHtml(ev.title)}`);
    }
  }

  if (briefing.topPriorities.length > 0) {
    lines.push('', '<b>Fokus Prioritas (maks 3):</b>');
    for (const t of briefing.topPriorities) {
      lines.push(`- [${escapeHtml(t.priority)}] ${escapeHtml(t.title)}`);
    }
  }

  if (briefing.systemWarnings.length > 0) {
    lines.push('', '<b>Peringatan Sistem:</b>');
    for (const w of briefing.systemWarnings) {
      lines.push(`- ${escapeHtml(w.component)}: ${escapeHtml(w.status)}`);
    }
  }

  return lines.join('\n');
}
