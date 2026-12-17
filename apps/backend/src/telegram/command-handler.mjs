import { MEMORY_CATEGORIES, MemoryValidationError } from '../memory/memory-service.mjs';
import { buildDailyBriefing, getWibDateBounds } from '../ops/briefing-service.mjs';

/**
 * Deterministic command parser and formatter for @aji commands.
 * No LLM or external AI provider is called in this stage.
 */
export function parseAjiCommand(rawText) {
  if (typeof rawText !== 'string') {
    return { isAjiCommand: false, command: null, arg: null };
  }
  const normalized = rawText.trim().replace(/\s+/g, ' ');
  const match = normalized.match(/^@aji(?:\s+([^\s]+)(?:\s+(.+))?)?$/i);
  if (!match) {
    return { isAjiCommand: false, command: null, arg: null };
  }
  const sub = (match[1] || 'help').toLowerCase();
  const arg = match[2] || null;
  return { isAjiCommand: true, command: sub, arg };
}

function parseRememberInput(arg) {
  const trimmed = String(arg || '').trim();
  if (!trimmed) return null;

  // Optional structured format: "Category: key = value"
  const catMatch = trimmed.match(/^([A-Za-z]+):\s*([^=]+?)\s*=\s*(.+)$/);
  if (catMatch) {
    const matchedCat = MEMORY_CATEGORIES.find((c) => c.toLowerCase() === catMatch[1].toLowerCase());
    if (matchedCat) {
      return { category: matchedCat, key: catMatch[2].trim(), value: catMatch[3].trim() };
    }
  }

  // Fallback: "key = value" -> Personal
  const kvMatch = trimmed.match(/^([^=]{2,40})\s*=\s*(.+)$/);
  if (kvMatch) {
    return { category: 'Personal', key: kvMatch[1].trim(), value: kvMatch[2].trim() };
  }

  // Free text note -> Personal proposal
  const slug = trimmed.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 24) || 'note';
  return { category: 'Personal', key: `note_${slug}`, value: trimmed };
}

function findByPrefix(records, prefix) {
  const p = String(prefix || '').trim().toLowerCase();
  if (!p) return { match: null, ambiguous: false };
  const matches = records.filter((r) => r.id.toLowerCase().startsWith(p));
  if (matches.length === 1) return { match: matches[0], ambiguous: false };
  if (matches.length > 1) return { match: null, ambiguous: true };
  return { match: null, ambiguous: false };
}

