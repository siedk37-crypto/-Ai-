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


test('removes citations and URLs that are not present in retrieved evidence', () => {
  const checked = SadeemCore.sanitizeResearchOutput(
    'المعلومة [1] ومصدرها https://example.com/story. وإحالة غير صحيحة [3] ورابط مختلق https://fake.example/x',
    ['https://example.com/story'],
    2
  );
  assert.equal(checked.valid, false);
  assert.equal(checked.removedReferences, 2);
  assert.match(checked.text, /\[1\]/);
  assert.match(checked.text, /https:\/\/example\.com\/story/);
  assert.doesNotMatch(checked.text, /\[3\]/);
  assert.doesNotMatch(checked.text, /fake\.example/);
});

test('keeps the response intact when all source references are grounded', () => {
  const input = 'النتيجة [1] — https://example.com/story';
  const checked = SadeemCore.sanitizeResearchOutput(input, ['https://example.com/story'], 1);
  assert.equal(checked.valid, true);
  assert.equal(checked.text, input);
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
  const selected = SadeemCore.selectRelevantFacts(facts, 'التجارة الإلكترونية', 3);
  assert.equal(selected[0].id, 'e');
  assert.equal(selected.length, 3);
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

test('classifies natural Arabic requests to list all locally approved record titles', () => {
  for (const query of [
    'عناوين سجلات المحلية الموجود عندك',
    'اعرض أسماء السجلات المحفوظة في الذاكرة المحلية',
    'إيه السجلات المعتمدة عندك؟',
    'هات قائمة بكل السجلات المحلية'
  ]) {
    assert.equal(SadeemCore.classifyMemoryRequest(query), 'list-approved', query);
  }
});

test('keeps latest-record and ordinary memory search intents distinct', () => {
  assert.equal(SadeemCore.classifyMemoryRequest('اعرض آخر سجل اعتمدته'), 'latest-approved');
  assert.equal(SadeemCore.classifyMemoryRequest('ابحث عن معلومة التربة في الذاكرة المحلية'), 'search-approved');
  assert.equal(SadeemCore.classifyMemoryRequest('عامل ايه يا سَديم؟'), 'none');
});

test('routes explicit natural-language navigation requests to existing app sections', () => {
  const cases = [
    ['افتحلي الملفات', 'files'],
    ['فين الذاكرة المحلية؟', 'memory'],
    ['وديني على استوديو الريلز', 'studio'],
    ['عايز أشوف مكتبة الصور', 'library'],
    ['افتح المهارات والتخصيص', 'skills'],
    ['افتح الأدوات والخدمات', 'plugins'],
    ['روح للمهام', 'tasks'],
    ['روح للمهام', 'tasks'],
    ['افتحلي قسم الملفات', 'files'],
    ['روح للملفات', 'files'],
    ['افتح مساعدي سَديم', 'assistants'],
    ['افتح سجل الدردشة', 'sessions'],
    ['فين المحادثات السابقة؟', 'sessions'],
    ['أنا عايز الاستوديو', 'studio'],
    ['محتاج الملفات', 'files'],
    ['وريني الذاكرة المحلية', 'memory']
  ];
  for (const [query, expected] of cases) {
    assert.equal(SadeemCore.classifyNavigationIntent(query), expected, query);
  }
});

test('does not hijack ordinary content requests as navigation', () => {
  assert.equal(SadeemCore.classifyNavigationIntent('اعمل لي ريلز عن التجارة الإلكترونية'), null);
  assert.equal(SadeemCore.classifyNavigationIntent('فين تقع القاهرة؟'), null);
  assert.equal(SadeemCore.classifyNavigationIntent('اشرح لي الذاكرة طويلة المدى'), null);
});
