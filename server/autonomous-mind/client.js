'use strict';

const { validateExecutionResult } = require('./plan-schema');

class AutonomousMindError extends Error {
  constructor(message, statusCode = 502) {
    super(message);
    this.name = 'AutonomousMindError';
    this.statusCode = statusCode;
  }
}

function createAutonomousMindClient(options = {}) {
  const baseUrl = String(options.baseUrl || process.env.AUTONOMOUS_MIND_API_URL || '').replace(/\/+$/, '');
  const token = String(options.token || process.env.AUTONOMOUS_MIND_API_TOKEN || '');
  const fetchImpl = options.fetchImpl || global.fetch;

  async function executeGoal(input) {
    if (!baseUrl || !token) {
      throw new AutonomousMindError('Autonomous Mind service is not configured.', 503);
    }
    if (!input || typeof input.objective !== 'string' || input.objective.trim().length < 3) {
      throw new AutonomousMindError('A valid objective is required.', 400);
    }

    let response;
    try {
      response = await fetchImpl(baseUrl + '/goals/execute', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': 'Bearer ' + token
        },
        body: JSON.stringify({
          objective: input.objective.trim(),
          context: input.context && typeof input.context === 'object' && !Array.isArray(input.context) ? input.context : {},
          max_steps: Number.isInteger(input.max_steps) ? Math.max(1, Math.min(input.max_steps, 20)) : 6
        })
      });
    } catch (_) {
      throw new AutonomousMindError('Could not reach Autonomous Mind service.', 502);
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
