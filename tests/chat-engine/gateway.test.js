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

test('provider order honors DeepSeek and other explicit route hints', () => {
  assert.deepEqual(providerOrder('deepseek'), ['deepseek', 'gemini', 'openrouter', 'grok', 'groq', 'openai']);
  assert.deepEqual(providerOrder('grok'), ['grok', 'openrouter', 'gemini', 'deepseek', 'groq', 'openai']);
  assert.deepEqual(providerOrder('unknown'), ['gemini', 'deepseek', 'openrouter', 'grok', 'groq', 'openai']);
  assert.deepEqual(providerOrder('openrouter'), ['gemini', 'deepseek', 'openrouter', 'grok', 'groq', 'openai']);
  assert.deepEqual(providerOrder('groq'), ['gemini', 'deepseek', 'openrouter', 'grok', 'groq', 'openai']);
  assert.deepEqual(providerOrder('openai'), ['gemini', 'deepseek', 'openrouter', 'grok', 'groq', 'openai']);
});

test('reports provider configuration without exposing credentials', () => {
  const gateway = createModelGateway({
    env: { GEMINI_API_KEY: 'secret-value', DEEPSEEK_API_KEY: 'deep-secret', OPENAI_API_KEY: '' },
    fetchImpl: async () => response(200, {})
  });
  assert.deepEqual(gateway.getStatus(), {
    gemini: true, deepseek: true, openrouter: false, grok: false, groq: false, openai: false
  });
});

test('routes text requests to DeepSeek using the legacy model and payload contract', async () => {
  let calledUrl = '';
  const gateway = createModelGateway({
    env: { DEEPSEEK_API_KEY: 'test-key' },
    fetchImpl: async (url, options) => {
      calledUrl = url;
      const body = JSON.parse(options.body);
      assert.equal(body.model, 'deepseek-flash');
      assert.equal(body.messages[1].content, 'Hello');
      assert.deepEqual(body.thinking, { type: 'disabled' });
      return response(200, { choices: [{ message: { content: 'DeepSeek reply' } }] });
    }
  });
  const result = await gateway.complete({
    systemPrompt: 'Be concise',
    messages: [{ role: 'user', content: 'Hello' }],
    maxTokens: 500,
    routeHint: 'deepseek'
  });
  assert.equal(calledUrl, 'https://api.deepseek.com/chat/completions');
  assert.equal(result.text, 'DeepSeek reply');
  assert.equal(result.provider, 'DeepSeek (deepseek-flash)');
});

test('keeps legacy image priority and never routes images to DeepSeek', async () => {
  const called = [];
  const gateway = createModelGateway({
    env: { GEMINI_API_KEY: 'gemini-key', DEEPSEEK_API_KEY: 'deep-key', OPENAI_API_KEY: 'openai-key' },
    fetchImpl: async url => {
      called.push(String(url));
      if (String(url).includes('generativelanguage.googleapis.com')) return response(404, { error: 'model unavailable' });
      return response(200, { choices: [{ message: { content: 'Image understood' } }] });
    }
  });
  const result = await gateway.complete({
    systemPrompt: '',
    messages: [{ role: 'user', content: 'Describe this' }],
    imageObj: { base64: 'aGVsbG8=', mimeType: 'image/jpeg' },
    maxTokens: 500,
    routeHint: 'deepseek'
  });
  assert.equal(result.text, 'Image understood');
  assert.equal(called.length, 5);
  assert.ok(called.slice(0, 4).every(url => url.includes('generativelanguage.googleapis.com')));
  assert.match(called[4], /api\.openai\.com/);
});

test('routes image input to Gemini using inline image data', async () => {
  let sentBody;
  const gateway = createModelGateway({
    env: { GEMINI_API_KEY: 'test-key' },
    fetchImpl: async (_url, options) => {
      sentBody = JSON.parse(options.body);
      return response(200, { candidates: [{ content: { parts: [{ text: 'A cat' }] } }] });
    }
  });
  const result = await gateway.complete({
    systemPrompt: '',
    messages: [{ role: 'user', content: 'Describe it' }],
    imageObj: { base64: 'aGVsbG8=', mimeType: 'image/jpeg' },
    maxTokens: 500,
    routeHint: 'auto'
  });
  assert.equal(result.text, 'A cat');
  assert.deepEqual(sentBody.contents[0].parts[1], {
    inline_data: { mime_type: 'image/jpeg', data: 'aGVsbG8=' }
  });
});

test('routes base64 images to OpenAI-compatible vision providers only', async () => {
  let sentBody;
  const gateway = createModelGateway({
    env: { GROQ_API_KEY: 'groq-key', OPENAI_API_KEY: 'openai-key' },
    fetchImpl: async (url, options) => {
      assert.match(url, /api\.openai\.com/);
      sentBody = JSON.parse(options.body);
      return response(200, { choices: [{ message: { content: 'Vision answer' } }] });
    }
  });
  const result = await gateway.complete({
    systemPrompt: '',
    messages: [{ role: 'user', content: 'What is this?' }],
    imageObj: { base64: 'aGVsbG8=', mimeType: 'image/png' },
    maxTokens: 500,
    routeHint: 'auto'
  });
  assert.equal(result.text, 'Vision answer');
  assert.equal(sentBody.messages[0].content[1].type, 'image_url');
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
    routeHint: 'grok'
  });
  assert.equal(result.text, 'Recovered');
  assert.equal(result.provider, 'OpenAI');
  assert.equal(called.length, 2);
});

test('returns a clear unavailable status when no compatible provider is configured', async () => {
  const gateway = createModelGateway({ env: {}, fetchImpl: async () => response(500, {}) });
  await assert.rejects(
    gateway.complete({ systemPrompt: '', messages: [{ role: 'user', content: 'Hi' }], maxTokens: 500, routeHint: 'auto' }),
    error => error.statusCode === 503
  );
});
