'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { validateExecutionResult } = require('../../server/autonomous-mind/plan-schema');
const { createAutonomousMindClient } = require('../../server/autonomous-mind/client');

const valid = {
  episode_id: 'ep-1',
  goal_id: 'goal-1',
  plan_id: 'plan-1',
  evaluation: { success: true, score: 1, completed_steps: 1, total_steps: 1 },
  steps: [{ step_index: 0, tool_name: 'math_evaluate', status: 'completed', output: 4 }]
};

test('schema accepts a valid execution result and returns a safe normalized object', () => {
  const result = validateExecutionResult(valid);
  assert.equal(result.episode_id, 'ep-1');
  assert.equal(result.plan_id, 'plan-1');
  assert.equal(result.steps.length, 1);
});

test('schema rejects missing identifiers, malformed evaluation, and malformed steps', () => {
  assert.throws(() => validateExecutionResult({ ...valid, episode_id: '' }), /episode_id/);
  assert.throws(() => validateExecutionResult({ ...valid, evaluation: { success: 'yes', score: 1 } }), /evaluation/);
  assert.throws(() => validateExecutionResult({ ...valid, steps: [{}] }), /steps/);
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
  const previousUrl = process.env.AUTONOMOUS_MIND_API_URL;
  const previousToken = process.env.AUTONOMOUS_MIND_API_TOKEN;
  const previousBypass = process.env.AUTONOMOUS_MIND_VERCEL_BYPASS;
  const previousPin = process.env.SADEEM_EXECUTION_SECRET;
  const previousFetch = global.fetch;
  process.env.AUTONOMOUS_MIND_API_URL = 'https://mind.example';
  process.env.AUTONOMOUS_MIND_API_TOKEN = 'server-secret';
  process.env.AUTONOMOUS_MIND_VERCEL_BYPASS = 'vercel-server-secret';
  process.env.SADEEM_EXECUTION_SECRET = 'user-pin-secret';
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
    await handler({ method: 'POST', body: { objective: 'calculate 2 + 2', execution_pin: 'user-pin-secret' } }, response);
    assert.equal(response.statusCode, 200);
    assert.equal(response.body.ok, true);
    assert.equal(response.body.result.plan_id, 'plan-1');
    assert.equal(response.headers['Cache-Control'], 'no-store');
    assert.equal(upstreamHeaders['x-vercel-protection-bypass'], 'vercel-server-secret');
    assert.deepEqual(upstreamBody, { objective: 'calculate 2 + 2', context: {}, max_steps: 6 });
  } finally {
    global.fetch = previousFetch;
    if (previousUrl === undefined) delete process.env.AUTONOMOUS_MIND_API_URL;
    else process.env.AUTONOMOUS_MIND_API_URL = previousUrl;
    if (previousToken === undefined) delete process.env.AUTONOMOUS_MIND_API_TOKEN;
    else process.env.AUTONOMOUS_MIND_API_TOKEN = previousToken;
    if (previousBypass === undefined) delete process.env.AUTONOMOUS_MIND_VERCEL_BYPASS;
    else process.env.AUTONOMOUS_MIND_VERCEL_BYPASS = previousBypass;
    if (previousPin === undefined) delete process.env.SADEEM_EXECUTION_SECRET;
    else process.env.SADEEM_EXECUTION_SECRET = previousPin;
  }
});


test('chat UI exposes explicit one-shot execution and preserves ordinary chat as default', () => {
  const html = fs.readFileSync(path.join(__dirname, '../../index.html'), 'utf8');
  assert.match(html, /id="autonomousMindBtn"/);
  assert.match(html, /id="executionPinInput"/);
  assert.match(html, /execution_pin: executionPin/);
  assert.match(html, /state\.autonomousMindMode = false/);
  assert.match(html, /fetch\('\/api\/autonomous-mind'/);
  assert.match(html, /evaluation\.success/);
  const scripts = html.split('<script>').slice(1).map(block => block.split('</script>')[0]).filter(Boolean);
  assert.ok(scripts.length > 0, 'expected inline scripts in index.html');
  for (const script of scripts) new vm.Script(script);
});


test('API handler fails closed when execution secret is missing', async () => {
  const handler = require('../../api/autonomous-mind');
  const previous = process.env.SADEEM_EXECUTION_SECRET;
  delete process.env.SADEEM_EXECUTION_SECRET;
  const response = {
    headers: {},
    setHeader(name, value) { this.headers[name] = value; },
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; }
  };
  try {
    await handler({ method: 'POST', body: { objective: 'valid objective', execution_pin: 'anything' } }, response);
    assert.equal(response.statusCode, 503);
    assert.equal(response.body.ok, false);
  } finally {
    if (previous === undefined) delete process.env.SADEEM_EXECUTION_SECRET;
    else process.env.SADEEM_EXECUTION_SECRET = previous;
  }
});

test('API handler rejects missing and incorrect execution PINs before upstream calls', async () => {
  const handler = require('../../api/autonomous-mind');
  const previous = process.env.SADEEM_EXECUTION_SECRET;
  const previousFetch = global.fetch;
  process.env.SADEEM_EXECUTION_SECRET = 'correct-pin';
  let upstreamCalls = 0;
  global.fetch = async () => { upstreamCalls += 1; throw new Error('must not be called'); };
  const makeResponse = () => ({
    headers: {},
    setHeader(name, value) { this.headers[name] = value; },
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; }
  });
  try {
    for (const body of [{ objective: 'valid objective' }, { objective: 'valid objective', execution_pin: 'wrong-pin' }]) {
      const response = makeResponse();
      await handler({ method: 'POST', body }, response);
      assert.equal(response.statusCode, 401);
      assert.equal(response.body.ok, false);
    }
    assert.equal(upstreamCalls, 0);
  } finally {
    global.fetch = previousFetch;
    if (previous === undefined) delete process.env.SADEEM_EXECUTION_SECRET;
    else process.env.SADEEM_EXECUTION_SECRET = previous;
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
