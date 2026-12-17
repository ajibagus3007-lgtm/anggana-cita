/**
 * Processes due reminders from SQLite safely with deduplication across restarts,
 * bounded retry attempts, and optional daily/weekly recurrence scheduling.
 */
function computeNextRecurrenceIso(currentIso, recurrence) {
  const d = new Date(currentIso);
  if (recurrence === 'daily') {
    d.setUTCDate(d.getUTCDate() + 1);
    return d.toISOString();
  }
  if (recurrence === 'weekly') {
    d.setUTCDate(d.getUTCDate() + 7);
    return d.toISOString();
  }
  return null;
}

export async function processDueReminders({
  opsStore,
  sendTelegramReply,
  telegramBotToken,
  resolveChatId = (ownerId) => {
    const m = String(ownerId || '').match(/^tg:(\d+)$/);
    return m ? Number(m[1]) : null;
  },
  now = new Date()
}) {
  if (!opsStore) return { processed: 0, sent: 0, failed: 0 };
  const due = opsStore.listDueReminders(now.toISOString());
  let sent = 0;
  let failed = 0;

  for (const rem of due) {
    if (rem.status === 'sent' || rem.status === 'dismissed') continue;
    if (rem.attemptCount >= rem.maxAttempts) continue;

    const chatId = resolveChatId(rem.ownerId);
    if (!Number.isInteger(chatId)) {
      opsStore.markReminderAttemptFailed(rem.ownerId, rem.id, 'No verified Telegram chat_id for owner.');
      failed += 1;
      continue;
    }

    const wibTime = new Intl.DateTimeFormat('id-ID', {
      timeZone: 'Asia/Jakarta',
      dateStyle: 'medium',
      timeStyle: 'short'
    }).format(new Date(rem.remindAt));

    const text = rem.message
      ? `Pengingat: ${rem.title} (${wibTime} WIB)\n${rem.message}`
      : `Pengingat: ${rem.title} (${wibTime} WIB)`;

    const sendRes = await sendTelegramReply({
      botToken: telegramBotToken,
      chatId,
      text
    });

    if (sendRes.ok) {
      opsStore.markReminderSent(rem.ownerId, rem.id, now.toISOString());
      sent += 1;

      if (rem.recurrence === 'daily' || rem.recurrence === 'weekly') {
        const nextIso = computeNextRecurrenceIso(rem.remindAt, rem.recurrence);
        if (nextIso) {
          opsStore.createReminder(rem.ownerId, {
            targetType: rem.targetType,
            targetId: rem.targetId,
            title: rem.title,
            message: rem.message,
            remindAt: nextIso,
            recurrence: rem.recurrence,
            dedupKey: `${rem.targetType}:${rem.targetId || rem.title.toLowerCase()}:${nextIso}`
          });
        }
      }
    } else {
      opsStore.markReminderAttemptFailed(rem.ownerId, rem.id, sendRes.error || 'Telegram sendMessage failed');
      failed += 1;
    }
  }

  return { processed: due.length, sent, failed };
}
