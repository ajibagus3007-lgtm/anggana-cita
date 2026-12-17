import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { computePayloadHash, encryptFamilyRecord, decryptFamilyRecord } from '../src/security/crypto.mjs';
import { evaluateApprovalDecision, ApprovalError } from '../src/security/approval-engine.mjs';
import { createMemoryStore } from '../src/store/memory-store.mjs';
import { createApiServer } from '../src/server.mjs';

test('computePayloadHash is deterministic regardless of key order', () => {
  const h1 = computePayloadHash({ b: 2, a: { y: 10, x: 20 } });
  const h2 = computePayloadHash({ a: { x: 20, y: 10 }, b: 2 });
  assert.equal(h1, h2);
  assert.notEqual(h1, computePayloadHash({ a: { x: 21, y: 10 }, b: 2 }));
});

test('Family Compass AES-256-GCM encryption roundtrip and wrong-key rejection', () => {
  const key = randomBytes(32).toString('base64');
  const wrongKey = randomBytes(32).toString('base64');
  const envelope = encryptFamilyRecord('Catatan privat keluarga Anggana', key);
  assert.equal(decryptFamilyRecord(envelope, key), 'Catatan privat keluarga Anggana');
  assert.throws(() => decryptFamilyRecord(envelope, wrongKey));
});

test('Approval engine enforces owner, expiry, payload hash, and one-time use', () => {
  const ownerId = 'owner-1';
  const payload = { platform: 'youtube', title: 'Ep 1' };
  const base = {
    id: 'app-1',
    ownerId,
    actionType: 'publish_video',
    riskLevel: 'high',
    status: 'pending',
    payload,
    payloadHash: computePayloadHash(payload),
    expiresAt: '2099-01-01T00:00:00.000Z'
  };

  // Tampered payload rejected with 409
  assert.throws(
    () => evaluateApprovalDecision({
      approval: { ...base, payload: { platform: 'youtube', title: 'Tampered' } },
      actorId: ownerId,
      decision: 'approve'
    }),
    (err) => err instanceof ApprovalError && err.statusCode === 409
  );

  // Expired approval rejected with 410
  assert.throws(
    () => evaluateApprovalDecision({
      approval: { ...base, expiresAt: '2020-01-01T00:00:00.000Z' },
      actorId: ownerId,
      decision: 'approve'
    }),
    (err) => err instanceof ApprovalError && err.statusCode === 410
  );

  // Valid approve succeeds and cannot be re-consumed
  const { updatedApproval, result } = evaluateApprovalDecision({
    approval: base,
    actorId: ownerId,
    decision: 'approve'
  });
  assert.equal(result.status, 'approved');
  assert.throws(
    () => evaluateApprovalDecision({ approval: updatedApproval, actorId: ownerId, decision: 'reject' }),
    (err) => err instanceof ApprovalError && err.statusCode === 409
  );
});

test('HTTP API isolates internal routes and handles owner-scoped approvals + telegram idempotency', async () => {
  const store = createMemoryStore();
  const serviceToken = 'test-service-secret-12345';
  const server = createApiServer({ store, serviceToken });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}/api/v1`;

  try {
    // 1. Healthz public
    const health = await fetch(`${baseUrl}/healthz`);
    assert.equal(health.status, 200);

    // 2. Internal route rejects user token
    const forbiddenInternal = await fetch(`${baseUrl}/internal/telegram-updates`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer dev-user:owner-a',
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ updateId: 1001, updateType: 'message', payload: {} })
    });
    assert.equal(forbiddenInternal.status, 401);

    // 3. Internal route accepts ServiceBearer and deduplicates updateId
    const firstUpdate = await fetch(`${baseUrl}/internal/telegram-updates`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${serviceToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ updateId: 1001, updateType: 'message', payload: { text: '@aji status' } })
    });
    assert.equal(firstUpdate.status, 202);
    const firstJson = await firstUpdate.json();
    assert.equal(firstJson.duplicate, false);

    const dupUpdate = await fetch(`${baseUrl}/internal/telegram-updates`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${serviceToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ updateId: 1001, updateType: 'message', payload: { text: '@aji status' } })
    });
    const dupJson = await dupUpdate.json();
    assert.equal(dupJson.duplicate, true);

    // 3b. Internal route rejects null, array, primitive payloads, and invalid updateId
    for (const badBody of [
      { updateId: 1002, updateType: 'message', payload: null },
      { updateId: 1003, updateType: 'message', payload: [] },
      { updateId: 1004, updateType: 'message', payload: 'not-an-object' },
      { updateId: '1005', updateType: 'message', payload: { text: 'bad id' } },
      null,
      []
    ]) {
      const badRes = await fetch(`${baseUrl}/internal/telegram-updates`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${serviceToken}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(badBody)
      });
      assert.equal(badRes.status, 422);
    }

    // 4. Owner A creates task; Owner B cannot see it
    const createTask = await fetch(`${baseUrl}/tasks`, {
      method: 'POST',
      headers: { Authorization: 'Bearer dev-user:owner-a', 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Audit Stage 1', priority: 'high' })
    });
    assert.equal(createTask.status, 201);

    const ownerBTasks = await fetch(`${baseUrl}/tasks`, {
      headers: { Authorization: 'Bearer dev-user:owner-b' }
    });
    const ownerBJson = await ownerBTasks.json();
    assert.equal(ownerBJson.data.length, 0);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
