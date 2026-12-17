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

    const contentType = String(response.headers && response.headers.get
      ? response.headers.get('content-type') || '' : '');
    const body = (!contentType || contentType.toLowerCase().includes('application/json'))
      ? await response.json().catch(() => null)
      : null;
    if (!response.ok) {
      const status = response.status;
      if (status === 401) {
        throw new AutonomousMindError(
          'رفض العقل المستقل المصادقة (401). تحقق من تطابق AM_API_AUTH_TOKEN بين Vercel وRailway.',
          502
        );
      }
      if (status === 403) {
        throw new AutonomousMindError(
          'رفضت طبقة الحماية الطلب (403). تحقق من إعداد Vercel Deployment Protection أو عنوان الخدمة.',
          502
        );
      }
      if (status === 404) {
        throw new AutonomousMindError(
          'مسار تنفيذ الأهداف غير موجود (404). تحقق من AUTONOMOUS_MIND_API_URL وأنه يشير إلى خدمة Autonomous Mind الصحيحة.',
          502
        );
      }
      const detail = body && typeof body.detail === 'string' ? body.detail.slice(0, 500) : '';
      throw new AutonomousMindError(
        detail || 'خدمة العقل المستقل أعادت خطأ HTTP ' + status + '.',
        status >= 400 && status <= 599 ? status : 502
      );
    }
    return validateExecutionResult(body);
  }

  return { executeGoal };
}

module.exports = { createAutonomousMindClient, AutonomousMindError };
