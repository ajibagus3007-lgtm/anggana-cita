import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { createHash, randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

const AUTH_SCHEMA = `
PRAGMA journal_mode = WAL;

CREATE TABLE IF NOT EXISTS auth_users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  owner_id TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'owner',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS auth_sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  owner_id TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  revoked_at TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_auth_sess_token ON auth_sessions(token_hash);

CREATE TABLE IF NOT EXISTS auth_pin_resets (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS family_records (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  member_name TEXT NOT NULL,
  relation TEXT NOT NULL,
  encrypted_notes BLOB NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_family_owner ON family_records(owner_id);
`;

export function hashPassword(password) {
  if (typeof password !== 'string' || password.trim().length < 4) {
    throw new Error('PIN/Password minimal 4 karakter.');
  }
  const salt = randomBytes(16).toString('hex');
  const derived = scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(password, storedHash) {
  if (typeof password !== 'string' || typeof storedHash !== 'string') return false;
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, expectedHex] = parts;
  const derived = scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return timingSafeEqual(derived, expected);
}

export function hashSessionToken(rawToken) {
  return createHash('sha256').update(String(rawToken)).digest('hex');
}

export class SlidingRateLimiter {
  constructor({ maxAttempts = 10, windowMs = 5 * 60_000 } = {}) {
    this.maxAttempts = maxAttempts;
    this.windowMs = windowMs;
    this.buckets = new Map();
  }

  check(key, nowMs = Date.now()) {
    const k = String(key || 'global');
    const cutoff = nowMs - this.windowMs;
    const list = (this.buckets.get(k) || []).filter((ts) => ts > cutoff);
    if (list.length >= this.maxAttempts) {
      this.buckets.set(k, list);
      return { allowed: false, remaining: 0, retryAfterSec: Math.ceil((list[0] + this.windowMs - nowMs) / 1000) };
    }
    list.push(nowMs);
    this.buckets.set(k, list);
    return { allowed: true, remaining: this.maxAttempts - list.length, retryAfterSec: 0 };
  }
}

export class SqliteAuthStore {
  constructor(dbPath, { sessionTtlMs = 24 * 3600_000 } = {}) {
    if (dbPath !== ':memory:') {
      mkdirSync(dirname(dbPath), { recursive: true });
    }
    this.db = new DatabaseSync(dbPath);
    this.db.exec(AUTH_SCHEMA);
    this.sessionTtlMs = sessionTtlMs;
  }

  close() {
    this.db.close();
  }

  hasOwnerAccount() {
    const row = this.db.prepare('SELECT COUNT(*) AS cnt FROM auth_users').get();
    return Number(row?.cnt ?? 0) > 0;
  }

  setupInitialOwner({ username = 'owner', password, ownerId = 'tg:1325000916' }) {
    if (this.hasOwnerAccount()) {
      throw Object.assign(new Error('Owner account already initialized.'), { statusCode: 403 });
    }
    const cleanUser = String(username || '').trim().toLowerCase();
    if (!cleanUser || cleanUser.length < 3) {
      throw Object.assign(new Error('Username minimal 3 karakter.'), { statusCode: 422 });
    }
    let pwHash;
    try {
      pwHash = hashPassword(password);
    } catch (err) {
      throw Object.assign(err, { statusCode: 422 });
    }
    const now = new Date().toISOString();
    const id = randomUUID();
    this.db.prepare(`
      INSERT INTO auth_users (id, username, owner_id, password_hash, role, created_at, updated_at)
      VALUES (?, ?, ?, ?, 'owner', ?, ?)
    `).run(id, cleanUser, ownerId, pwHash, now, now);

    return { id, username: cleanUser, ownerId, role: 'owner' };
  }

  authenticate({ username, password, now = new Date() }) {
    const cleanUser = String(username || '').trim().toLowerCase();
    const user = this.db.prepare('SELECT * FROM auth_users WHERE username = ?').get(cleanUser);
    if (!user || !verifyPassword(password, user.password_hash)) {
      return null;
    }
    const rawToken = randomBytes(32).toString('base64url');
    const tokenHash = hashSessionToken(rawToken);
    const createdAt = now.toISOString();
    const expiresAt = new Date(now.getTime() + this.sessionTtlMs).toISOString();
    const sessionId = randomUUID();

    this.db.prepare(`
      INSERT INTO auth_sessions (id, user_id, owner_id, token_hash, expires_at, revoked_at, created_at)
      VALUES (?, ?, ?, ?, ?, NULL, ?)
    `).run(sessionId, user.id, user.owner_id, tokenHash, expiresAt, createdAt);

    return {
      token: rawToken,
      expiresAt,
      user: {
        id: user.owner_id,
        userId: user.id,
        username: user.username,
        role: user.role
      }
    };
  }

  verifySession(rawToken, now = new Date()) {
    if (typeof rawToken !== 'string' || rawToken.length < 16) return null;
    const tokenHash = hashSessionToken(rawToken);
    const row = this.db.prepare('SELECT * FROM auth_sessions WHERE token_hash = ?').get(tokenHash);
    if (!row || row.revoked_at) return null;
    if (new Date(row.expires_at).getTime() <= now.getTime()) return null;

    const user = this.db.prepare('SELECT id, username, owner_id, role FROM auth_users WHERE id = ?').get(row.user_id);
    if (!user) return null;

    return {
      id: user.owner_id,
      userId: user.id,
      username: user.username,
      role: user.role,
      sessionId: row.id,
      expiresAt: row.expires_at
    };
  }

  revokeSession(rawToken) {
    if (typeof rawToken !== 'string' || rawToken.length < 16) return false;
    const tokenHash = hashSessionToken(rawToken);
    const res = this.db.prepare('UPDATE auth_sessions SET revoked_at = ? WHERE token_hash = ? AND revoked_at IS NULL')
      .run(new Date().toISOString(), tokenHash);
    return res.changes > 0;
  }

  createPinResetCode({ username = 'owner', ttlMs = 10 * 60_000, now = new Date() } = {}) {
    const cleanUser = String(username || 'owner').trim().toLowerCase();
    const user = this.db.prepare('SELECT * FROM auth_users WHERE username = ?').get(cleanUser);
    if (!user) return null;

    const code = String(Math.floor(100000 + Math.random() * 900000));
    const codeHash = hashSessionToken(code);
    const expiresAt = new Date(now.getTime() + ttlMs).toISOString();
    this.db.prepare(`
      INSERT INTO auth_pin_resets (id, user_id, code_hash, expires_at, used_at, created_at)
      VALUES (?, ?, ?, ?, NULL, ?)
    `).run(randomUUID(), user.id, codeHash, expiresAt, now.toISOString());

    return { code, ownerId: user.owner_id, username: user.username, expiresAt };
  }

  resetPinWithCode({ username = 'owner', code, newPin, now = new Date() }) {
    const cleanUser = String(username || 'owner').trim().toLowerCase();
    const user = this.db.prepare('SELECT * FROM auth_users WHERE username = ?').get(cleanUser);
    if (!user) {
      throw Object.assign(new Error('Akun owner tidak ditemukan.'), { statusCode: 404 });
    }
    const codeHash = hashSessionToken(String(code || '').trim());
    const resetRow = this.db
      .prepare('SELECT * FROM auth_pin_resets WHERE user_id = ? AND code_hash = ? AND used_at IS NULL ORDER BY created_at DESC LIMIT 1')
      .get(user.id, codeHash);

    if (!resetRow || new Date(resetRow.expires_at).getTime() <= now.getTime()) {
      throw Object.assign(new Error('Kode reset PIN salah atau sudah kedaluwarsa.'), { statusCode: 401 });
    }

    let pwHash;
    try {
      pwHash = hashPassword(newPin);
    } catch (err) {
      throw Object.assign(err, { statusCode: 422 });
    }

    const nowIso = now.toISOString();
    this.db.prepare('UPDATE auth_pin_resets SET used_at = ? WHERE id = ?').run(nowIso, resetRow.id);
    this.db.prepare('UPDATE auth_users SET password_hash = ?, updated_at = ? WHERE id = ?').run(pwHash, nowIso, user.id);
    this.db.prepare('UPDATE auth_sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL').run(nowIso, user.id);

    return this.authenticate({ username: cleanUser, password: newPin, now });
  }

  // ==================== FAMILY COMPASS (AES-256-GCM) ====================

  listFamilyRecords(ownerId) {
    return this.db
      .prepare('SELECT id, owner_id, member_name, relation, encrypted_notes, created_at, updated_at FROM family_records WHERE owner_id = ? ORDER BY created_at DESC')
      .all(ownerId);
  }

  createFamilyRecord({ ownerId, memberName, relation, encryptedNotes }) {
    const now = new Date().toISOString();
    const id = randomUUID();
    this.db.prepare(`
      INSERT INTO family_records (id, owner_id, member_name, relation, encrypted_notes, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(id, ownerId, memberName, relation, encryptedNotes, now, now);
    return { id, ownerId, memberName, relation, createdAt: now, updatedAt: now };
  }
}
