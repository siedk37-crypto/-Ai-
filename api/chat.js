'use strict';

const { isSameOrigin } = require('../server/owner-session');
const { createChatEngine } = require('../server/chat-engine');
const { ChatInputError } = require('../server/chat-engine/contracts');

const engine = createChatEngine();
const RATE_LIMIT = 30;
const RATE_WINDOW_MS = 60_000;
const MAX_BODY_CHARS = 12 * 1024 * 1024;

function isRateLimited(req) {
  const now = Date.now();
  const clientKey = String(req.headers['x-forwarded-for'] || req.headers['x-real-ip'] || 'unknown')
    .split(',')[0].trim();
  globalThis.__sadeemChatRateLimit ||= new Map();
  const store = globalThis.__sadeemChatRateLimit;
  const entry = store.get(clientKey) || { start: now, count: 0 };
  if (now - entry.start > RATE_WINDOW_MS) {
    entry.start = now;
    entry.count = 0;
  }
  entry.count += 1;
  store.set(clientKey, entry);
  if (store.size > 5000) {
    for (const [key, value] of store) {
      if (now - value.start > RATE_WINDOW_MS) store.delete(key);
    }
  }
  return entry.count > RATE_LIMIT;
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');

  const origin = String(req.headers.origin || '');
  const allowedOrigins = String(process.env.SADEEM_ALLOWED_ORIGINS || '')
    .split(',').map(value => value.trim()).filter(Boolean);
  const allowedOrigin = !origin || allowedOrigins.includes(origin) || isSameOrigin(req);
  if (origin && allowedOrigins.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  }

  if (req.method === 'OPTIONS') {
    res.setHeader('Allow', 'POST, OPTIONS');
    if (!allowedOrigin) return res.status(403).end();
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    return res.status(204).end();
  }
  if (!allowedOrigin) return res.status(403).json({ ok: false, error: 'طلب غير موثوق المصدر.' });

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST, OPTIONS');
    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  }

  if (isRateLimited(req)) {
    return res.status(429).json({ ok: false, error: 'طلبات كثيرة. انتظر دقيقة ثم حاول مرة أخرى.' });
  }

  // Keep the new engine dormant until an operator explicitly enables it.
  if (process.env.SADEEM_CHAT_ENGINE_ENABLED !== 'true') {
    return res.status(404).json({ ok: false, error: 'Chat Engine is not enabled' });
  }

  let body;
  try {
    if (typeof req.body === 'string') {
      if (req.body.length > MAX_BODY_CHARS) {
        return res.status(413).json({ ok: false, error: 'Request body is too large' });
      }
      body = JSON.parse(req.body || '{}');
    } else {
      body = req.body || {};
    }
  } catch (_) {
    return res.status(400).json({ ok: false, error: 'Invalid JSON request body' });
  }

  if (body.action === 'status') {
    return res.status(200).json({ ok: true, providers: engine.getStatus() });
  }

  const controller = new AbortController();
  const abortRequest = () => controller.abort(new Error('Client disconnected'));
  req.once('aborted', abortRequest);
  res.once('close', () => {
    if (!res.writableEnded) abortRequest();
  });

  try {
    const result = await engine.run(body, { signal: controller.signal });
    return res.status(200).json(result);
  } catch (error) {
    if (controller.signal.aborted || res.writableEnded) return;
    if (error instanceof ChatInputError) {
      return res.status(error.statusCode).json({ ok: false, error: error.message });
    }
    const status = Number.isInteger(error.statusCode) ? error.statusCode : 502;
    return res.status(status).json({
      ok: false,
      error: error.message || 'تعذر إكمال طلب المحادثة.'
    });
  } finally {
    req.removeListener('aborted', abortRequest);
  }
};
