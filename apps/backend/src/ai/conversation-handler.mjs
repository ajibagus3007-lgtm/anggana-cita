import { parseAjiCommand, buildAjiReply } from '../telegram/command-handler.mjs';
import { ANGGANA_SYSTEM_PROMPT } from './system-prompt.mjs';
import { sanitizeProviderError } from './provider-adapter.mjs';

/**
 * Routes verified, whitelisted Telegram updates and Web Assistant chats:
 * 1. Deterministic @aji commands (ping, status, help, memory, approvals, etc.) -> no AI cost.
 * 2. Free-form text -> AI Brain MVP (text-only, bounded context, safe fallback).
 */
export async function processInboundMessage({
  text,
  ownerId,
  chatId,
  conversationId = null,
  store,
  interactionStore = null,
  taskStore = null,
  opsStore = null,
  contextManager,
  aiProvider
}) {
  const activeStore = interactionStore || store;
  const parsed = parseAjiCommand(text);
  if (parsed.isAjiCommand) {
    const replyText = buildAjiReply({
      command: parsed.command,
      arg: parsed.arg,
      store,
      interactionStore,
      taskStore,
      opsStore,
      memoryService: contextManager?.memoryService || null,
      ownerId
    });
    let resolvedConvId = null;
    if (conversationId || String(chatId).startsWith('web:')) {
      let session = conversationId && typeof activeStore.getConversation === 'function'
        ? activeStore.getConversation(ownerId, conversationId)
        : null;
      if (!session && contextManager) {
        session = contextManager.getOrCreateSession({ ownerId, chatId });
      }
      if (session && contextManager) {
        contextManager.appendTurn({ ownerId, conversationId: session.id, role: 'user', content: text.trim() });
        contextManager.appendTurn({
          ownerId,
          conversationId: session.id,
          role: 'assistant',
          content: replyText,
          metadata: { mode: 'deterministic', command: parsed.command }
        });
        resolvedConvId = session.id;
      }
    }
    return {
      handled: true,
      mode: 'deterministic',
      command: parsed.command,
      conversationId: resolvedConvId,
      replyText
    };
  }

  if (typeof text !== 'string' || text.trim().length === 0) {
    return { handled: false, mode: 'ignored', command: null, replyText: null };
  }

  if (!aiProvider || !aiProvider.configured) {
    return {
      handled: true,
      mode: 'ai_unavailable',
      command: 'chat',
      replyText:
        'Pesan diterima, tapi AI Brain belum aktif (API key provider & persetujuan biaya belum dikonfigurasi). ' +
        'Kamu tetap bisa pakai @aji ping, @aji status, atau @aji help.'
    };
  }

  let session = null;
  if (conversationId && typeof activeStore.getConversation === 'function') {
    session = activeStore.getConversation(ownerId, conversationId);
  }
  if (!session) {
    session = contextManager.getOrCreateSession({ ownerId, chatId });
  }
  contextManager.appendTurn({
    ownerId,
    conversationId: session.id,
    role: 'user',
    content: text.trim()
  });

  const { messages, eligibleMemories } = contextManager.buildModelContext({
    ownerId,
    conversationId: session.id,
    queryText: text
  });

  const formatMem = (m) => (m.key ? `[${m.category}] ${m.key}: ${m.value}` : `${m.title}: ${m.content}`);
  const systemPrompt = eligibleMemories.length > 0
    ? `${ANGGANA_SYSTEM_PROMPT}\n\nKonteks memori relevan (non-sensitif):\n${eligibleMemories.map((m) => `- ${formatMem(m)}`).join('\n')}`
    : ANGGANA_SYSTEM_PROMPT;

  const opName = chatId === 'web-home' || String(chatId).startsWith('web:') ? 'web_chat' : 'telegram_chat';
  try {
    const aiRes = await aiProvider.generateReply({ systemPrompt, messages });
    contextManager.appendTurn({
      ownerId,
      conversationId: session.id,
      role: 'assistant',
      content: aiRes.text,
      metadata: { provider: aiRes.provider, model: aiRes.model }
    });
    store.recordAiUsage({
      ownerId,
      provider: aiRes.provider,
      model: aiRes.model,
      operation: opName,
      inputTokens: aiRes.inputTokens ?? null,
      outputTokens: aiRes.outputTokens ?? null,
      latencyMs: aiRes.latencyMs ?? null,
      outcome: 'ok'
    });
    return {
      handled: true,
      mode: 'ai',
      command: 'chat',
      conversationId: session.id,
      provider: aiRes.provider ?? null,
      model: aiRes.model ?? null,
      contextSummary: {
        memoryCount: eligibleMemories.length,
        historyMessages: messages.length
      },
      replyText: aiRes.text
    };
  } catch (err) {
    const safeErr = sanitizeProviderError(err?.message);
    store.recordAiUsage({
      ownerId,
      provider: aiProvider.name || 'unknown',
      model: aiProvider.model || null,
      operation: opName,
      outcome: 'error'
    });
    return {
      handled: true,
      mode: 'ai_error',
      command: 'chat',
      conversationId: session.id,
      contextSummary: {
        memoryCount: eligibleMemories.length,
        historyMessages: messages.length
      },
      error: safeErr,
      replyText: 'Maaf, AI Brain sedang mengalami gangguan saat memproses pesanmu. Coba lagi sebentar ya.'
    };
  }
}
