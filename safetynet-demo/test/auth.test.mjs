import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createRateLimiter,
  formatSessionCookie,
  generateSessionToken,
  hashPassword,
  hashSessionToken,
  parseCookies,
  validatePassword,
  validatePosition,
  validateRole,
  validateUsername,
  verifyPassword
} from '../auth.mjs';

test('Password hashing uses salted scrypt and verifies cleanly', async () => {
  const hash1 = await hashPassword('Admin123!');
  const hash2 = await hashPassword('Admin123!');
  assert.notEqual(hash1, hash2, 'Unique random salt per hash');
  assert.ok(hash1.startsWith('scrypt$16384$8$1$'));
  assert.equal(await verifyPassword('Admin123!', hash1), true);
  assert.equal(await verifyPassword('WrongPass!', hash1), false);
  assert.equal(await verifyPassword('Admin123!', 'invalid-hash'), false);
});

test('Username, password, role, and position validators enforce two-role security bounds', () => {
  assert.equal(validateUsername('  Maria.Navarro_1  '), 'maria.navarro_1');
  for (const bad of ['ab', 'Bad Name!', 'a'.repeat(61), '']) {
    assert.throws(() => validateUsername(bad));
  }
  assert.equal(validatePassword('StrongPass123'), 'StrongPass123');
  for (const bad of ['short', '        ', 'x'.repeat(129), 12345678]) {
    assert.throws(() => validatePassword(bad));
  }
  assert.equal(validateRole('admin'), 'ADMIN');
  assert.equal(validateRole('responder'), 'RESPONDER');
  assert.equal(validateRole(''), 'RESPONDER');
  assert.throws(() => validateRole('VIEWER'));
  assert.throws(() => validateRole('OFFICER'));

  assert.equal(validatePosition('administrator'), 'Administrator');
  assert.equal(validatePosition('Responder'), 'Responder');
  assert.throws(() => validatePosition(''));
  assert.throws(() => validatePosition('Observer'));
});

test('Session token generator produces 64-char SHA-256 hash and CSRF token', () => {
  const generated = generateSessionToken();
  assert.equal(generated.rawToken.length, 64);
  assert.equal(generated.sessionHash.length, 64);
  assert.equal(generated.csrfToken.length, 64);
  assert.notEqual(generated.rawToken, generated.sessionHash);
  assert.equal(hashSessionToken(generated.rawToken), generated.sessionHash);
  assert.equal(hashSessionToken('not-a-valid-token'), null);
});

test('Cookie parser and formatter build HttpOnly SameSite=Lax cookies', () => {
  const cookie = formatSessionCookie('abc123', 3600);
  assert.ok(cookie.includes('safetynet_session=abc123'));
  assert.ok(cookie.includes('HttpOnly'));
  assert.ok(cookie.includes('SameSite=Lax'));
  assert.ok(cookie.includes('Max-Age=3600'));
  const parsed = parseCookies('other=1; safetynet_session=abc123; theme=light');
  assert.equal(parsed.safetynet_session, 'abc123');
  assert.equal(parsed.other, '1');
});

test('Rate limiter blocks after max attempts and clears on reset', () => {
  let clock = 1000;
  const limiter = createRateLimiter({ maxAttempts: 3, windowMs: 60000, now: () => clock });
  assert.equal(limiter.check('ip:admin').allowed, true);
  limiter.recordFailure('ip:admin');
  limiter.recordFailure('ip:admin');
  limiter.recordFailure('ip:admin');
  const blocked = limiter.check('ip:admin');
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.retryAfterSeconds, 60);
  limiter.reset('ip:admin');
  assert.equal(limiter.check('ip:admin').allowed, true);
});
