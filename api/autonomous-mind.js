'use strict';

const crypto = require('node:crypto');

const { createAutonomousMindClient, AutonomousMindError } = require('../server/autonomous-mind/client');

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  }

  const expectedSecret = String(process.env.SADEEM_EXECUTION_SECRET || '');
  if (!expectedSecret) {
    return res.status(503).json({ ok: false, error: 'Execution endpoint is not configured.' });
  }

  let body;
  try {
    body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
  } catch (_) {
    return res.status(400).json({ ok: false, error: 'Invalid JSON request body' });
  }

  const suppliedSecret = typeof body.execution_pin === 'string' ? body.execution_pin : '';
  // Hash to a fixed-size digest before timingSafeEqual so length mismatches cannot throw.
  const expectedDigest = crypto.createHash('sha256').update(expectedSecret, 'utf8').digest();
  const suppliedDigest = crypto.createHash('sha256').update(suppliedSecret, 'utf8').digest();
  const pinMatches = crypto.timingSafeEqual(expectedDigest, suppliedDigest)
    && suppliedSecret.length > 0
    && suppliedSecret.length <= 256;
  if (!pinMatches) {
    return res.status(401).json({ ok: false, error: 'رمز تنفيذ الهدف غير صحيح.' });
  }

  const { execution_pin: _executionPin, ...executionRequest } = body;

  try {
    const client = createAutonomousMindClient();
    const result = await client.executeGoal(executionRequest);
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
