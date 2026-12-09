'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const {
  verifyPassword,
  createSession,
  verifySession,
  getCookie,
  isSameOrigin
} = require('../server/owner-session');

test('accepts the correct PBKDF2 password and rejects a wrong password', () => {
  const salt = crypto.randomBytes(16);
  const hash = crypto.pbkdf2Sync('a-strong-owner-password', salt, 100000, 32, 'sha256');
  const encoded = ['pbkdf2', 'sha256', 100000, salt.toString('base64url'), hash.toString('base64url')].join('$');
  assert.equal(verifyPassword('a-strong-owner-password', encoded), true);
  assert.equal(verifyPassword('wrong-password', encoded), false);
});

test('creates a valid signed session and rejects tampering', () => {
  const secret = crypto.randomBytes(32).toString('base64url');
  const now = Date.now();
  const token = createSession(secret, now);
  assert.equal(verifySession(token, secret, now), true);
  assert.equal(verifySession(token + 'x', secret, now), false);
  assert.equal(verifySession(token, 'different-secret'.padEnd(32, '!'), now), false);
});

test('rejects expired sessions and malformed cookies', () => {
  const secret = crypto.randomBytes(32).toString('base64url');
  const now = Date.now();
  const token = createSession(secret, now - 9 * 60 * 60 * 1000);
  assert.equal(verifySession(token, secret, now), false);
  assert.equal(verifySession('not-a-session', secret, now), false);
});

test('reads only the requested cookie and enforces same-origin host', () => {
  const req = { headers: { cookie: 'other=x; sadeem_owner_session=abc.def', origin: 'https://sadeem-ai.vercel.app', host: 'sadeem-ai.vercel.app' } };
  assert.equal(getCookie(req), 'abc.def');
  assert.equal(isSameOrigin(req), true);
  assert.equal(isSameOrigin({ headers: { origin: 'https://evil.example', host: 'sadeem-ai.vercel.app' } }), false);
  assert.equal(isSameOrigin({ headers: { host: 'sadeem-ai.vercel.app' } }), false);
});
