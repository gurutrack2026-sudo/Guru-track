import crypto from 'crypto';
import argon2 from 'argon2';
import bcrypt from 'bcryptjs';

const ARGON2_OPTIONS = {
  type: argon2.argon2id,
  // OWASP recommended baseline Argon2id configuration safe for 512 MB containers
  memoryCost: 19456, // 19 MiB
  timeCost: 2,
  parallelism: 1,
};

let dummyHashPromise = null;

async function getDummyHash() {
  if (!dummyHashPromise) {
    dummyHashPromise = argon2.hash(crypto.randomBytes(24).toString('hex'), ARGON2_OPTIONS);
  }
  return dummyHashPromise;
}

export async function hashPassword(plainPassword) {
  if (typeof plainPassword !== 'string' || plainPassword.length === 0) {
    throw new Error('Password cannot be empty');
  }
  return argon2.hash(plainPassword, ARGON2_OPTIONS);
}

/**
 * Verifies a password against an Argon2id hash or a legacy bcrypt hash.
 * Signals `needsRehash: true` for legacy bcrypt hashes so they can be upgraded on login.
 */
export async function verifyPassword(plainPassword, storedHash) {
  if (typeof plainPassword !== 'string' || !storedHash) {
    return { valid: false, needsRehash: false };
  }
  if (storedHash.startsWith('$argon2')) {
    try {
      const valid = await argon2.verify(storedHash, plainPassword);
      const needsRehash = valid && argon2.needsRehash(storedHash, ARGON2_OPTIONS);
      return { valid, needsRehash };
    } catch {
      return { valid: false, needsRehash: false };
    }
  }
  if (/^\$2[aby]\$/.test(storedHash)) {
    const valid = await bcrypt.compare(plainPassword, storedHash);
    return { valid, needsRehash: valid };
  }
  return { valid: false, needsRehash: false };
}

/**
 * Performs an Argon2id verification against a dummy hash to reduce timing
 * differences when an email address does not match an existing account.
 */
export async function verifyDummyPassword(plainPassword) {
  try {
    const dummy = await getDummyHash();
    await argon2.verify(dummy, typeof plainPassword === 'string' ? plainPassword : '');
  } catch {
    // Ignore errors during dummy timing equalization
  }
}

export function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase();
}

export function maskEmail(email) {
  const norm = normalizeEmail(email);
  const at = norm.indexOf('@');
  if (at <= 0) return 'unknown';
  const local = norm.slice(0, at);
  const domain = norm.slice(at + 1);
  const dot = domain.indexOf('.');
  const domainName = dot > 0 ? domain.slice(0, dot) : domain;
  const domainTld = dot > 0 ? domain.slice(dot) : '';
  return `${local[0]}***@${domainName[0] || '*'}***${domainTld}`;
}

export function hashOpaqueToken(rawToken) {
  return crypto.createHash('sha256').update(String(rawToken || '')).digest('hex');
}

export function generateOpaqueToken(bytes = 32) {
  return crypto.randomBytes(bytes).toString('hex');
}

export function escapeHtml(raw) {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