export function buildAjiReply({
  command,
  arg = null,
  store,
  interactionStore = null,
  taskStore = null,
  opsStore = null,
  memoryService = null,
  ownerId = 'owner-local',
  now = new Date()
}) {
  const approvalBackend = interactionStore || store;
  switch (command) {
    case 'ping': {
      const wib = new Intl.DateTimeFormat('id-ID', {
        timeZone: 'Asia/Jakarta',
        dateStyle: 'medium',
        timeStyle: 'medium'
      }).format(now);
      return `pong — Anggana Cita aktif (${wib} WIB).`;
    }
    case 'status': {
      const summary = store.getDashboardSummary(ownerId, 'Asia/Jakarta');
      const topTasks = taskStore ? taskStore.getTopTasksSummary(ownerId).topTasks : summary.topTasks;
      const pendingCount = approvalBackend.listApprovals(ownerId, 'pending').length;
      return [
        'Anggana Cita Status:',
        '- API & Poller: aktif (127.0.0.1)',
        `- Tugas prioritas tampil: ${topTasks.length}`,
        `- Pending approval: ${pendingCount}`,
        `- Zona waktu: ${summary.timezone}`
      ].join('\n');
    }
    case 'help':
      return [
        'Perintah Anggana Cita (@aji):',
        '- @aji ping — Cek respons bot',
        '- @aji status — Ringkasan status sistem & tugas',
        '- @aji tasks — Lihat daftar task aktif',
        '- @aji task [judul] — Tambah task baru (low-risk)',
        '- @aji memory — Lihat memori aktif & proposal menunggu review',
        '- @aji remember [info] — Usulkan memori baru (status proposed)',
        '- @aji approve [id] / @aji reject [id] — Setujui atau tolak proposal memori',
        '- @aji forget [info] — Ajukan arsip memori (butuh konfirmasi eksplisit)',
        '- @aji projects — Daftar proyek & memori proyek aktif',
        '- @aji approvals — Daftar approval berisiko yang pending',
        '- @aji approve-action [id] / @aji reject-action [id] — Putuskan approval via engine',
        '- @aji today / @aji agenda — Agenda hari ini & prioritas',
        '- @aji briefing — Ringkasan harian Anggana Cita',
        '- @aji reminders — Daftar pengingat terjadwal',
        '- @aji system — Status kesehatan sistem lokal',
        '- @aji automations — Status workflow otomasi lokal',
        '- @aji help — Daftar perintah'
      ].join('\n');

    case 'tasks': {
      const activeTasks = taskStore
        ? taskStore.listTasks(ownerId, { limit: 10, offset: 0 }).data.filter((t) => t.status !== 'done' && t.status !== 'cancelled')
        : store.listTasks(ownerId).filter((t) => t.status !== 'done' && t.status !== 'cancelled');
      if (activeTasks.length === 0) return 'Belum ada task aktif. Tambah dengan @aji task [judul].';
      const lines = [`Task aktif (${activeTasks.length}):`];
      for (const t of activeTasks.slice(0, 5)) {
        lines.push(`- [${t.id.slice(0, 8)}] (${t.priority}) ${t.title}`);
      }
      return lines.join('\n');
    }

    case 'task': {
      const title = String(arg || '').trim();
      if (!title) return 'Format: @aji task [judul task]';
      const created = taskStore
        ? taskStore.createTask(ownerId, { title, source: 'telegram' }, { actorType: 'user' }).task
        : store.createTask(ownerId, { title });
      if (opsStore && typeof opsStore.enqueueAutomationJob === 'function') {
        opsStore.enqueueAutomationJob({
          ownerId,
          jobType: 'task_deadline_check',
          payload: { taskId: created.id, title: created.title, priority: created.priority, source: 'telegram' },
          idempotencyKey: `task-job:${created.id}`
        });
      }
      return `Task dibuat: [${created.id.slice(0, 8)}] ${created.title} (${created.priority}).`;
    }

    case 'memory': {
      if (!memoryService) return 'Structured Memory belum aktif.';
      const active = memoryService.searchMemory({ ownerId, status: 'active' });
      const proposals = memoryService.listProposals({ ownerId });
      const lines = [`Memori aktif: ${active.length} | Menunggu review (proposed): ${proposals.length}`];
      for (const m of active.slice(0, 5)) {
        lines.push(`- [${m.id.slice(0, 8)}] (${m.category}) ${m.key}: ${m.value}`);
      }
      if (proposals.length > 0) {
        lines.push('Proposal pending:');
        for (const p of proposals.slice(0, 5)) {
          lines.push(`- [${p.id.slice(0, 8)}] (${p.category}) ${p.key}: ${p.value} -> @aji approve ${p.id.slice(0, 8)}`);
        }
      }
      return lines.join('\n');
    }

    case 'remember': {
      if (!memoryService) return 'Structured Memory belum aktif.';
      const parsed = parseRememberInput(arg);
      if (!parsed) {
        return 'Format: @aji remember [informasi] atau @aji remember Category: key = value';
      }
      try {
        const res = memoryService.proposeMemoryCandidate({
          ownerId,
          category: parsed.category,
          key: parsed.key,
          value: parsed.value
        });
        if (res.status === 'needs_clarification') {
          return res.clarificationPrompt;
        }
        const shortId = res.proposal.id.slice(0, 8);
        return (
          `Proposal memori dibuat (belum aktif):\n` +
          `- ID: ${shortId}\n` +
          `- Kategori: ${res.proposal.category}\n` +
          `- ${res.proposal.key}: ${res.proposal.value}\n` +
          `Ketik @aji approve ${shortId} untuk mengaktifkan atau @aji reject ${shortId} untuk menolak.`
        );
      } catch (err) {
        if (err instanceof MemoryValidationError) {
          return `Gagal membuat proposal memori: ${err.message}`;
        }
        throw err;
      }
    }

    case 'approve': {
      if (!memoryService) return 'Structured Memory belum aktif.';
      const proposals = memoryService.listProposals({ ownerId });
      const { match, ambiguous } = findByPrefix(proposals, arg);
      if (ambiguous) return 'ID proposal ambigu, masukkan lebih banyak karakter.';
      if (!match) return 'Proposal memori tidak ditemukan atau sudah diproses.';
      const approved = memoryService.approveMemoryProposal({ ownerId, memoryId: match.id });
      return `Memori [${approved.id.slice(0, 8)}] (${approved.category}) ${approved.key} sekarang ACTIVE.`;
    }

    case 'reject': {
      if (!memoryService) return 'Structured Memory belum aktif.';
      const proposals = memoryService.listProposals({ ownerId });
      const { match, ambiguous } = findByPrefix(proposals, arg);
      if (ambiguous) return 'ID proposal ambigu, masukkan lebih banyak karakter.';
      if (!match) return 'Proposal memori tidak ditemukan.';
      const rejected = memoryService.rejectMemoryProposal({ ownerId, memoryId: match.id });
      return `Proposal [${rejected.id.slice(0, 8)}] ditolak dan diarsipkan.`;
    }

    case 'forget': {
      if (!memoryService) return 'Structured Memory belum aktif.';
      const q = String(arg || '').trim();
      if (!q) return 'Format: @aji forget [kata kunci atau ID memori]';
      const active = memoryService.searchMemory({ ownerId, status: 'active', includeSensitive: true });
      const byPrefix = findByPrefix(active, q);
      const hits = byPrefix.match
        ? [byPrefix.match]
        : memoryService.searchMemory({ ownerId, query: q, status: 'active', includeSensitive: true });

      if (hits.length === 0) return `Tidak ditemukan memori aktif yang cocok dengan "${q}".`;
      if (hits.length > 1) {
        const list = hits.slice(0, 5).map((h) => `- [${h.id.slice(0, 8)}] ${h.key}: ${h.value}`).join('\n');
        return `Ditemukan ${hits.length} memori yang cocok. Pilih ID spesifik dengan @aji confirm forget [id]:\n${list}`;
      }
      const target = hits[0];
      const shortId = target.id.slice(0, 8);
      return (
        `Konfirmasi diperlukan (belum dihapus):\n` +
        `- [${shortId}] (${target.category}) ${target.key}: ${target.value}\n` +
        `Ketik @aji confirm forget ${shortId} untuk mengarsipkan memori ini.`
      );
    }

    case 'confirm': {
      if (!memoryService) return 'Structured Memory belum aktif.';
      const m = String(arg || '').trim().match(/^forget\s+([^\s]+)$/i);
      if (!m) return 'Format konfirmasi: @aji confirm forget [id]';
      const active = memoryService.searchMemory({ ownerId, status: 'active', includeSensitive: true });
      const { match, ambiguous } = findByPrefix(active, m[1]);
      if (ambiguous) return 'ID memori ambigu, masukkan lebih banyak karakter.';
      if (!match) return 'Memori aktif tidak ditemukan.';
      memoryService.archiveMemory({ ownerId, memoryId: match.id });
      return `Memori [${match.id.slice(0, 8)}] (${match.key}) berhasil diarsipkan dan dicatat di audit log.`;
    }

    case 'projects': {
      const dbProjects = taskStore
        ? taskStore.listProjects(ownerId, 'active').data
        : store.listProjects(ownerId, 'active');
      const memProjects = memoryService
        ? memoryService.searchMemory({ ownerId, category: 'Projects', status: 'active' })
        : [];
      if (dbProjects.length === 0 && memProjects.length === 0) {
        return 'Belum ada proyek aktif yang tercatat. Tambah dengan @aji project [nama].';
      }
      const lines = ['Proyek & Memori Proyek Aktif:'];
      for (const p of dbProjects) {
        const prog = p.progress?.hasTasks ? `${p.progress.percentage}% (${p.progress.doneTasks}/${p.progress.totalTasks} task)` : 'belum ada task';
        lines.push(`- [${p.id.slice(0, 8)}] ${p.name} (${p.status} • ${prog})`);
      }
      for (const m of memProjects) lines.push(`- [Memori ${m.id.slice(0, 8)}] ${m.key}: ${m.value}`);
      return lines.join('\n');
    }

    case 'project': {
      const name = String(arg || '').trim();
      if (!name) return 'Format: @aji project [nama proyek]';
      const created = taskStore
        ? taskStore.createProject(ownerId, { name })
        : store.createProject(ownerId, { name });
      return `Proyek dibuat: [${created.id.slice(0, 8)}] ${created.name} (${created.status}).`;
    }

    case 'approvals': {
      const pending = approvalBackend.listApprovals(ownerId, 'pending');
      if (pending.length === 0) return 'Tidak ada approval berisiko yang sedang pending.';
      const lines = [`Pending Approval (${pending.length}):`];
      for (const a of pending.slice(0, 5)) {
        lines.push(`- [${a.id.slice(0, 8)}] (${a.riskLevel}) ${a.actionType}`);
      }
      lines.push('Gunakan @aji approve-action [id] atau @aji reject-action [id].');
      return lines.join('\n');
    }

    case 'approve-action':
    case 'reject-action': {
      const prefix = String(arg || '').trim();
      if (!prefix) return `Format: @aji ${command} [id]`;
      const pending = approvalBackend.listApprovals(ownerId, 'pending');
      const { match, ambiguous } = findByPrefix(pending, prefix);
      if (ambiguous) return 'ID approval ambigu, masukkan lebih banyak karakter.';
      if (!match) return 'Approval pending tidak ditemukan (mungkin sudah diputuskan atau kedaluwarsa).';
      const decision = command === 'approve-action' ? 'approve' : 'reject';
      try {
        const { result } = approvalBackend.decideApproval({
          ownerId,
          approvalId: match.id,
          decision,
          idempotencyKey: `tg-cmd-${match.id}-${decision}-${Date.now()}`,
          actorType: 'telegram'
        });
        return `Approval [${match.id.slice(0, 8)}] (${match.actionType}) -> ${result.status}.`;
      } catch (err) {
        return `Gagal memproses approval: ${err.message}`;
      }
    }

    case 'today':
    case 'agenda': {
      const { wibDate, startUtc, endUtc } = getWibDateBounds(now);
      const events = opsStore ? opsStore.listCalendarEvents(ownerId, { from: startUtc, to: endUtc }) : [];
      const briefing = buildDailyBriefing({ ownerId, taskStore, opsStore, interactionStore, store, now });
      const lines = [`Agenda & Fokus (${wibDate} WIB):`];
      if (events.length === 0) {
        lines.push('- Agenda kalender: kosong');
      } else {
        for (const ev of events.slice(0, 5)) {
          const jam = new Intl.DateTimeFormat('id-ID', { timeZone: 'Asia/Jakarta', hour: '2-digit', minute: '2-digit' }).format(new Date(ev.startAt));
          lines.push(`- ${jam} WIB: ${ev.title}`);
        }
      }
      lines.push(`- Prioritas task: ${briefing.topPriorities.length}, Overdue: ${briefing.overdueTasks.length}`);
      return lines.join('\n');
    }

    case 'briefing': {
      const b = buildDailyBriefing({ ownerId, taskStore, opsStore, interactionStore, store, now });
      const lines = [
        `Daily Briefing (${b.date} WIB):`,
        `- Agenda hari ini: ${b.agendaToday.length}`,
        `- Prioritas utama: ${b.topPriorities.length}`,
        `- Overdue: ${b.overdueTasks.length}`,
        `- Milestone aktif: ${b.projectMilestones.length}`,
        `- Pending approval: ${b.pendingApprovals}`
      ];
      if (b.topPriorities.length > 0) {
        lines.push('Fokus:');
        for (const t of b.topPriorities) lines.push(`- (${t.priority}) ${t.title}`);
      }
      return lines.join('\n');
    }

    case 'reminders': {
      if (!opsStore) return 'Reminder Engine belum aktif.';
      const scheduled = opsStore.listReminders(ownerId).filter((r) => ['scheduled', 'snoozed'].includes(r.status));
      if (scheduled.length === 0) return 'Tidak ada pengingat yang terjadwal.';
      const lines = [`Pengingat aktif (${scheduled.length}):`];
      for (const r of scheduled.slice(0, 5)) {
        const wib = new Intl.DateTimeFormat('id-ID', { timeZone: 'Asia/Jakarta', dateStyle: 'short', timeStyle: 'short' }).format(new Date(r.remindAt));
        lines.push(`- [${r.id.slice(0, 8)}] ${r.title} (${wib} WIB • ${r.status})`);
      }
      return lines.join('\n');
    }

    case 'system': {
      const hb = opsStore ? opsStore.getSystemRecord('last_heartbeat') : null;
      const bkp = opsStore ? opsStore.getSystemRecord('last_backup') : null;
      return [
        'System Monitor Ringkas:',
        '- Backend API: healthy (127.0.0.1)',
        `- Heartbeat terakhir: ${hb?.timestamp || 'belum tercatat'}`,
        `- Backup terakhir: ${bkp?.timestamp || 'belum tercatat'}`,
        '- Detail lengkap tersedia di halaman System Monitor.'
      ].join('\n');
    }

    case 'automations': {
      if (!opsStore) return 'Automation Hub belum aktif.';
      const wfs = opsStore.listWorkflows(ownerId);
      if (wfs.length === 0) return 'Belum ada workflow terdaftar di Automation Hub.';
      const lines = [`Automation Hub (${wfs.length} workflow):`];
      for (const w of wfs.slice(0, 5)) {
        const last = w.lastExecution ? w.lastExecution.status : 'belum pernah jalan';
        lines.push(`- ${w.name} (${w.enabled ? 'aktif' : 'nonaktif'}, risk: ${w.riskLevel}, terakhir: ${last})`);
      }
      return lines.join('\n');
    }

    default:
      return `Perintah tidak dikenal: "${command}". Ketik @aji help untuk melihat daftar perintah.`;
  }
}
