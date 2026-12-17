'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const handler = require('../../api/chat');

function makeRequest(method, body = {}, headers = {}) {
  const request = new EventEmitter();
  request.method = method;
  request.body = body;
  request.headers = headers;
  return request;
}

function makeResponse() {
  const response = new EventEmitter();
  response.headers = {};
  response.statusCode = 200;
  response.writableEnded = false;
  response.setHeader = (name, value) => { response.headers[name] = value; };
  response.status = code => {
    response.statusCode = code;
    return response;
  };
  response.json = payload => {
    response.payload = payload;
    response.writableEnded = true;
    return response;
  };
  response.end = () => {
    response.writableEnded = true;
    return response;
  };
  return response;
}

test('keeps the new endpoint disabled unless explicitly enabled', async () => {
  const previous = process.env.SADEEM_CHAT_ENGINE_ENABLED;
  delete process.env.SADEEM_CHAT_ENGINE_ENABLED;
  const req = makeRequest('POST', { action: 'status' }, { 'x-forwarded-for': '198.51.100.31' });
  const res = makeResponse();
  await handler(req, res);
  assert.equal(res.statusCode, 404);
  assert.equal(res.payload.ok, false);
  if (previous === undefined) delete process.env.SADEEM_CHAT_ENGINE_ENABLED;
  else process.env.SADEEM_CHAT_ENGINE_ENABLED = previous;
});

test('rejects preflight requests from untrusted origins', async () => {
  const previous = process.env.SADEEM_ALLOWED_ORIGINS;
  process.env.SADEEM_ALLOWED_ORIGINS = 'https://sadeem.example';
  const req = makeRequest('OPTIONS', {}, { origin: 'https://attacker.example', host: 'sadeem.example' });
  const res = makeResponse();
  await handler(req, res);
  assert.equal(res.statusCode, 403);
  if (previous === undefined) delete process.env.SADEEM_ALLOWED_ORIGINS;
  else process.env.SADEEM_ALLOWED_ORIGINS = previous;
});

test('allows configured origins and reflects the exact allowed origin', async () => {
  const previous = process.env.SADEEM_ALLOWED_ORIGINS;
  process.env.SADEEM_ALLOWED_ORIGINS = 'https://sadeem.example';
  const req = makeRequest('OPTIONS', {}, { origin: 'https://sadeem.example', host: 'sadeem.example' });
  const res = makeResponse();
  await handler(req, res);
  assert.equal(res.statusCode, 204);
  assert.equal(res.headers['Access-Control-Allow-Origin'], 'https://sadeem.example');
  if (previous === undefined) delete process.env.SADEEM_ALLOWED_ORIGINS;
  else process.env.SADEEM_ALLOWED_ORIGINS = previous;
});

test('rejects POST requests carrying an untrusted browser origin', async () => {
  const previous = process.env.SADEEM_ALLOWED_ORIGINS;
  process.env.SADEEM_ALLOWED_ORIGINS = 'https://sadeem.example';
  const req = makeRequest('POST', { action: 'status' }, {
    origin: 'https://attacker.example',
    host: 'sadeem.example',
    'x-forwarded-for': '198.51.100.35'
  });
  const res = makeResponse();
  await handler(req, res);
  assert.equal(res.statusCode, 403);
  if (previous === undefined) delete process.env.SADEEM_ALLOWED_ORIGINS;
  else process.env.SADEEM_ALLOWED_ORIGINS = previous;
});

test('rejects unsupported HTTP methods', async () => {
  const req = makeRequest('GET');
  const res = makeResponse();
  await handler(req, res);
  assert.equal(res.statusCode, 405);
  assert.equal(res.headers.Allow, 'POST, OPTIONS');
});

test('reports configured provider presence without exposing credentials', async () => {
  const previous = process.env.SADEEM_CHAT_ENGINE_ENABLED;
  process.env.SADEEM_CHAT_ENGINE_ENABLED = 'true';
  const req = makeRequest('POST', { action: 'status' }, { 'x-forwarded-for': '198.51.100.32' });
  const res = makeResponse();
  await handler(req, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.payload.ok, true);
  assert.equal(typeof res.payload.providers.gemini, 'boolean');
  assert.equal(typeof res.payload.providers.deepseek, 'boolean');
  assert.equal(JSON.stringify(res.payload).includes('secret'), false);
  if (previous === undefined) delete process.env.SADEEM_CHAT_ENGINE_ENABLED;
  else process.env.SADEEM_CHAT_ENGINE_ENABLED = previous;
});

test('rejects malformed JSON safely', async () => {
  const previous = process.env.SADEEM_CHAT_ENGINE_ENABLED;
  process.env.SADEEM_CHAT_ENGINE_ENABLED = 'true';
  const req = makeRequest('POST', '{not-json', { 'x-forwarded-for': '198.51.100.33' });
  const res = makeResponse();
  await handler(req, res);
  assert.equal(res.statusCode, 400);
  assert.equal(res.payload.ok, false);
  if (previous === undefined) delete process.env.SADEEM_CHAT_ENGINE_ENABLED;
  else process.env.SADEEM_CHAT_ENGINE_ENABLED = previous;
});

test('rate guard blocks request 31 in a warm instance', async () => {
  const ip = '198.51.100.34';
  globalThis.__sadeemChatRateLimit?.delete(ip);
  const previous = process.env.SADEEM_CHAT_ENGINE_ENABLED;
  delete process.env.SADEEM_CHAT_ENGINE_ENABLED;
  let last;
  for (let i = 0; i < 31; i++) {
    last = makeResponse();
    await handler(makeRequest('POST', { action: 'status' }, { 'x-forwarded-for': ip }), last);
  }
  assert.equal(last.statusCode, 429);
  if (previous === undefined) delete process.env.SADEEM_CHAT_ENGINE_ENABLED;
  else process.env.SADEEM_CHAT_ENGINE_ENABLED = previous;
});
