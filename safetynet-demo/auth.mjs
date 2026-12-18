import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

export const ROLES = Object.freeze(['ADMIN', 'RESPONDER']);
export const POSITIONS = Object.freeze(['Administrator', 'Responder']);
export const ROLE_TO_POSITION = Object.freeze({ ADMIN: 'Administrator', RESPONDER: 'Responder' });
export const POSITION_TO_ROLE = Object.freeze({ Administrator: 'ADMIN', Responder: 'RESPONDER' });
export const SESSION_COOKIE = 'safetynet_session';
export const SESSION_TTL_MS = 8 * 60 * 60 * 1000;

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SCRYPT_KEYLEN = 64;

export class AppError extends Error {
  constructor(message, status = 400, field) {
    super(message);
    this.status = status;
    this.field = field;
  }
}

function scryptAsync(password, salt, keylen, options) {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, keylen, options, (err, derivedKey) => {
      if (err) reject(err);
      else resolve(derivedKey);
    });
  });
}

export function validateUsername(value, field = 'username') {
  if (typeof value !== 'string') throw new AppError('Enter a username.', 400, field);
  const clean = value.trim().toLowerCase();
  if (!/^[a-z0-9._-]{3,60}$/.test(clean)) {
    throw new AppError('Username must be 3–60 characters using lowercase letters, numbers, dots, hyphens, or underscores.', 400, field);
  }
  return clean;
}

export function validatePassword(value, field = 'password') {
  if (typeof value !== 'string' || value.length < 8 || value.length > 128 || !value.trim()) {
    throw new AppError('Password must be between 8 and 128 characters.', 400, field);
  }
  return value;
}

export function validateRole(value, field = 'role', defaultRole = 'RESPONDER') {
  if (value == null || value === '') return defaultRole;
  if (typeof value !== 'string') throw new AppError('Choose a valid role.', 400, field);
  const clean = value.trim().toUpperCase();
  if (!ROLES.includes(clean)) {
    throw new AppError('Choose a valid role: Administrator (ADMIN) or Responder (RESPONDER).', 400, field);
  }
  return clean;
}

export function validatePosition(value, field = 'position') {
  if (typeof value !== 'string' || !value.trim()) {
    throw new AppError('Choose a position: Administrator or Responder.', 400, field);
  }
  const lower = value.trim().toLowerCase();
  const matched = POSITIONS.find(p => p.toLowerCase() === lower);
  if (!matched) {
    throw new AppError('Choose a valid position: Administrator or Responder.', 400, field);
  }
  return matched;
}

export async function hashPassword(password) {
  validatePassword(password);
  const salt = randomBytes(16).toString('hex');
  const derived = await scryptAsync(password, salt, SCRYPT_KEYLEN, { N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P });
  return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt}$${derived.toString('hex')}`;
}

export async function verifyPassword(password, storedHash) {
  if (typeof password !== 'string' || typeof storedHash !== 'string') return false;
  const parts = storedHash.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const N = Number(parts[1]);
  const r = Number(parts[2]);
  const p = Number(parts[3]);
  const salt = parts[4];
  const expectedHex = parts[5];
  if (!Number.isInteger(N) || N < 1024 || N > 65536 || !Number.isInteger(r) || r < 1 || r > 32 || !Number.isInteger(p) || p < 1 || p > 8) {
    return false;
  }
  if (!/^[a-f0-9]{16,128}$/i.test(salt) || !/^[a-f0-9]{32,256}$/i.test(expectedHex) || expectedHex.length % 2 !== 0) {
    return false;
  }
  const expected = Buffer.from(expectedHex, 'hex');
  try {
    const actual = await scryptAsync(password, salt, expected.length, { N, r, p });
    return actual.length === expected.length && timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

export function hashSessionToken(rawToken) {
  if (typeof rawToken !== 'string' || !/^[a-f0-9]{32,128}$/i.test(rawToken)) return null;
  return createHash('sha256').update(rawToken).digest('hex');
}

export function generateSessionToken() {
  const rawToken = randomBytes(32).toString('hex');
  const sessionHash = createHash('sha256').update(rawToken).digest('hex');
  const csrfToken = randomBytes(32).toString('hex');
  return { rawToken, sessionHash, csrfToken };
}

export function parseCookies(header) {
  const cookies = Object.create(null);
  if (typeof header !== 'string' || !header) return cookies;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const name = part.slice(0, idx).trim();
    const rawValue = part.slice(idx + 1).trim();
    if (!name) continue;
    try {
      cookies[name] = decodeURIComponent(rawValue);
    } catch {
      cookies[name] = rawValue;
    }
  }
  return cookies;
}

export function formatSessionCookie(token, maxAgeSeconds, { secure = false } = {}) {
  const parts = [
    `${SESSION_COOKIE}=${token}`,
    'HttpOnly',
    'SameSite=Lax',
    'Path=/',
    `Max-Age=${Math.max(0, Math.floor(maxAgeSeconds))}`
  ];
  if (secure) parts.push('Secure');
  return parts.join('; ');
}

export function createRateLimiter({ maxAttempts = 10, windowMs = 15 * 60 * 1000, now = () => Date.now() } = {}) {
  const attempts = new Map();
  function entry(key) {
    const current = now();
    const record = attempts.get(key);
    if (!record || current >= record.resetAt) return null;
    return record;
  }
  return {
    check(key) {
      const record = entry(key);
      if (!record || record.count < maxAttempts) return { allowed: true, retryAfterSeconds: 0 };
      return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil((record.resetAt - now()) / 1000)) };
    },
    recordFailure(key) {
      const current = now();
      const record = entry(key);
      if (!record) {
        attempts.set(key, { count: 1, resetAt: current + windowMs });
      } else {
        record.count += 1;
      }
    },
    reset(key) {
      attempts.delete(key);
    }
  };
}
