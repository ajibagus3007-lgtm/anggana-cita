import { randomUUID } from 'node:crypto';

export const MEMORY_CATEGORIES = [
  'Personal',
  'Professional',
  'Projects',
  'Preferences',
  'Decisions',
  'Goals'
];

export const MEMORY_SENSITIVITIES = ['normal', 'private', 'restricted'];
export const MEMORY_STATUSES = ['active', 'proposed', 'archived', 'deleted'];

const SECRET_PATTERN = /(sk-[A-Za-z0-9_-]{8,}|AIza[0-9A-Za-z_-]{10,}|AQ\.[0-9A-Za-z._-]{10,}|Bearer\s+[A-Za-z0-9._-]{10,}|[0-9]{8,}:[A-Za-z0-9_-]{20,}|-----BEGIN [A-Z ]+PRIVATE KEY-----)/i;

export class MemoryValidationError extends Error {
  constructor(message) {
    super(message);
    this.statusCode = 422;
  }
}

export function assertNoSecretsInMemory(key, value) {
  if (SECRET_PATTERN.test(String(key)) || SECRET_PATTERN.test(String(value))) {
    throw new MemoryValidationError('Secrets, tokens, or private keys cannot be stored in memory.');
  }
}

/**
 * Structured Memory service with owner isolation, secret guard,
 * sensitivity-based AI gating, proposal workflow, and audit logging.
 */
export class StructuredMemoryService {
  constructor({ store }) {
    this.store = store;
  }

  _validateCategory(category) {
    if (!MEMORY_CATEGORIES.includes(category)) {
      throw new MemoryValidationError(`Invalid category '${category}'. Must be one of: ${MEMORY_CATEGORIES.join(', ')}`);
    }
  }

  _validateSensitivity(sensitivity) {
    if (!MEMORY_SENSITIVITIES.includes(sensitivity)) {
      throw new MemoryValidationError(`Invalid sensitivity '${sensitivity}'.`);
    }
  }

  createMemory({
    ownerId,
    category,
    key,
    value,
    source = 'manual',
    sensitivity = 'normal',
    aiEligible = true,
    status = 'active'
  }) {
    if (!ownerId) throw new MemoryValidationError('ownerId is required.');
    this._validateCategory(category);
    this._validateSensitivity(sensitivity);
    if (!key || typeof key !== 'string') throw new MemoryValidationError('key is required.');
    if (value === undefined || value === null || String(value).trim() === '') {
      throw new MemoryValidationError('value is required.');
    }
    if (!['active', 'proposed'].includes(status)) {
      throw new MemoryValidationError('Initial status must be active or proposed.');
    }

    assertNoSecretsInMemory(key, value);

    // Sensitive memories are NEVER eligible for AI context by default
    const effectiveAiEligible = sensitivity === 'normal' ? Boolean(aiEligible) : false;
    const now = new Date().toISOString();

    const record = {
      id: randomUUID(),
      owner_id: ownerId,
      category,
      key: key.trim(),
      value: String(value).trim(),
      source,
      created_at: now,
      updated_at: now,
      sensitivity,
      ai_eligible: effectiveAiEligible,
      status
    };

    this.store.saveStructuredMemory(record);
    this.store.recordAudit({
      ownerId,
      actorType: source === 'assistant_proposal' ? 'assistant' : 'user',
      actionType: 'memory.create',
      entityType: 'memory',
      entityId: record.id,
      outcome: 'ok',
      details: { category: record.category, key: record.key, status: record.status, sensitivity: record.sensitivity }
    });
    return record;
  }

  readMemory({ ownerId, memoryId }) {
    const rec = this.store.getStructuredMemory(memoryId);
    if (!rec || rec.owner_id !== ownerId || rec.status === 'deleted') return null;
    return rec;
  }

  updateMemory({ ownerId, memoryId, patch }) {
    const existing = this.readMemory({ ownerId, memoryId });
    if (!existing) return null;

    const nextCategory = patch.category ?? existing.category;
    const nextSensitivity = patch.sensitivity ?? existing.sensitivity;
    const nextKey = patch.key !== undefined ? String(patch.key).trim() : existing.key;
    const nextValue = patch.value !== undefined ? String(patch.value).trim() : existing.value;

    this._validateCategory(nextCategory);
    this._validateSensitivity(nextSensitivity);
    assertNoSecretsInMemory(nextKey, nextValue);

    const requestedAi = patch.ai_eligible !== undefined ? Boolean(patch.ai_eligible) : existing.ai_eligible;
    const effectiveAiEligible = nextSensitivity === 'normal' ? requestedAi : false;

    const updated = {
      ...existing,
      category: nextCategory,
      key: nextKey,
      value: nextValue,
      sensitivity: nextSensitivity,
      ai_eligible: effectiveAiEligible,
      status: patch.status ?? existing.status,
      updated_at: new Date().toISOString()
    };

    this.store.saveStructuredMemory(updated);
    this.store.recordAudit({
      ownerId,
      actorType: 'user',
      actionType: 'memory.update',
      entityType: 'memory',
      entityId: updated.id,
      outcome: 'ok',
      details: { category: updated.category, key: updated.key, status: updated.status }
    });
    return updated;
  }

  archiveMemory({ ownerId, memoryId }) {
    const updated = this.updateMemory({ ownerId, memoryId, patch: { status: 'archived', ai_eligible: false } });
    if (updated) {
      this.store.recordAudit({
        ownerId,
        actorType: 'user',
        actionType: 'memory.archive',
        entityType: 'memory',
        entityId: memoryId,
        outcome: 'ok'
      });
    }
    return updated;
  }

