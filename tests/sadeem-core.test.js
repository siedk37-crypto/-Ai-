const test = require('node:test');
const assert = require('node:assert/strict');
const SadeemCore = require('../core/sadeem-core');

test('exposes a stable versioned identity without touching browser storage', () => {
  assert.equal(SadeemCore.version, '1.0.0');
  assert.match(SadeemCore.identity, /الصدق قبل الإقناع/);
});

test('preserves task-specific instructions and adds the stable behavior contract', () => {
  const prompt = SadeemCore.compose('Return ONLY valid JSON.');
  assert.ok(prompt.startsWith('Return ONLY valid JSON.'));
  assert.match(prompt, /لا تضف تحية أو شرحًا إذا طُلب نص خام أو ترجمة أو JSON/);
  assert.match(prompt, /لا تختلق حقائق أو أرقامًا أو مصادر/);
  assert.ok(prompt.includes(String.fromCharCode(10)), 'composed prompt uses real line breaks');
  assert.ok(!prompt.includes(String.fromCharCode(92) + 'n'), 'composed prompt does not contain escaped newline text');
});

test('handles empty and non-string task prompts safely', () => {
  assert.equal(SadeemCore.compose(''), SadeemCore.identity);
  assert.equal(SadeemCore.compose(null), SadeemCore.identity);
});
