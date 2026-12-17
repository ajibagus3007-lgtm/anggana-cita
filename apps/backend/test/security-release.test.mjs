import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomBytes } from 'node:crypto';
import { createApiServer } from '../src/server.mjs';
import { SqliteMemoryAdapter } from '../src/memory/sqlite-memory-adapter.mjs';
import { SqliteTaskProjectStore } from '../src/store/sqlite-task-store.mjs';
import { SqliteInteractionStore } from '../src/store/sqlite-interaction-store.mjs';
import { SqliteOpsStore } from '../src/store/sqlite-ops-store.mjs';
import { SqliteAuthStore, SlidingRateLimiter, hashPassword, verifyPassword } from '../src/security/auth-service.mjs';

function makeTempDb() {
  const dir = mkdtempSync(join(tmpdir(), 'anggana-stage8-'));
  return { dir, dbPath: join(dir, 'test.sqlite') };
}

test('Stage 8 Security: scrypt hashing, session expiry, logout invalidation, rate limit, and Family Compass', async () => {
  const { dir, dbPath } = makeTempDb();
  const memoryStore = new SqliteMemoryAdapter(dbPath);
  const taskStore = new SqliteTaskProjectStore(dbPath);
  const interactionStore = new SqliteInteractionStore(dbPath);
  const opsStore = new SqliteOpsStore(dbPath);
  const authStore = new SqliteAuthStore(dbPath, { sessionTtlMs: 3600_000 });
  const loginLimiter = new SlidingRateLimiter({ maxAttempts: 4, windowMs: 60_000 });

  const prevEncKey = process.env.APP_DATA_ENCRYPTION_KEY;
  process.env.APP_DATA_ENCRYPTION_KEY = randomBytes(32).toString('base64');

  const server = createApiServer({
    memoryStore,
    taskStore,
    interactionStore,
    opsStore,
    authStore,
    loginLimiter,
    memoryDbPath: dbPath,
    serviceToken: 'svc-secret-stage8'
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}/api/v1`;

  try {
    // 1. Password hashing uses scrypt + salt
    const hash = hashPassword('SangatAman123!');
    assert.ok(hash.startsWith('scrypt$'));
    assert.equal(verifyPassword('SangatAman123!', hash), true);
    assert.equal(verifyPassword('SalahPassword', hash), false);

    // 2. Unauthenticated access to private API must return 401
    const unauthTasks = await fetch(`${base}/tasks`);
    assert.equal(unauthTasks.status, 401);
    const unauthFamily = await fetch(`${base}/family-compass`);
    assert.equal(unauthFamily.status, 401);

    // 3. Initial owner setup
    const statusBefore = await (await fetch(`${base}/auth/status`)).json();
    assert.equal(statusBefore.initialized, false);

    const setupRes = await fetch(`${base}/auth/setup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'owner', password: 'OwnerPassStage8!' })
    });
    assert.equal(setupRes.status, 201);
    const setupJson = await setupRes.json();
    assert.ok(setupJson.token);
    assert.ok(!JSON.stringify(setupJson).includes('scrypt$'));

    // Second setup attempt must be rejected (403)
    const dupSetup = await fetch(`${base}/auth/setup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'attacker', password: 'AttackerPass123!' })
    });
    assert.equal(dupSetup.status, 403);

    // 4. Valid session accesses /auth/me and /family-compass (AES-256-GCM)
    const sessAuth = { Authorization: `Bearer sess:${setupJson.token}`, 'Content-Type': 'application/json' };
    const meRes = await fetch(`${base}/auth/me`, { headers: sessAuth });
    assert.equal(meRes.status, 200);

    const famCreate = await fetch(`${base}/family-compass`, {
      method: 'POST',
      headers: sessAuth,
      body: JSON.stringify({ memberName: 'Ibu', relation: 'Orang Tua', notes: 'Jadwal kontrol rutin' })
    });
    assert.equal(famCreate.status, 201);
    const famList = await (await fetch(`${base}/family-compass`, { headers: sessAuth })).json();
    assert.equal(famList.aiAccess, 'disabled');
    assert.equal(famList.data[0].notes, 'Jadwal kontrol rutin');

    // 5. Logout invalidates session immediately
    const logoutRes = await fetch(`${base}/auth/logout`, { method: 'POST', headers: sessAuth });
    assert.equal(logoutRes.status, 200);
    const afterLogout = await fetch(`${base}/auth/me`, { headers: sessAuth });
    assert.equal(afterLogout.status, 401);

    // 6. Expired session rejected
    const expiredSess = authStore.verifySession(setupJson.token, new Date(Date.now() + 10 * 3600_000));
    assert.equal(expiredSess, null);

    // 7. Rate limiter blocks brute force (429)
    await fetch(`${base}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'owner', password: 'WrongPassword1!' })
    });
    await fetch(`${base}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'owner', password: 'WrongPassword2!' })
    });
    const blocked = await fetch(`${base}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'owner', password: 'WrongPassword3!' })
    });
    assert.equal(blocked.status, 429);
  } finally {
    if (prevEncKey === undefined) delete process.env.APP_DATA_ENCRYPTION_KEY;
    else process.env.APP_DATA_ENCRYPTION_KEY = prevEncKey;
    server.close();
    memoryStore.close();
    taskStore.close();
    interactionStore.close();
    opsStore.close();
    authStore.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('Stage 8 PIN & Forgot PIN: 6-digit PIN setup, Telegram reset code, and old PIN invalidation', async () => {
  const { dir, dbPath } = makeTempDb();
  const memoryStore = new SqliteMemoryAdapter(dbPath);
  const taskStore = new SqliteTaskProjectStore(dbPath);
  const interactionStore = new SqliteInteractionStore(dbPath);
  const opsStore = new SqliteOpsStore(dbPath);
  const authStore = new SqliteAuthStore(dbPath);

  let sentResetText = '';
  const server = createApiServer({
    memoryStore, taskStore, interactionStore, opsStore, authStore, memoryDbPath: dbPath,
    serviceToken: 'svc-pin-test',
    sendTelegramReply: async ({ text }) => {
      sentResetText = text;
      return { ok: true };
    }
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}/api/v1`;

  try {
    // 1. Setup with 6-digit PIN
    const setupRes = await fetch(`${base}/auth/setup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'owner', password: '123456' })
    });
    assert.equal(setupRes.status, 201);

    // 2. Request PIN reset -> sends 6-digit code to Telegram mock (never returned in HTTP response)
    const reqReset = await fetch(`${base}/auth/request-pin-reset`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'owner' })
    });
    assert.equal(reqReset.status, 200);
    const reqJson = await reqReset.json();
    assert.equal(reqJson.ok, true);
    assert.equal(reqJson.code, undefined);

    const codeMatch = sentResetText.match(/(\d{6})/);
    assert.ok(codeMatch);

    // 3. Reset PIN using code from Telegram
    const resetRes = await fetch(`${base}/auth/reset-pin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'owner', code: codeMatch[1], newPin: '654321' })
    });
    assert.equal(resetRes.status, 200);
    assert.ok((await resetRes.json()).token);

    // 4. Old PIN rejected, new PIN accepted
    const oldLogin = await fetch(`${base}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'owner', password: '123456' })
    });
    assert.equal(oldLogin.status, 401);

    const newLogin = await fetch(`${base}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'owner', password: '654321' })
    });
    assert.equal(newLogin.status, 200);
  } finally {
    server.close();
    memoryStore.close(); taskStore.close(); interactionStore.close(); opsStore.close(); authStore.close();
    try { rmSync(dir, { recursive: true, force: true }); } catch {}
  }
});
