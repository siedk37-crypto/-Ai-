'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { validateExecutionResult } = require('../../server/autonomous-mind/plan-schema');
const { createAutonomousMindClient } = require('../../server/autonomous-mind/client');
const { createSession } = require('../../server/owner-session');

const valid = {
  episode_id: 'ep-1',
  goal_id: 'goal-1',
  plan_id: 'plan-1',
  evaluation: { success: true, score: 1, completed_steps: 1, total_steps: 1 },
  formatted_response: {
    language: 'ar', title: 'نتائج البحث', intro: 'ملخص عربي',
    items: [{ title: 'خبر', summary: 'ملخص الخبر', published_date: '2026-12-09', url: 'https://example.com/news' }],
    conclusion: 'الخلاصة', translated: true, note: '', source_count: 1
  },
  steps: [{ step_index: 0, tool_name: 'math_evaluate', status: 'completed', output: 4 }]
};

test('schema accepts a valid execution result and returns a safe normalized object', () => {
  const result = validateExecutionResult(valid);
  assert.equal(result.episode_id, 'ep-1');
  assert.equal(result.plan_id, 'plan-1');
  assert.equal(result.steps.length, 1);
  assert.equal(result.formatted_response.language, 'ar');
  assert.equal(result.formatted_response.items[0].url, 'https://example.com/news');
});

test('schema rejects missing identifiers, malformed evaluation, and malformed steps', () => {
  assert.throws(() => validateExecutionResult({ ...valid, episode_id: '' }), /episode_id/);
  assert.throws(() => validateExecutionResult({ ...valid, evaluation: { success: 'yes', score: 1 } }), /evaluation/);
  assert.throws(() => validateExecutionResult({ ...valid, steps: [{}] }), /steps/);
});

test('schema rejects unsafe formatted source URLs and malformed Arabic response payloads', () => {
  const unsafe = { ...valid, formatted_response: { ...valid.formatted_response,
    items: [{ ...valid.formatted_response.items[0], url: 'javascript:alert(1)' }]
  } };
  assert.throws(() => validateExecutionResult(unsafe), /formatted source/);
  assert.throws(() => validateExecutionResult({ ...valid, formatted_response: { language: 'en', items: [] } }), /formatted_response/);
});

test('client sends server-side bearer credentials and normalized JSON request', async () => {
  let captured;
  const client = createAutonomousMindClient({
    baseUrl: 'https://mind.example/',
    token: 'secret-test-token',
    protectionBypass: 'vercel-bypass-test',
    fetchImpl: async (url, options) => {
      captured = { url, options };
      return { ok: true, status: 200, json: async () => valid };
    }
  });
  const result = await client.executeGoal({ objective: '  calculate 2 + 2  ', max_steps: 99 });
  assert.equal(captured.url, 'https://mind.example/goals/execute');
  assert.equal(captured.options.headers.Authorization, 'Bearer secret-test-token');
  assert.equal(captured.options.headers['x-vercel-protection-bypass'], 'vercel-bypass-test');
  assert.deepEqual(JSON.parse(captured.options.body), {
    objective: 'calculate 2 + 2', context: {}, max_steps: 20
  });
  assert.equal(result.plan_id, 'plan-1');
});

test('client rejects unconfigured service and malformed upstream JSON', async () => {
  await assert.rejects(
    createAutonomousMindClient({ baseUrl: '', token: '' }).executeGoal({ objective: 'valid objective' }),
    /not configured/
  );
  const malformed = createAutonomousMindClient({
    baseUrl: 'https://mind.example',
    token: 'secret',
    fetchImpl: async () => ({ ok: true, status: 200, json: async () => ({ episode_id: 'missing' }) })
  });
  await assert.rejects(malformed.executeGoal({ objective: 'valid objective' }), /plan_id/);
});


