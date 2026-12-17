import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseKnowledgePack, buildImportPreview } from '../../../script/import-initial-profile.mjs';
import { createMemoryStore } from '../src/store/memory-store.mjs';
import { createApiServer } from '../src/server.mjs';

test('Template remains empty and initial-profile.json parses confirmed records cleanly', () => {
  const tpl = JSON.parse(readFileSync(resolve('docs/knowledge-pack/initial-profile.template.json'), 'utf8'));
  const pack = JSON.parse(readFileSync(resolve('docs/knowledge-pack/initial-profile.json'), 'utf8'));

  assert.equal(parseKnowledgePack(tpl).length, 0);
  const items = parseKnowledgePack(pack);
  assert.equal(items.length, 19);
  const preview = buildImportPreview(items);
  assert.equal(preview.guaranteedStatus, 'proposed');
  assert.equal(preview.aiEligibleCount, 19);
});

test('parseKnowledgePack and buildImportPreview enforce sensitivity AI gating and proposed status', async () => {
  const samplePack = {
    categories: {
      Personal: [{ key: 'tz', value: 'Asia/Jakarta', source: 'manual', sensitivity: 'normal', aiEligible: true }],
      Professional: [{ key: 'role', value: 'Creator', source: 'manual', sensitivity: 'normal' }],
      Projects: [{ key: 'proj1', value: 'Kibulogi', source: 'import', sensitivity: 'normal' }],
      Preferences: [{ key: 'style', value: 'Ringkas', source: 'manual', sensitivity: 'normal' }],
      Decisions: [{ key: 'db', value: 'SQLite lokal dulu', source: 'manual', sensitivity: 'normal' }],
      Goals: [{ key: 'privat_goal', value: 'Target finansial privat', source: 'manual', sensitivity: 'restricted', aiEligible: true }]
    }
  };

  const items = parseKnowledgePack(samplePack);
  assert.equal(items.length, 6);
  const preview = buildImportPreview(items);
  assert.equal(preview.totalRecords, 6);
  assert.equal(preview.guaranteedStatus, 'proposed');
  assert.equal(preview.aiEligibleCount, 5);
  assert.equal(preview.aiExcludedCount, 1);

  const store = createMemoryStore();
  const server = createApiServer({ store, serviceToken: 'svc-kp' });
  await new Promise((resolveListen) => server.listen(0, '127.0.0.1', resolveListen));
  const { port } = server.address();
  const headers = { Authorization: 'Bearer dev-user:owner-kp', 'Content-Type': 'application/json' };

  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/v1/memories/bootstrap`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ items })
    });
    assert.equal(res.status, 201);
    const body = await res.json();
    assert.equal(body.data.every((r) => r.status === 'proposed'), true);
    assert.equal(body.data.find((r) => r.key === 'privat_goal').ai_eligible, false);
  } finally {
    await new Promise((resolveClose) => server.close(resolveClose));
  }
});