  deleteMemory({ ownerId, memoryId }) {
    const existing = this.readMemory({ ownerId, memoryId });
    if (!existing) return false;
    const deleted = { ...existing, status: 'deleted', ai_eligible: false, updated_at: new Date().toISOString() };
    this.store.saveStructuredMemory(deleted);
    this.store.recordAudit({
      ownerId,
      actorType: 'user',
      actionType: 'memory.delete',
      entityType: 'memory',
      entityId: memoryId,
      outcome: 'ok'
    });
    return true;
  }

  searchMemory({ ownerId, query = '', category = null, status = 'active', includeSensitive = false } = {}) {
    const q = String(query || '').trim().toLowerCase();
    return this.store.listStructuredMemories(ownerId).filter((m) => {
      if (m.status === 'deleted') return false;
      if (status && status !== 'all' && m.status !== status) return false;
      if (category && m.category !== category) return false;
      if (!includeSensitive && m.sensitivity !== 'normal') return false;
      if (!q) return true;
      return (
        m.key.toLowerCase().includes(q) ||
        m.value.toLowerCase().includes(q) ||
        m.category.toLowerCase().includes(q)
      );
    });
  }

  /**
   * Proposes a candidate memory without auto-activating it.
   * Ambiguous information must request clarification instead of saving.
   */
  proposeMemoryCandidate({
    ownerId,
    category,
    key,
    value,
    sensitivity = 'normal',
    ambiguous = false,
    clarificationPrompt = null
  }) {
    if (ambiguous) {
      return {
        status: 'needs_clarification',
        clarificationPrompt: clarificationPrompt || `Informasi untuk '${key}' masih ambigu. Bisa perjelas maksudnya?`
      };
    }
    const proposal = this.createMemory({
      ownerId,
      category,
      key,
      value,
      source: 'assistant_proposal',
      sensitivity,
      aiEligible: sensitivity === 'normal',
      status: 'proposed'
    });
    return { status: 'proposed', proposal };
  }

  approveMemoryProposal({ ownerId, memoryId }) {
    const existing = this.readMemory({ ownerId, memoryId });
    if (!existing || existing.status !== 'proposed') return null;
    const approved = this.updateMemory({ ownerId, memoryId, patch: { status: 'active' } });
    if (approved) {
      this.store.recordAudit({
        ownerId,
        actorType: 'user',
        actionType: 'memory.approve',
        entityType: 'memory',
        entityId: memoryId,
        outcome: 'ok'
      });
    }
    return approved;
  }

  rejectMemoryProposal({ ownerId, memoryId }) {
    const existing = this.readMemory({ ownerId, memoryId });
    if (!existing || existing.status !== 'proposed') return null;
    const rejected = this.updateMemory({ ownerId, memoryId, patch: { status: 'archived', ai_eligible: false } });
    if (rejected) {
      this.store.recordAudit({
        ownerId,
        actorType: 'user',
        actionType: 'memory.reject',
        entityType: 'memory',
        entityId: memoryId,
        outcome: 'ok'
      });
    }
    return rejected;
  }

  listProposals({ ownerId }) {
    return this.searchMemory({ ownerId, status: 'proposed', includeSensitive: true });
  }

  /**
   * Bulk imports initial profile candidates strictly as 'proposed' (never directly 'active').
   */
  bulkProposeMemories({ ownerId, items = [] }) {
    if (!Array.isArray(items) || items.length === 0) {
      throw new MemoryValidationError('items must be a non-empty array.');
    }
    const created = [];
    for (const item of items) {
      const rec = this.createMemory({
        ownerId,
        category: item.category,
        key: item.key,
        value: item.value,
        source: item.source || 'import',
        sensitivity: item.sensitivity || 'normal',
        aiEligible: item.aiEligible !== undefined ? Boolean(item.aiEligible) : true,
        status: 'proposed'
      });
      created.push(rec);
    }
    this.store.recordAudit({
      ownerId,
      actorType: 'user',
      actionType: 'memory.bulk_propose',
      entityType: 'memory',
      outcome: 'ok',
      details: { count: created.length }
    });
    return created;
  }

  /**
   * Retrieves top-K relevant, active, normal-sensitivity, AI-eligible memories
   * for the current conversation turn to avoid wasting tokens.
   */
  retrieveRelevantForAi({ ownerId, queryText = '', limit = 3, maxChars = 800 } = {}) {
    const candidates = this.store.listStructuredMemories(ownerId).filter(
      (m) => m.status === 'active' && m.sensitivity === 'normal' && m.ai_eligible === true
    );
    if (candidates.length === 0) return [];

    const tokens = String(queryText || '')
      .toLowerCase()
      .split(/[^a-z0-9_]+/)
      .filter((t) => t.length >= 3);

    const scored = candidates.map((m) => {
      const hay = `${m.category} ${m.key} ${m.value}`.toLowerCase();
      let score = 0;
      for (const tok of tokens) {
        if (hay.includes(tok)) score += 1;
      }
      return { memory: m, score };
    });

    scored.sort((a, b) => b.score - a.score || b.memory.updated_at.localeCompare(a.memory.updated_at));

    const selected = [];
    let chars = 0;
    for (const item of scored) {
      if (selected.length >= limit) break;
      const lineLen = item.memory.key.length + item.memory.value.length + 16;
      if (chars + lineLen > maxChars && selected.length > 0) break;
      // If query has tokens, prefer matching memories; if none match, still allow up to 1 general preference/goal
      if (tokens.length > 0 && item.score === 0 && selected.length > 0) continue;
      selected.push(item.memory);
      chars += lineLen;
    }
    return selected;
  }
}