test('API handler exposes the bridge through POST and returns normalized JSON', async () => {
  const handler = require('../../api/autonomous-mind');
  const previousUrl = process.env.MIND_API_URL;
  const previousToken = process.env.MIND_API_KEY;
  const previousLegacyUrl = process.env.AUTONOMOUS_MIND_API_URL;
  const previousLegacyToken = process.env.AUTONOMOUS_MIND_API_TOKEN;
  const previousBypass = process.env.AUTONOMOUS_MIND_VERCEL_BYPASS;
  const previousSessionSecret = process.env.SADEEM_SESSION_SECRET;
  const previousFetch = global.fetch;
  process.env.MIND_API_URL = 'https://mind.example';
  process.env.MIND_API_KEY = 'server-secret';
  process.env.AUTONOMOUS_MIND_VERCEL_BYPASS = 'vercel-server-secret';
  process.env.SADEEM_SESSION_SECRET = 'test-session-secret-that-is-at-least-32-chars-long';
  const ownerCookie = 'sadeem_owner_session=' + createSession(process.env.SADEEM_SESSION_SECRET);
  let upstreamBody;
  let upstreamHeaders;
  global.fetch = async (_url, options) => {
    upstreamBody = JSON.parse(options.body);
    upstreamHeaders = options.headers;
    return { ok: true, status: 200, json: async () => valid };
  };

  const response = {
    headers: {},
    statusCode: 200,
    setHeader(name, value) { this.headers[name] = value; },
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; }
  };

  try {
    await handler({ method: 'POST', headers: { origin: 'https://sadeem-ai.vercel.app', host: 'sadeem-ai.vercel.app', cookie: ownerCookie }, body: { objective: 'calculate 2 + 2' } }, response);
    assert.equal(response.statusCode, 200);
    assert.equal(response.body.ok, true);
    assert.equal(response.body.result.plan_id, 'plan-1');
    assert.equal(response.headers['Cache-Control'], 'no-store');
    assert.equal(upstreamHeaders.Authorization, 'Bearer server-secret');
    assert.equal(upstreamHeaders['X-API-Key'], 'server-secret');
    assert.deepEqual(upstreamBody, { objective: 'calculate 2 + 2', context: {}, max_steps: 6 });
  } finally {
    global.fetch = previousFetch;
    if (previousUrl === undefined) delete process.env.MIND_API_URL;
    else process.env.MIND_API_URL = previousUrl;
    if (previousToken === undefined) delete process.env.MIND_API_KEY;
    else process.env.MIND_API_KEY = previousToken;
    if (previousLegacyUrl === undefined) delete process.env.AUTONOMOUS_MIND_API_URL;
    else process.env.AUTONOMOUS_MIND_API_URL = previousLegacyUrl;
    if (previousLegacyToken === undefined) delete process.env.AUTONOMOUS_MIND_API_TOKEN;
    else process.env.AUTONOMOUS_MIND_API_TOKEN = previousLegacyToken;
    if (previousBypass === undefined) delete process.env.AUTONOMOUS_MIND_VERCEL_BYPASS;
    else process.env.AUTONOMOUS_MIND_VERCEL_BYPASS = previousBypass;
    if (previousSessionSecret === undefined) delete process.env.SADEEM_SESSION_SECRET;
    else process.env.SADEEM_SESSION_SECRET = previousSessionSecret;
  }
});


