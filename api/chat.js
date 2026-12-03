'use strict';

const { createChatEngine } = require('../server/chat-engine');
const { ChatInputError } = require('../server/chat-engine/contracts');

const engine = createChatEngine();

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');

  if (req.method === 'OPTIONS') {
    res.setHeader('Allow', 'POST, OPTIONS');
    return res.status(204).end();
  }
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST, OPTIONS');
    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  }

  // Keep the new engine dormant until an operator explicitly enables it.
  if (process.env.SADEEM_CHAT_ENGINE_ENABLED !== 'true') {
    return res.status(404).json({ ok: false, error: 'Chat Engine is not enabled' });
  }

  let body;
  try {
    body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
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
