const test = require('node:test');
const assert = require('node:assert/strict');
const { createSearchPlan } = require('../core/search-plan');

test('removes Arabic conversational wrappers without changing the subject', () => {
  assert.equal(createSearchPlan('لو سمحت ابحث لي عن أحدث أخبار الذكاء الاصطناعي').query,
    'أحدث أخبار الذكاء الاصطناعي');
  assert.equal(createSearchPlan('عايز أعرف سعر الدولار اليوم').query,
    'سعر الدولار اليوم');
  assert.equal(createSearchPlan('ما الفرق بين DeepSeek وGemini؟').query,
    'DeepSeek وGemini');
});

test('preserves English terms, named entities, dates, and numbers', () => {
  const query = 'ممكن تبحث عن Vercel AI SDK updates December 2026؟';
  assert.equal(createSearchPlan(query).query, 'Vercel AI SDK updates December 2026');
});

test('does not create an empty query for short or punctuation-heavy input', () => {
  assert.equal(createSearchPlan('؟').query, '؟');
  assert.equal(createSearchPlan('').query, '');
});

test('bounds very long queries without exceeding the configured maximum', () => {
  const query = 'ابحث عن ' + 'تحليل الذكاء الاصطناعي '.repeat(40);
  const plan = createSearchPlan(query, { maxLength: 120 });
  assert.ok(plan.query.length <= 120);
  assert.ok(plan.query.length > 3);
  assert.equal(plan.shortened, true);
});

test('returns an explicit plan record and does not mutate input', () => {
  const input = 'دورلي على أخبار DeepSeek';
  const plan = createSearchPlan(input);
  assert.equal(plan.original, input);
  assert.equal(plan.strategy, 'normalize');
  assert.equal(plan.query, 'أخبار DeepSeek');
});

\ntest('routes current and news queries to web search with the right date window', () => {
  const classifier = require('../core/search-plan').classifySearchIntent;
  const news = classifier('آخر أخبار الذكاء الاصطناعي خلال آخر 24 ساعة');
  assert.equal(news.requiresWeb, true);
  assert.equal(news.topic, 'news');
  assert.equal(news.days, 1);
  const current = classifier('سعر الدولار اليوم');
  assert.equal(current.requiresWeb, true);
  assert.equal(current.timeRange, 'day');
});

test('keeps stable conversational requests out of forced web routing', () => {
  const intent = require('../core/search-plan').classifySearchIntent('ساعدني أرتب أفكاري وأحدد أولوياتي');
  assert.equal(intent.requiresWeb, false);
  assert.equal(intent.topic, 'general');
});
