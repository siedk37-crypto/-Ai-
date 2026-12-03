'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createModelGateway, providerOrder } = require('../../server/model-gateway');

function response(status, payload) {
  return {
    ok: status >= 200 && status < 300,
    status,
    async text() { return JSON.stringify(payload); }
  };
}

test('provider order honors a valid explicit route hint', () => {
  assert.deepEqual(providerOrder('grok'), ['grok', 'gemini', 'openrouter', 'groq', 'openai']);
  assert.deepEqual(providerOrder('unknown'), ['gemini', 'openrouter', 'grok', 'groq', 'openai']);
});

test('reports provider configuration without exposing credentials', () => {
  const gateway = createModelGateway({ env: { GEMINI_API_KEY: 'secret-value', OPENAI_API_KEY: '' }, fetchImpl: async () => response(200, {}) });
  assert.deepEqual(gateway.getStatus(), {
    gemini: true, openrouter: false, grok: false, groq: false, openai: false
  });
});

test('routes a request to the selected OpenAI-compatible provider', async () => {
  let calledUrl = '';
  const gateway = createModelGateway({
    env: { GROQ_API_KEY: 'test-key' },
    fetchImpl: async (url, options) => {
      calledUrl = url;
      const body = JSON.parse(options.body);
      assert.equal(body.messages[1].content, 'Hello');
      return response(200, { choices: [{ message: { content: 'Hi there' } }] });
    }
  });
  const result = await gateway.complete({
    systemPrompt: 'Be concise',
    messages: [{ role: 'user', content: 'Hello' }],
    maxTokens: 500,
    routeHint: 'groq'
  });
  assert.match(calledUrl, /api\.groq\.com/);
  assert.equal(result.text, 'Hi there');
  assert.equal(result.provider, 'Groq');
});

test('falls back to the next configured provider after an upstream failure', async () => {
  const called = [];
  const gateway = createModelGateway({
    env: { GROQ_API_KEY: 'groq-key', OPENAI_API_KEY: 'openai-key' },
    fetchImpl: async url => {
      called.push(url);
      if (String(url).includes('api.groq.com')) return response(429, { error: 'rate limited' });
      return response(200, { choices: [{ message: { content: 'Recovered' } }] });
    }
  });
  const result = await gateway.complete({
    systemPrompt: '',
    messages: [{ role: 'user', content: 'Hello' }],
    maxTokens: 500,
    routeHint: 'groq'
  });
  assert.equal(result.text, 'Recovered');
  assert.equal(result.provider, 'OpenAI');
  assert.equal(called.length, 2);
});

test('returns a clear unavailable status when no provider is configured', async () => {
  const gateway = createModelGateway({ env: {}, fetchImpl: async () => response(500, {}) });
  await assert.rejects(
    gateway.complete({ systemPrompt: '', messages: [{ role: 'user', content: 'Hi' }], maxTokens: 500, routeHint: 'auto' }),
    error => error.statusCode === 503
  );
});
