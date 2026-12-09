'use strict';

const crypto = require('node:crypto');

const COOKIE_NAME = 'sadeem_owner_session';
const SESSION_SECONDS = 8 * 60 * 60;

function safeEqual(a, b) {
  const left = Buffer.from(String(a || ''), 'utf8');
  const right = Buffer.from(String(b || ''), 'utf8');
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

function verifyPassword(password, encodedHash) {
  const parts = String(encodedHash || '').split('$');
  if (parts.length !== 5 || parts[0] !== 'pbkdf2' || parts[1] !== 'sha256') return false;
  const iterations = Number(parts[2]);
  if (!Number.isInteger(iterations) || iterations < 100000 || iterations > 1000000) return false;
  try {
    const salt = Buffer.from(parts[3], 'base64url');
    const expected = Buffer.from(parts[4], 'base64url');
    if (salt.length < 16 || expected.length !== 32) return false;
    const actual = crypto.pbkdf2Sync(String(password), salt, iterations, 32, 'sha256');
    return crypto.timingSafeEqual(actual, expected);
  } catch (_) {
    return false;
  }
}

function sign(payload, secret) {
  return crypto.createHmac('sha256', secret).update(payload).digest('base64url');
}

function createSession(secret, now = Date.now()) {
  if (typeof secret !== 'string' || secret.length < 32) throw new Error('Session secret is not configured.');
  const payload = Buffer.from(JSON.stringify({
    iat: Math.floor(now / 1000),
    exp: Math.floor(now / 1000) + SESSION_SECONDS,
    nonce: crypto.randomBytes(16).toString('base64url')
  })).toString('base64url');
  return payload + '.' + sign(payload, secret);
}

function verifySession(cookieValue, secret, now = Date.now()) {
  if (typeof secret !== 'string' || secret.length < 32 || typeof cookieValue !== 'string') return false;
  const parts = cookieValue.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return false;
  if (!safeEqual(sign(parts[0], secret), parts[1])) return false;
  try {
    const data = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
    const current = Math.floor(now / 1000);
    return Number.isInteger(data.iat) && Number.isInteger(data.exp)
      && data.iat <= current + 60 && data.exp > current
      && data.exp - data.iat <= SESSION_SECONDS && typeof data.nonce === 'string';
  } catch (_) {
    return false;
  }
}

function getCookie(req, name = COOKIE_NAME) {
  const header = String(req.headers.cookie || '');
  for (const item of header.split(';')) {
    const index = item.indexOf('=');
    if (index < 0) continue;
    if (item.slice(0, index).trim() === name) return item.slice(index + 1).trim();
  }
  return '';
}

function isSameOrigin(req) {
  const headers = req && req.headers && typeof req.headers === 'object' ? req.headers : {};
  const origin = String(headers.origin || '');
  const host = String(headers['x-forwarded-host'] || headers.host || '').split(',')[0].trim();
  if (!origin || !host) return false;
  try {
    return new URL(origin).host.toLowerCase() === host.toLowerCase();
  } catch (_) {
    return false;
  }
}

function setSessionCookie(res, value) {
  res.setHeader('Set-Cookie',
    COOKIE_NAME + '=' + value + '; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=' + SESSION_SECONDS);
}

function clearSessionCookie(res) {
  res.setHeader('Set-Cookie',
    COOKIE_NAME + '=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0');
}

function isOwnerRequest(req) {
  const secret = String(process.env.SADEEM_SESSION_SECRET || '');
  return verifySession(getCookie(req), secret);
}

module.exports = {
  COOKIE_NAME,
  SESSION_SECONDS,
  verifyPassword,
  createSession,
  verifySession,
  getCookie,
  isSameOrigin,
  setSessionCookie,
  clearSessionCookie,
  isOwnerRequest
};