test('chat UI exposes explicit one-shot execution and preserves ordinary chat as default', () => {
  const html = fs.readFileSync(path.join(__dirname, '../../index.html'), 'utf8');
  assert.match(html, /id="autonomousMindBtn"/);
  assert.match(html, /id="ownerLoginModal"/);
  assert.match(html, /fetch\('\/api\/owner-auth'/);
  assert.doesNotMatch(html, /executionPinInput|execution_pin: executionPin|رمز التنفيذ/);
  assert.match(html, /state\.autonomousMindMode = false/);
  assert.match(html, /fetch\('\/api\/autonomous-mind'/);
  assert.match(html, /evaluation\.success/);
  assert.match(html, /formattedResponse\.items/);
  assert.match(html, /فتح المصدر الأصلي/);
  const scripts = html.split('<script>').slice(1).map(block => block.split('</script>')[0]).filter(Boolean);
  assert.ok(scripts.length > 0, 'expected inline scripts in index.html');
  for (const script of scripts) new vm.Script(script);
});


test('API handler rejects unauthenticated and cross-origin requests before upstream calls', async () => {
  const handler = require('../../api/autonomous-mind');
  const previousSecret = process.env.SADEEM_SESSION_SECRET;
  const previousFetch = global.fetch;
  process.env.SADEEM_SESSION_SECRET = 'test-session-secret-that-is-at-least-32-chars-long';
  let upstreamCalls = 0;
  global.fetch = async () => { upstreamCalls += 1; throw new Error('must not be called'); };
  const makeResponse = () => ({
    headers: {},
    setHeader(name, value) { this.headers[name] = value; },
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; }
  });
  try {
    const unauthenticated = makeResponse();
    await handler({ method: 'POST', headers: { origin: 'https://sadeem-ai.vercel.app', host: 'sadeem-ai.vercel.app' }, body: { objective: 'valid objective' } }, unauthenticated);
    assert.equal(unauthenticated.statusCode, 401);

    const crossOrigin = makeResponse();
    await handler({ method: 'POST', headers: { origin: 'https://attacker.example', host: 'sadeem-ai.vercel.app' }, body: { objective: 'valid objective' } }, crossOrigin);
    assert.equal(crossOrigin.statusCode, 403);
    assert.equal(upstreamCalls, 0);
  } finally {
    global.fetch = previousFetch;
    if (previousSecret === undefined) delete process.env.SADEEM_SESSION_SECRET;
    else process.env.SADEEM_SESSION_SECRET = previousSecret;
  }
});


test('client aborts a stalled request and reports a gateway timeout', async () => {
  const client = createAutonomousMindClient({
    baseUrl: 'https://mind.example',
    token: 'secret',
    timeoutMs: 1000,
    fetchImpl: (_url, options) => new Promise((_resolve, reject) => {
      options.signal.addEventListener('abort', () => {
        const error = new Error('aborted');
        error.name = 'AbortError';
        reject(error);
      }, { once: true });
    })
  });
  await assert.rejects(
    client.executeGoal({ objective: 'valid objective' }),
    error => error.statusCode === 504 && /مهلة الاتصال/.test(error.message)
  );
});


test('callAutonomousMind sends both server-side auth headers and returns JSON', async () => {
  const { callAutonomousMind } = require('../../api/ai');
  const previousUrl = process.env.MIND_API_URL;
  const previousKey = process.env.MIND_API_KEY;
  const previousFetch = global.fetch;
  process.env.MIND_API_URL = 'https://mind.example/';
  process.env.MIND_API_KEY = 'server-only-key';
  let captured;
  global.fetch = async (url, options) => {
    captured = { url, options };
    return { ok: true, status: 200, json: async () => ({ accepted: true }) };
  };
  try {
    const result = await callAutonomousMind('/goals/execute', { objective: 'test objective' }, 'POST');
    assert.equal(captured.url, 'https://mind.example/goals/execute');
    assert.equal(captured.options.headers.Authorization, 'Bearer server-only-key');
    assert.equal(captured.options.headers['X-API-Key'], 'server-only-key');
    assert.deepEqual(JSON.parse(captured.options.body), { objective: 'test objective' });
    assert.deepEqual(result, { accepted: true });
  } finally {
    global.fetch = previousFetch;
    if (previousUrl === undefined) delete process.env.MIND_API_URL;
    else process.env.MIND_API_URL = previousUrl;
    if (previousKey === undefined) delete process.env.MIND_API_KEY;
    else process.env.MIND_API_KEY = previousKey;
  }
});

test('callAutonomousMind fails closed on missing configuration and rejects auth failures', async () => {
  const { callAutonomousMind } = require('../../api/ai');
  const previousUrl = process.env.MIND_API_URL;
  const previousKey = process.env.MIND_API_KEY;
  const previousFetch = global.fetch;
  delete process.env.MIND_API_URL;
  delete process.env.MIND_API_KEY;
  await assert.rejects(callAutonomousMind('/goals/execute', {}), /إعدادات العقل المستقل غير مكتملة/);
  process.env.MIND_API_URL = 'https://mind.example';
  process.env.MIND_API_KEY = 'bad-key';
  global.fetch = async () => ({ ok: false, status: 401, json: async () => ({}) });
  try {
    await assert.rejects(callAutonomousMind('/goals/execute', {}), /فشل التحقق من مفتاح العقل المستقل/);
  } finally {
    global.fetch = previousFetch;
    if (previousUrl === undefined) delete process.env.MIND_API_URL;
    else process.env.MIND_API_URL = previousUrl;
    if (previousKey === undefined) delete process.env.MIND_API_KEY;
    else process.env.MIND_API_KEY = previousKey;
  }
});

test('callAutonomousMind permits only bounded episode limits and method-path pairs', async () => {
  const { callAutonomousMind } = require('../../api/ai');
  const previousUrl = process.env.MIND_API_URL;
  const previousKey = process.env.MIND_API_KEY;
  const previousFetch = global.fetch;
  process.env.MIND_API_URL = 'https://mind.example';
  process.env.MIND_API_KEY = 'server-only-key';
  let capturedUrl = '';
  global.fetch = async (url) => {
    capturedUrl = String(url);
    return { ok: true, status: 200, json: async () => [] };
  };
  try {
    await callAutonomousMind('/episodes?limit=10', null, 'GET');
    assert.equal(capturedUrl, 'https://mind.example/episodes?limit=10');
    await assert.rejects(callAutonomousMind('/episodes?limit=101', null, 'GET'), /بين 1 و100/);
    await assert.rejects(callAutonomousMind('/goals/execute', null, 'GET'), /غير مسموح/);
    await assert.rejects(callAutonomousMind('/policy?debug=true', null, 'GET'), /غير مسموح/);
  } finally {
    global.fetch = previousFetch;
    if (previousUrl === undefined) delete process.env.MIND_API_URL;
    else process.env.MIND_API_URL = previousUrl;
    if (previousKey === undefined) delete process.env.MIND_API_KEY;
    else process.env.MIND_API_KEY = previousKey;
  }
});
