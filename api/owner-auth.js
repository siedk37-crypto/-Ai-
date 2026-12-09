'use strict';

const {
  verifyPassword,
  createSession,
  isSameOrigin,
  setSessionCookie,
  clearSessionCookie,
  isOwnerRequest
} = require('../server/owner-session');

const attempts = new Map();
const WINDOW_MS = 15 * 60 * 1000;
const MAX_ATTEMPTS = 5;

function getClientKey(req) {
  return String(req.headers['x-forwarded-for'] || req.headers['x-real-ip'] || 'unknown')
    .split(',')[0].trim().slice(0, 100);
}

function parseBody(req) {
  if (typeof req.body === 'string') return JSON.parse(req.body || '{}');
  return req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');

  if (req.method === 'GET') {
    return res.status(200).json({ ok: true, authenticated: isOwnerRequest(req) });
  }
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST');
    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  }
  if (!isSameOrigin(req)) return res.status(403).json({ ok: false, error: 'طلب غير موثوق المصدر.' });

  let body;
  try { body = parseBody(req); }
  catch (_) { return res.status(400).json({ ok: false, error: 'بيانات الطلب غير صالحة.' }); }

  if (body.action === 'logout') {
    clearSessionCookie(res);
    return res.status(200).json({ ok: true, authenticated: false });
  }

  if (body.action !== 'login') return res.status(400).json({ ok: false, error: 'إجراء غير مدعوم.' });

  const now = Date.now();
  const key = getClientKey(req);
  const entry = attempts.get(key) || { start: now, count: 0 };
  if (now - entry.start >= WINDOW_MS) { entry.start = now; entry.count = 0; }
  if (entry.count >= MAX_ATTEMPTS) {
    return res.status(429).json({ ok: false, error: 'محاولات كثيرة. انتظر 15 دقيقة ثم حاول مجددًا.' });
  }
  entry.count += 1;
  attempts.set(key, entry);
  if (attempts.size > 2000) {
    for (const [client, value] of attempts) if (now - value.start >= WINDOW_MS) attempts.delete(client);
  }

  const passwordHash = String(process.env.SADEEM_OWNER_PASSWORD_HASH || '');
  const sessionSecret = String(process.env.SADEEM_SESSION_SECRET || '');
  if (!passwordHash || sessionSecret.length < 32) {
    return res.status(503).json({ ok: false, error: 'إعداد دخول المالك غير مكتمل على الخادم.' });
  }

  const password = typeof body.password === 'string' ? body.password : '';
  if (password.length < 12 || password.length > 256 || !verifyPassword(password, passwordHash)) {
    return res.status(401).json({ ok: false, error: 'كلمة المرور غير صحيحة.' });
  }

  attempts.delete(key);
  try {
    setSessionCookie(res, createSession(sessionSecret));
    return res.status(200).json({ ok: true, authenticated: true });
  } catch (_) {
    return res.status(503).json({ ok: false, error: 'تعذر إنشاء جلسة آمنة.' });
  }
};
