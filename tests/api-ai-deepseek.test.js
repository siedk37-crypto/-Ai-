const test = require('node:test');
const assert = require('node:assert/strict');
const handler = require('../api/ai');

function mockResponse() {
  return {
    statusCode: 200,
    headers: {},
    body: null,
    setHeader(name, value) { this.headers[name.toLowerCase()] = value; },
    status(code) { this.statusCode = code; return this; },
    json(value) { this.body = value; return this; },
    end() { return this; }
  };
}

test('status reports DeepSeek key presence without exposing the key', async () => {
  const previous = process.env.Deep;
  process.env.Deep = 'test-deepseek-secret';
  try {
    const res = mockResponse();
    await handler({ method: 'POST', headers: {}, body: { action: 'status' } }, res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.providers.deepseek, true);
    assert.equal(JSON.stringify(res.body).includes('test-deepseek-secret'), false);
  } finally {
    if (previous === undefined) delete process.env.Deep;
    else process.env.Deep = previous;
  }
});

test('DeepSeek route uses the server-side key and returns provider output', async () => {
  const previous = {
    Deep: process.env.Deep,
    DEEPSEEK_API_KEY: process.env.DEEPSEEK_API_KEY,
    GEMINI_API_KEY: process.env.GEMINI_API_KEY,
    XAI_API_KEY: process.env.XAI_API_KEY,
    GROK_API_KEY: process.env.GROK_API_KEY,
    GROQ_API_KEY: process.env.GROQ_API_KEY,
    OPENAI_API_KEY: process.env.OPENAI_API_KEY,
    OPENROUTER_API_KEY: process.env.OPENROUTER_API_KEY
  };
  const originalFetch = global.fetch;
  let requestedUrl = '';
  let requestedOptions = null;
  process.env.Deep = 'server-only-deepseek-key';
  for (const key of ['DEEPSEEK_API_KEY','GEMINI_API_KEY','XAI_API_KEY','GROK_API_KEY','GROQ_API_KEY','OPENAI_API_KEY','OPENROUTER_API_KEY']) delete process.env[key];
  global.fetch = async (url, options) => {
    requestedUrl = String(url);
    requestedOptions = options;
    return {
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ choices: [{ message: { content: 'DeepSeek test response' } }] })
    };
  };
  try {
    const res = mockResponse();
    await handler({
      method: 'POST',
      headers: { 'x-forwarded-for': '127.0.0.2' },
      body: {
        action: 'chat',
        routeHint: 'deepseek',
        systemPrompt: 'Be concise.',
        userPrompt: 'Test request',
        maxTokens: 100
      }
    }, res);
    assert.equal(requestedUrl, 'https://api.deepseek.com/chat/completions');
    assert.equal(requestedOptions.headers.Authorization, 'Bearer server-only-deepseek-key');
    assert.equal(JSON.parse(requestedOptions.body).model, 'deepseek-flash');
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.text, 'DeepSeek test response');
    assert.equal(res.body.provider, 'DeepSeek (deepseek-flash)');
  } finally {
    global.fetch = originalFetch;
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});
