'use strict';

const { createAutonomousMindClient, AutonomousMindError } = require('../server/autonomous-mind/client');

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  }

  let body;
  try {
    body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
  } catch (_) {
    return res.status(400).json({ ok: false, error: 'Invalid JSON request body' });
  }

  try {
    const client = createAutonomousMindClient();
    const result = await client.executeGoal(body);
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
