'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');

const authHandler = require('../api/owner-auth');
const executeHandler = require('../api/autonomous-mind');

function responseRecorder() {
  return {
    statusCode: 200,
    headers: {},
    body: undefined,
    setHeader(name, value) { this.headers[name] = value; return this; },
    status(code) { this.statusCode = code; return this; },
    json(value) { this.body = value; return this; },
    end() { return this; }
  };
}

function makePasswordHash(password) {
  const salt = crypto.randomBytes(16);
  const derived = crypto.pbkdf2Sync(password, salt, 100000, 32, 'sha256');
  return ['pbkdf2', 'sha256', 100000, salt.toString('base64url'), derived.toString('base64url')].join('$');
}

const originalEnv = {
  SADEEM_OWNER_PASSWORD_HASH: process.env.SADEEM_OWNER_PASSWORD_HASH,
  SADEEM_SESSION_SECRET: process.env.SADEEM_SESSION_SECRET,
  AUTONOMOUS_MIND_API_URL: process.env.AUTONOMOUS_MIND_API_URL,
  AUTONOMOUS_MIND_API_TOKEN: process.env.AUTONOMOUS_MIND_API_TOKEN
};

test.before(() => {
  process.env.SADEEM_OWNER_PASSWORD_HASH = makePasswordHash('owner-password-for-tests');
  process.env.SADEEM_SESSION_SECRET = crypto.randomBytes(48).toString('base64url');
  delete process.env.AUTONOMOUS_MIND_API_URL;
  delete process.env.AUTONOMOUS_MIND_API_TOKEN;
});

test.after(() => {
  for (const [key, value] of Object.entries(originalEnv)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

test('owner login issues a Secure HttpOnly SameSite session cookie', async () => {
  const req = {
    method: 'POST',
    headers: { origin: 'https://sadeem-ai.vercel.app', host: 'sadeem-ai.vercel.app', 'x-forwarded-for': '192.0.2.10' },
    body: { action: 'login', password: 'owner-password-for-tests' }
  };
  const res = responseRecorder();
  await authHandler(req, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.authenticated, true);
  assert.match(res.headers['Set-Cookie'], /HttpOnly/);
  assert.match(res.headers['Set-Cookie'], /Secure/);
  assert.match(res.headers['Set-Cookie'], /SameSite=Strict/);
  assert.doesNotMatch(JSON.stringify(res.body), /owner-password-for-tests/);
});

test('invalid owner password is rejected', async () => {
  const req = {
    method: 'POST',
    headers: { origin: 'https://sadeem-ai.vercel.app', host: 'sadeem-ai.vercel.app', 'x-forwarded-for': '192.0.2.11' },
    body: { action: 'login', password: 'incorrect-password' }
  };
  const res = responseRecorder();
  await authHandler(req, res);
  assert.equal(res.statusCode, 401);
});

test('cross-origin login is rejected', async () => {
  const req = {
    method: 'POST',
    headers: { origin: 'https://attacker.example', host: 'sadeem-ai.vercel.app' },
    body: { action: 'login', password: 'owner-password-for-tests' }
  };
  const res = responseRecorder();
  await authHandler(req, res);
  assert.equal(res.statusCode, 403);
});

test('execution rejects unauthenticated requests before reaching the upstream client', async () => {
  const req = {
    method: 'POST',
    headers: { origin: 'https://sadeem-ai.vercel.app', host: 'sadeem-ai.vercel.app' },
    body: { objective: 'run a harmless test goal', execution_pin: 'forged-pin' }
  };
  const res = responseRecorder();
  await executeHandler(req, res);
  assert.equal(res.statusCode, 401);
  assert.match(res.body.error, /تسجيل الدخول/);
});

test('valid owner session passes the auth gate; upstream remains server-configured', async () => {
  const loginReq = {
    method: 'POST',
    headers: { origin: 'https://sadeem-ai.vercel.app', host: 'sadeem-ai.vercel.app', 'x-forwarded-for': '192.0.2.12' },
    body: { action: 'login', password: 'owner-password-for-tests' }
  };
  const loginRes = responseRecorder();
  await authHandler(loginReq, loginRes);
  const cookie = loginRes.headers['Set-Cookie'].split(';')[0];

  const req = {
    method: 'POST',
    headers: { origin: 'https://sadeem-ai.vercel.app', host: 'sadeem-ai.vercel.app', cookie },
    body: { objective: 'run a harmless test goal', context: {}, max_steps: 1 }
  };
  const res = responseRecorder();
  await executeHandler(req, res);
  assert.equal(res.statusCode, 503);
  assert.match(res.body.error, /service is not configured/i);
});

test('owner logout clears the session cookie', async () => {
  const req = {
    method: 'POST',
    headers: { origin: 'https://sadeem-ai.vercel.app', host: 'sadeem-ai.vercel.app' },
    body: { action: 'logout' }
  };
  const res = responseRecorder();
  await authHandler(req, res);
  assert.equal(res.statusCode, 200);
  assert.match(res.headers['Set-Cookie'], /Max-Age=0/);
});
