'use strict';

const { validateExecutionResult } = require('./plan-schema');
const { callAutonomousMind } = require('../../api/ai');

class AutonomousMindError extends Error {
  constructor(message, statusCode = 502) {
    super(message);
    this.name = 'AutonomousMindError';
    this.statusCode = statusCode;
  }
}

function createAutonomousMindClient(options = {}) {
  const baseUrl = String(options.baseUrl || process.env.MIND_API_URL || process.env.AUTONOMOUS_MIND_API_URL || '').replace(/\/+$/, '');
  const token = String(options.token || process.env.MIND_API_KEY || process.env.AUTONOMOUS_MIND_API_TOKEN || '');
  const protectionBypass = String(options.protectionBypass || process.env.AUTONOMOUS_MIND_VERCEL_BYPASS || '');
  const fetchImpl = options.fetchImpl || null;
  const timeoutMs = Number.isFinite(options.timeoutMs)
    ? Math.max(1000, Math.min(options.timeoutMs, 120000))
    : 30000;

  async function executeGoal(input) {
    if (!baseUrl || !token) {
      throw new AutonomousMindError('Autonomous Mind service is not configured.', 503);
    }
    if (!input || typeof input.objective !== 'string' || input.objective.trim().length < 3) {
      throw new AutonomousMindError('A valid objective is required.', 400);
    }

    const requestPayload = {
      objective: input.objective.trim(),
      context: input.context && typeof input.context === 'object' && !Array.isArray(input.context) ? input.context : {},
      max_steps: Number.isInteger(input.max_steps) ? Math.max(1, Math.min(input.max_steps, 20)) : 6
    };

    if (!fetchImpl) {
      try {
        const result = await callAutonomousMind('/goals/execute', requestPayload, 'POST');
        return validateExecutionResult(result);
      } catch (error) {
        if (error && error.name === 'AbortError') {
          throw new AutonomousMindError('انتهت مهلة الاتصال بالعقل المستقل. حاول مرة أخرى.', 504);
        }
        const statusCode = /إعدادات العقل المستقل غير مكتملة/.test(error.message) ? 503 : 502;
        throw new AutonomousMindError(error.message || 'Could not reach Autonomous Mind service.', statusCode);
      }
    }

    const headers = { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token };
    if (protectionBypass) headers['x-vercel-protection-bypass'] = protectionBypass;

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    let response;
    try {
      response = await fetchImpl(baseUrl + '/goals/execute', {
        method: 'POST',
        headers,
        signal: controller.signal,
        body: JSON.stringify({
          objective: input.objective.trim(),
          context: input.context && typeof input.context === 'object' && !Array.isArray(input.context) ? input.context : {},
          max_steps: Number.isInteger(input.max_steps) ? Math.max(1, Math.min(input.max_steps, 20)) : 6
        })
      });
    } catch (error) {
      if (error && error.name === 'AbortError') {
        throw new AutonomousMindError('انتهت مهلة الاتصال بالعقل المستقل. حاول مرة أخرى.', 504);
      }
      throw new AutonomousMindError('Could not reach Autonomous Mind service.', 502);
    } finally {
      clearTimeout(timeout);
    }

    const body = await response.json().catch(() => null);
    if (!response.ok) {
      const code = response.status === 401 || response.status === 403 ? 502 : response.status;
      throw new AutonomousMindError(
        body && typeof body.detail === 'string' ? body.detail : 'Autonomous Mind request failed.',
        code
      );
    }
    return validateExecutionResult(body);
  }

  return { executeGoal };
}

module.exports = { createAutonomousMindClient, AutonomousMindError };
