'use strict';

class InvalidExecutionResultError extends Error {
  constructor(message) {
    super(message);
    this.name = 'InvalidExecutionResultError';
    this.statusCode = 502;
  }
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

  // Return only the documented public result fields; never forward arbitrary upstream data.
  return {
    episode_id: value.episode_id,
    goal_id: typeof value.goal_id === 'string' ? value.goal_id : null,
    plan_id: value.plan_id,
    planner_source: typeof value.planner_source === 'string' ? value.planner_source : null,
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
