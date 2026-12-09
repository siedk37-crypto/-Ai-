'use strict';

class InvalidExecutionResultError extends Error {
  constructor(message) {
    super(message);
    this.name = 'InvalidExecutionResultError';
    this.statusCode = 502;
  }
}

function safeHttpUrl(value) {
  if (typeof value !== 'string' || value.length > 2000) return false;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch (_) {
    return false;
  }
}

function normalizeFormattedResponse(value) {
  if (value === null || value === undefined) return null;
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      value.language !== 'ar' || !Array.isArray(value.items) || value.items.length > 10) {
    throw new InvalidExecutionResultError('Execution response has an invalid formatted_response.');
  }
  const items = value.items.map(item => {
    if (!item || typeof item !== 'object' || Array.isArray(item) ||
        typeof item.title !== 'string' || !item.title.trim() || item.title.length > 300 ||
        typeof item.summary !== 'string' || !item.summary.trim() || item.summary.length > 1600 ||
        !safeHttpUrl(item.url) ||
        (item.published_date !== undefined && typeof item.published_date !== 'string')) {
      throw new InvalidExecutionResultError('Execution response has an invalid formatted source.');
    }
    return {
      title: item.title.trim(),
      summary: item.summary.trim(),
      published_date: typeof item.published_date === 'string' ? item.published_date.slice(0, 80) : '',
      url: item.url
    };
  });
  const textField = (field, max) => typeof value[field] === 'string' ? value[field].slice(0, max) : '';
  return {
    language: 'ar',
    title: textField('title', 120) || 'نتائج البحث',
    intro: textField('intro', 1000),
    items,
    conclusion: textField('conclusion', 1000),
    translated: value.translated === true,
    note: textField('note', 500),
    source_count: items.length
  };
}

function validateExecutionResult(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new InvalidExecutionResultError('Autonomous Mind returned a non-object response.');
  }
  if (typeof value.episode_id !== 'string' || !value.episode_id.trim()) {
    throw new InvalidExecutionResultError('Execution response is missing episode_id.');
  }
  if (typeof value.plan_id !== 'string' || !value.plan_id.trim()) {
    throw new InvalidExecutionResultError('Execution response is missing plan_id.');
  }
  if (!value.evaluation || typeof value.evaluation !== 'object' ||
      typeof value.evaluation.success !== 'boolean' ||
      typeof value.evaluation.score !== 'number' ||
      !Number.isFinite(value.evaluation.score)) {
    throw new InvalidExecutionResultError('Execution response has an invalid evaluation object.');
  }
  if (!Array.isArray(value.steps) || value.steps.some(step =>
    !step || typeof step !== 'object' || Array.isArray(step) ||
    !Number.isInteger(step.step_index) ||
    typeof step.tool_name !== 'string' || !step.tool_name ||
    typeof step.status !== 'string' || !step.status
  )) {
    throw new InvalidExecutionResultError('Execution response has an invalid steps array.');
  }

  return {
    episode_id: value.episode_id,
    goal_id: typeof value.goal_id === 'string' ? value.goal_id : null,
    plan_id: value.plan_id,
    planner_source: typeof value.planner_source === 'string' ? value.planner_source : null,
    formatted_response: normalizeFormattedResponse(value.formatted_response),
    evaluation: {
      success: value.evaluation.success,
      score: value.evaluation.score,
      completed_steps: Number.isInteger(value.evaluation.completed_steps) ? value.evaluation.completed_steps : null,
      total_steps: Number.isInteger(value.evaluation.total_steps) ? value.evaluation.total_steps : null,
      halted_by_security: Boolean(value.evaluation.halted_by_security),
      summary: typeof value.evaluation.summary === 'string' ? value.evaluation.summary : '',
      lessons: Array.isArray(value.evaluation.lessons) ? value.evaluation.lessons.filter(x => typeof x === 'string') : []
    },
    steps: value.steps.map(step => ({
      step_index: step.step_index,
      tool_name: step.tool_name,
      status: step.status,
      output: step.output === undefined ? null : step.output,
      error: typeof step.error === 'string' ? step.error : null
    }))
  };
}

module.exports = { validateExecutionResult, InvalidExecutionResultError };
