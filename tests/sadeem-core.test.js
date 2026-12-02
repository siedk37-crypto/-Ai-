const test = require('node:test');
const assert = require('node:assert/strict');
const SadeemCore = require('../core/sadeem-core');

test('exposes a stable versioned identity without touching browser storage', () => {
  assert.equal(SadeemCore.version, '1.1.0');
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

test('selects relevant learned facts without mutating the original list', () => {
  const facts = [
    { id: 'a', text: 'المستخدم يعمل على متجر إلكتروني في مصر' },
    { id: 'b', text: 'يفضل الشرح المختصر والخطوات العملية' },
    { id: 'c', text: 'يستخدم Google Sheets في متابعة الموردين' },
    { id: 'd', text: 'يهتم بإنتاج الفيديوهات الإعلانية' },
    { id: 'e', text: 'يبدأ مشروعاً في التجارة الإلكترونية' },
    { id: 'f', text: 'يريد بناء مساعد ذكاء اصطناعي' },
    { id: 'g', text: 'يتابع أسعار الشحن والتوريد' }
  ];
  const before = JSON.stringify(facts);
  const selected = SadeemCore.selectRelevantFacts(facts, 'مشروع التجارة الإلكترونية', 3);
  assert.deepEqual(selected.map(x => x.id), ['a', 'e', 'g'].slice(0, 3));
  assert.equal(JSON.stringify(facts), before);
});

test('uses recent facts as a bounded fallback when no terms match', () => {
  const facts = Array.from({ length: 8 }, (_, i) => ({ id: String(i), text: 'معلومة محفوظة رقم ' + i }));
  assert.deepEqual(SadeemCore.selectRelevantFacts(facts, 'كلمة غير موجودة', 3).map(x => x.id), ['5', '6', '7']);
});

test('routes only explicit social and trend requests to the social provider', () => {
  assert.equal(SadeemCore.routeHint('ما رأيك بصراحة في هذه الفكرة؟'), 'gemini');
  assert.equal(SadeemCore.routeHint('حلل ترند الناس بتتكلم عنه على منصة إكس'), 'grok');
});
