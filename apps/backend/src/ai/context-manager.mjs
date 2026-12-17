/**
 * Manages per-chat conversation history with bounded window size
 * and read-only, AI-eligible structured memory hooks.
 * Never includes Family Compass private records or secrets.
 */
export class ContextManager {
  constructor({ store, memoryService = null, maxMessages = 12, maxTotalChars = 6000 } = {}) {
    this.store = store;
    this.memoryService = memoryService;
    this.maxMessages = maxMessages;
    this.maxTotalChars = maxTotalChars;
  }

  getOrCreateSession({ ownerId, chatId }) {
    return this.store.getOrCreateConversation({ ownerId, chatId, agentKey: 'anggana' });
  }

  appendTurn({ ownerId, conversationId, role, content, metadata = {} }) {
    return this.store.appendMessage({ ownerId, conversationId, role, content, agentKey: 'anggana', metadata });
  }

  /**
   * Builds a bounded message array + optional AI-eligible structured memory summary.
   */
  buildModelContext({ ownerId, conversationId, queryText = '' }) {
    const rawMessages = this.store.listMessages(conversationId, this.maxMessages * 2)
      .filter((m) => m.role === 'user' || m.role === 'assistant');

    const selected = [];
    let totalChars = 0;
    for (let i = rawMessages.length - 1; i >= 0; i--) {
      const msg = rawMessages[i];
      if (selected.length >= this.maxMessages) break;
      if (totalChars + msg.content.length > this.maxTotalChars && selected.length > 0) break;
      selected.unshift({ role: msg.role, content: msg.content });
      totalChars += msg.content.length;
    }

    // Structured memory hook (only active, normal-sensitivity, ai_eligible=true, never Family Compass)
    const eligibleMemories = this.memoryService
      ? this.memoryService.retrieveRelevantForAi({ ownerId, queryText, limit: 3, maxChars: 800 })
      : this.store.listAiEligibleMemories(ownerId, 5);
    return {
      messages: selected,
      eligibleMemories
    };
  }
}
