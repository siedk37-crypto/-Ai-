'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const handler = require('../../api/ai');

function makeResponse() {
  return {
    headers: {},
    statusCode: 200,
    setHeader(name, value) { this.headers[name] = value; },
    status(code) { this.statusCode = code; return this; },
    json(payload) { this.payload = payload; return this; },
    end() { this.ended = true; return this; }
  };
}

test('costly media and extraction actions reject unauthenticated requests', async () => {
  const previousSecret = process.env.SADEEM_SESSION_SECRET;
  delete process.env.SADEEM_SESSION_SECRET;
  try {
    const res = makeResponse();
    await handler({
      method: 'POST',
      headers: { origin: 'https://sadeem-ai.vercel.app', host: 'sadeem-ai.vercel.app' },
      body: { action: 'image', prompt: 'test' }
    }, res);
    assert.equal(res.statusCode, 401);
    assert.match(res.payload.error, /سجّل دخول المالك/);
  } finally {
    if (previousSecret === undefined) delete process.env.SADEEM_SESSION_SECRET;
    else process.env.SADEEM_SESSION_SECRET = previousSecret;
  }
});

test('costly media and extraction actions reject cross-origin requests', async () => {
  const res = makeResponse();
  await handler({
    method: 'POST',
    headers: { origin: 'https://attacker.example', host: 'sadeem-ai.vercel.app' },
    body: { action: 'video', prompt: 'test' }
  }, res);
  assert.equal(res.statusCode, 403);
});

test('ordinary chat status and web search remain outside owner-only gate', async () => {
  const res = makeResponse();
  await handler({
    method: 'POST',
    headers: { origin: 'https://sadeem-ai.vercel.app', host: 'sadeem-ai.vercel.app' },
    body: { action: 'status' }
  }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.payload.ok, true);
});
