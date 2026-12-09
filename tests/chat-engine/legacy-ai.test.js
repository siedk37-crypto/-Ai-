'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const handler = require('../../api/ai');

function req(method = 'POST', body = {}, headers = {}) {
  return { method, body, headers };
}
function res() {
  return {
    headers: {}, statusCode: 200, payload: null, ended: false,
    setHeader(k, v) { this.headers[k] = v; },
    status(code) { this.statusCode = code; return this; },
    json(payload) { this.payload = payload; return this; },
    end() { this.ended = true; return this; }
  };
}

test('legacy AI endpoint rejects unsupported methods', async () => {
  const response = res();
  await handler(req('GET'), response);
  assert.equal(response.statusCode, 405);
});

test('CORS preflight rejects origins not in allowlist', async () => {
  const old = process.env.SADEEM_ALLOWED_ORIGINS;
  process.env.SADEEM_ALLOWED_ORIGINS = 'https://sadeem.example';
  const response = res();
  await handler(req('OPTIONS', {}, { origin: 'https://attacker.example' }), response);
  assert.equal(response.statusCode, 403);
  if (old === undefined) delete process.env.SADEEM_ALLOWED_ORIGINS;
  else process.env.SADEEM_ALLOWED_ORIGINS = old;
});

test('CORS preflight permits configured origin and returns no content', async () => {
  const old = process.env.SADEEM_ALLOWED_ORIGINS;
  process.env.SADEEM_ALLOWED_ORIGINS = 'https://sadeem.example';
  const response = res();
  await handler(req('OPTIONS', {}, { origin: 'https://sadeem.example' }), response);
  assert.equal(response.statusCode, 204);
  assert.equal(response.headers['Access-Control-Allow-Origin'], 'https://sadeem.example');
  if (old === undefined) delete process.env.SADEEM_ALLOWED_ORIGINS;
  else process.env.SADEEM_ALLOWED_ORIGINS = old;
});

test('rejects unsupported action without calling provider APIs', async () => {
  const response = res();
  await handler(req('POST', { action: 'shell_exec' }, { 'x-forwarded-for': '198.51.100.11' }), response);
  assert.equal(response.statusCode, 400);
  assert.equal(response.payload.error, 'Unsupported action');
});

test('rejects non-object body', async () => {
  const response = res();
  await handler(req('POST', [] , { 'x-forwarded-for': '198.51.100.12' }), response);
  assert.equal(response.statusCode, 400);
});

test('rejects non-string prompt fields', async () => {
  const response = res();
  await handler(req('POST', { action: 'chat', userPrompt: 123 }, { 'x-forwarded-for': '198.51.100.13' }), response);
  assert.equal(response.statusCode, 400);
});

test('rejects oversized prompt before provider call', async () => {
  const response = res();
  await handler(req('POST', { action: 'chat', userPrompt: 'x'.repeat(20001) }, { 'x-forwarded-for': '198.51.100.14' }), response);
  assert.equal(response.statusCode, 413);
});

test('rejects invalid maxTokens', async () => {
  const response = res();
  await handler(req('POST', { action: 'chat', maxTokens: -3 }, { 'x-forwarded-for': '198.51.100.15' }), response);
  assert.equal(response.statusCode, 400);
});

test('rate guard blocks request 31 within the same warm server instance', async () => {
  const ip = '198.51.100.16';
  globalThis.__sadeemAiRateLimit?.delete(ip);
  let last;
  for (let i = 0; i < 31; i++) {
    last = res();
    await handler(req('POST', { action: 'status' }, { 'x-forwarded-for': ip }), last);
  }
  assert.equal(last.statusCode, 429);
});
