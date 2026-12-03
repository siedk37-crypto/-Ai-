'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const handler = require('../../api/chat');

function makeRequest(method, body = {}) {
  const request = new EventEmitter();
  request.method = method;
  request.body = body;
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
  const req = makeRequest('POST', { action: 'status' });
  const res = makeResponse();
  await handler(req, res);
  assert.equal(res.statusCode, 404);
  assert.equal(res.payload.ok, false);
  if (previous === undefined) delete process.env.SADEEM_CHAT_ENGINE_ENABLED;
  else process.env.SADEEM_CHAT_ENGINE_ENABLED = previous;
});

test('rejects unsupported HTTP methods', async () => {
  const req = makeRequest('GET');
  const res = makeResponse();
  await handler(req, res);
  assert.equal(res.statusCode, 405);
  assert.equal(res.headers.Allow, 'POST, OPTIONS');
});

test('reports configured provider presence without exposing secrets', async () => {
  const previous = process.env.SADEEM_CHAT_ENGINE_ENABLED;
  process.env.SADEEM_CHAT_ENGINE_ENABLED = 'true';
  const req = makeRequest('POST', { action: 'status' });
  const res = makeResponse();
  await handler(req, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.payload.ok, true);
  assert.equal(typeof res.payload.providers.gemini, 'boolean');
  assert.equal(JSON.stringify(res.payload).includes('secret'), false);
  if (previous === undefined) delete process.env.SADEEM_CHAT_ENGINE_ENABLED;
  else process.env.SADEEM_CHAT_ENGINE_ENABLED = previous;
});

test('rejects malformed JSON safely', async () => {
  const previous = process.env.SADEEM_CHAT_ENGINE_ENABLED;
  process.env.SADEEM_CHAT_ENGINE_ENABLED = 'true';
  const req = makeRequest('POST', '{not-json');
  const res = makeResponse();
  await handler(req, res);
  assert.equal(res.statusCode, 400);
  assert.equal(res.payload.ok, false);
  if (previous === undefined) delete process.env.SADEEM_CHAT_ENGINE_ENABLED;
  else process.env.SADEEM_CHAT_ENGINE_ENABLED = previous;
});
