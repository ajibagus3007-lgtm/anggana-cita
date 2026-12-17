import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { mkdtempSync, rmSync } from 'node:fs';
import { createMemoryStore } from '../src/store/memory-store.mjs';
import {
  StructuredMemoryService,
  MEMORY_CATEGORIES,
  MemoryValidationError
} from '../src/memory/memory-service.mjs';
import { SqliteMemoryAdapter } from '../src/memory/sqlite-memory-adapter.mjs';
import { ContextManager } from '../src/ai/context-manager.mjs';

test('StructuredMemoryService enforces categories, CRUD, archive, delete, search, and audit logs', () => {
  const store = createMemoryStore();
  const svc = new StructuredMemoryService({ store });
  const ownerId = 'owner-1';

  for (const cat of MEMORY_CATEGORIES) {
    const rec = svc.createMemory({
      ownerId,
      category: cat,
      key: `sample_${cat.toLowerCase()}`,
      value: `Nilai untuk ${cat}`
    });
    assert.equal(rec.owner_id, ownerId);
    assert.equal(rec.category, cat);
    assert.equal(rec.status, 'active');
    assert.ok(rec.id && rec.created_at && rec.updated_at);
  }

  const hits = svc.searchMemory({ ownerId, query: 'Projects', category: 'Projects' });
  assert.equal(hits.length, 1);

  const updated = svc.updateMemory({ ownerId, memoryId: hits[0].id, patch: { value: 'Kibulogi YouTube Pilot' } });
  assert.equal(updated.value, 'Kibulogi YouTube Pilot');

  const archived = svc.archiveMemory({ ownerId, memoryId: hits[0].id });
  assert.equal(archived.status, 'archived');
  assert.equal(archived.ai_eligible, false);

  assert.equal(svc.deleteMemory({ ownerId, memoryId: hits[0].id }), true);
  assert.equal(svc.readMemory({ ownerId, memoryId: hits[0].id }), null);

  const audits = store.listAuditLogs(ownerId);
  assert.ok(audits.some((a) => a.actionType === 'memory.create'));
  assert.ok(audits.some((a) => a.actionType === 'memory.update'));
  assert.ok(audits.some((a) => a.actionType === 'memory.archive'));
  assert.ok(audits.some((a) => a.actionType === 'memory.delete'));
});

test('StructuredMemoryService enforces owner isolation, secret guard, and sensitive AI exclusion', () => {
  const store = createMemoryStore();
  const svc = new StructuredMemoryService({ store });

  assert.throws(
    () => svc.createMemory({ ownerId: 'owner-1', category: 'Personal', key: 'api_key', value: 'AQ.AbCdEfGhIjKlMnOpQrStUv' }),
    MemoryValidationError
  );

  const priv = svc.createMemory({
    ownerId: 'owner-1',
    category: 'Personal',
    key: 'catatan_sensitif',
    value: 'Informasi privat',
    sensitivity: 'restricted',
    aiEligible: true // must be forced false
  });
  assert.equal(priv.ai_eligible, false);

  // Owner 2 cannot read or mutate Owner 1 memory
  assert.equal(svc.readMemory({ ownerId: 'owner-2', memoryId: priv.id }), null);
  assert.equal(svc.updateMemory({ ownerId: 'owner-2', memoryId: priv.id, patch: { value: 'hacked' } }), null);
  assert.equal(svc.searchMemory({ ownerId: 'owner-2', includeSensitive: true }).length, 0);

  // Restricted memory never enters AI retrieval
  assert.equal(svc.retrieveRelevantForAi({ ownerId: 'owner-1', queryText: 'privat' }).length, 0);
});

test('Memory proposal requires clarification when ambiguous and approval before AI retrieval', () => {
  const store = createMemoryStore();
  const svc = new StructuredMemoryService({ store });
  const ownerId = 'owner-1';

  const amb = svc.proposeMemoryCandidate({
    ownerId,
    category: 'Preferences',
    key: 'jadwal_upload',
    value: 'pagi',
    ambiguous: true
  });
  assert.equal(amb.status, 'needs_clarification');

  const prop = svc.proposeMemoryCandidate({
    ownerId,
    category: 'Goals',
    key: 'target_mingguan',
    value: '2 long-form + 36 short Kibulogi'
  });
  assert.equal(prop.status, 'proposed');
  // Proposed memory must NOT enter AI context before approval
  assert.equal(svc.retrieveRelevantForAi({ ownerId, queryText: 'Kibulogi' }).length, 0);

  const approved = svc.approveMemoryProposal({ ownerId, memoryId: prop.proposal.id });
  assert.equal(approved.status, 'active');

  const cm = new ContextManager({ store, memoryService: svc });
  const conv = cm.getOrCreateSession({ ownerId, chatId: 123 });
  const ctx = cm.buildModelContext({ ownerId, conversationId: conv.id, queryText: 'target Kibulogi' });
  assert.equal(ctx.eligibleMemories.length, 1);
  assert.equal(ctx.eligibleMemories[0].key, 'target_mingguan');
});

test('SqliteMemoryAdapter persists structured memories across restarts', () => {
  const dir = mkdtempSync(join(tmpdir(), 'anggana-mem-'));
  const dbPath = join(dir, 'memory.sqlite');
  try {
    const adapter1 = new SqliteMemoryAdapter(dbPath);
    const svc1 = new StructuredMemoryService({ store: adapter1 });
    const created = svc1.createMemory({
      ownerId: 'owner-1',
      category: 'Decisions',
      key: 'ai_provider',
      value: 'Hybrid Gemini free tier + OpenAI fallback Rp40k'
    });
    adapter1.close();

    // Simulate backend restart by opening a fresh adapter on the same SQLite file
    const adapter2 = new SqliteMemoryAdapter(dbPath);
    const svc2 = new StructuredMemoryService({ store: adapter2 });
    const loaded = svc2.readMemory({ ownerId: 'owner-1', memoryId: created.id });
    assert.equal(loaded.value, 'Hybrid Gemini free tier + OpenAI fallback Rp40k');
    adapter2.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
