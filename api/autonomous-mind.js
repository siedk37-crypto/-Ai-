'use strict';

const { createAutonomousMindClient, AutonomousMindError } = require('../server/autonomous-mind/client');
const { isOwnerRequest, isSameOrigin } = require('../server/owner-session');

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  }
  if (!isSameOrigin(req)) {
    return res.status(403).json({ ok: false, error: 'طلب غير موثوق المصدر.' });
  }
  if (!isOwnerRequest(req)) {
    return res.status(401).json({ ok: false, error: 'انتهت جلسة المالك أو لم يتم تسجيل الدخول. سجّل الدخول ثم حاول مجددًا.' });
  }

  let body;
  try {
    body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
  } catch (_) {
    return res.status(400).json({ ok: false, error: 'Invalid JSON request body' });
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return res.status(400).json({ ok: false, error: 'Invalid request body' });
  }

  try {
    const client = createAutonomousMindClient();
    const result = await client.executeGoal({
      objective: body.objective,
      context: body.context,
      max_steps: body.max_steps
    });
    return res.status(200).json({ ok: true, result });
  } catch (error) {
    const status = error instanceof AutonomousMindError && Number.isInteger(error.statusCode)
      ? error.statusCode : 502;
    return res.status(status).json({
      ok: false,
      error: error.message || 'تعذر تنفيذ الهدف عبر العقل المستقل.'
    });
  }
};
