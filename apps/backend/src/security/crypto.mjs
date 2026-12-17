import { createHash, createCipheriv, createDecipheriv, randomBytes, timingSafeEqual } from 'node:crypto';

/**
 * Recursively sorts object keys so JSON serialization is deterministic
 * for server-side payload hash verification.
 */
export function canonicalJson(value) {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJson(item)).join(',')}]`;
  }
  const keys = Object.keys(value).sort();
  const entries = keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`);
  return `{${entries.join(',')}}`;
}

/**
 * Computes a deterministic SHA-256 hex digest of an approval payload.
 */
export function computePayloadHash(payload) {
  return createHash('sha256').update(canonicalJson(payload ?? {})).digest('hex');
}

/**
 * Constant-time string comparison for bearer/service tokens.
 */
export function timingSafeTokenEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length === 0 || b.length === 0) {
    return false;
  }
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) {
    return false;
  }
  return timingSafeEqual(bufA, bufB);
}

function decodeAesKey(base64Key) {
  const key = Buffer.from(base64Key, 'base64');
  if (key.length !== 32) {
    throw new Error('APP_DATA_ENCRYPTION_KEY must decode to exactly 32 bytes (AES-256-GCM).');
  }
  return key;
}

/**
 * Encrypts sensitive Family Compass text into a binary envelope:
 * [1 byte version=1][12 bytes IV][16 bytes authTag][ciphertext]
 */
export function encryptFamilyRecord(plaintext, base64Key) {
  const key = decodeAesKey(base64Key);
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(String(plaintext), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([Buffer.from([1]), iv, tag, encrypted]);
}

/**
 * Decrypts a binary envelope created by encryptFamilyRecord.
 */
export function decryptFamilyRecord(envelope, base64Key) {
  const buf = Buffer.isBuffer(envelope) ? envelope : Buffer.from(envelope);
  if (buf.length < 1 + 12 + 16) {
    throw new Error('Invalid encrypted envelope length.');
  }
  if (buf[0] !== 1) {
    throw new Error(`Unsupported encryption version: ${buf[0]}`);
  }
  const key = decodeAesKey(base64Key);
  const iv = buf.subarray(1, 13);
  const tag = buf.subarray(13, 29);
  const ciphertext = buf.subarray(29);
  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
}
