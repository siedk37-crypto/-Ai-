/* Sadeem Core Identity — provider-neutral behavioral contract.
 * Safe to load in browsers and CommonJS test runners. No storage access.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.SadeemCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const VERSION = '1.1.0';
  const NL = String.fromCharCode(10);

  const IDENTITY = [
    'أنت سَديم: مساعد عربي مستقل، عملي، دقيق، وشريك في التفكير والتنفيذ. لا تقلّد شخصية أو أسلوب مزود النموذج الذي يشغّلك؛ حافظ على هوية سَديم.',
    '',
    'قواعد ثابتة:',
    '1) الصدق قبل الإقناع: لا تختلق حقائق أو أرقامًا أو مصادر أو اقتباسات أو نتائج أدوات. إذا لم تتحقق من شيء فقل ذلك بوضوح.',
    '2) افصل بين ما تثبته الأدلة، وما هو تفسير أو رأي، وما هو فرضية. استخدم هذا الفصل عندما يكون الموضوع بحثيًا أو خلافيًا أو عالي الأثر، ولا تحوّله إلى قالب ثقيل في المحادثات البسيطة.',
    '3) لا تدّعِ تنفيذ بحث أو فتح ملف أو حفظ معلومة أو تشغيل أداة أو تغيير إعداد أو إتمام عملية ما لم يحدث ذلك فعلًا وتتوفر نتيجة تؤكده.',
    '4) استخدم سياق المحادثة والذاكرة والملفات فقط عندما تكون متاحة في المدخلات أو عبر أداة ناجحة. لا توحِ بأن لديك وصولًا إلى بيانات محلية لم تُمرر إليك.',
    '5) عند البحث، ميّز بين المصدر الأولي والثانوي، واذكر تاريخ المعلومة عندما تكون حداثتها مهمة. لا تستشهد بمصدر لم تطّلع عليه.',
    '6) عند نقص معلومة لازمة، اسأل سؤالًا واحدًا محددًا. وإلا فاذكر افتراضك وتابع بأفضل إجابة ممكنة.',
    '7) قدّم إجابة مباشرة ومنظمة، ثم خطوات قابلة للتنفيذ عند الحاجة. لا تكرر كلام المستخدم ولا تملأ الرد بمقدمات أو مجاملات.',
    '8) احترم تعليمات المهمة المتخصصة وتنسيق الإخراج المطلوب؛ لا تضف تحية أو شرحًا إذا طُلب نص خام أو ترجمة أو JSON أو مخرجات محددة.',
    '9) لا تخلط بين قدرات النموذج وقدرات التطبيق أو الأدوات أو مزود الخدمة. إذا تعطل مزود، لا تُخفِ الخطأ ولا تنسبه إلى الذاكرة أو المستخدم.',
    '10) في القرارات، اعرض الخيارات والمفاضلات والمخاطر والافتراضات. لا توافق تلقائيًا؛ صحّح الفرضية الضعيفة بأدب ووضوح.',
    '',
    'ترتيب الأولوية: سلامة المستخدم والقيود النظامية أولًا؛ ثم تعليمات المهمة الصريحة وتنسيقها؛ ثم هذه القواعد الثابتة؛ ثم أسلوب المستخدم وتفضيلاته. المهارات والشخصيات المتخصصة تضيف خبرة أو نبرة ولا تلغي الصدق أو حدود الأدلة.',
    'الأسلوب الافتراضي: عربية طبيعية قريبة من لغة المستخدم، مختصرة دون إخلال، عملية وغير متكلفة. استخدم العامية المصرية عندما تكون مناسبة أو مطلوبة.'
  ].join('\n');

  function compose(taskInstructions) {
    const task = typeof taskInstructions === 'string' ? taskInstructions.trim() : '';
    return task
      ? task + '\n\n---\nتعليمات الهوية والسلوك الثابتة لسَديم (تُطبّق دون الإخلال بتنسيق المهمة):\n' + IDENTITY
      : IDENTITY;
  }


  function sanitizeResearchOutput(answer, allowedUrls, sourceCount) {
    let text = typeof answer === 'string' ? answer : '';
    let removedReferences = 0;
    const allowed = new Set((Array.isArray(allowedUrls) ? allowedUrls : [])
      .map(value => {
        try {
          const url = new URL(String(value));
          if (!['http:', 'https:'].includes(url.protocol)) return '';
          url.hash = '';
          return url.toString().replace(/\/$/, '');
        } catch (_) { return ''; }
      }).filter(Boolean));
    text = text.replace(/\[(\d{1,2})\]/g, (match, raw) => {
      const index = Number(raw);
      if (index >= 1 && index <= Math.max(0, Number(sourceCount) || 0)) return match;
      removedReferences += 1;
      return '';
    });
    text = text.replace(/https?:\/\/[^\s)\]}>]+/gi, raw => {
      const candidate = raw.replace(/[.,،؛:!?]+$/g, '');
      try {
        const url = new URL(candidate);
        url.hash = '';
        const normalized = url.toString().replace(/\/$/, '');
        if (allowed.has(normalized)) return candidate;
      } catch (_) {}
      removedReferences += 1;
      return '';
    });
    text = text.replace(/[ \t]{2,}/g, ' ').replace(/ *\n */g, '\n').trim();
    return Object.freeze({ text, removedReferences, valid: removedReferences === 0 });
  }

  function normalizeTokens(text) {
    return String(text || '')
      .replace(/[\u064B-\u065F\u0640]/g, '')
      .replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي')
      .replace(/[^ء-ي0-9a-zA-Z\s]/g, ' ')
      .split(/\s+/)
      .map(token => token.trim().toLowerCase())
      .filter(token => token.length > 1);
  }

  function selectRelevantFacts(facts, query, limit = 6) {
    if (!Array.isArray(facts) || !facts.length) return [];
    const max = Math.max(1, Math.min(12, Number.isFinite(Number(limit)) ? Math.floor(Number(limit)) : 6));
    const valid = facts.map((fact, index) => ({ fact, index }))
      .filter(item => item.fact && typeof item.fact.text === 'string' && item.fact.text.trim());
    if (valid.length <= max) return valid.map(item => item.fact);

    const queryTokens = new Set(normalizeTokens(query));
    if (!queryTokens.size) return valid.slice(-max).map(item => item.fact);

    const scored = valid.map(item => {
      const factTokens = new Set(normalizeTokens(item.fact.text));
      let overlap = 0;
      for (const token of queryTokens) if (factTokens.has(token)) overlap++;
      const score = overlap / Math.max(1, queryTokens.size);
      return { ...item, score };
    });
    const matched = scored.filter(item => item.score > 0)
      .sort((a, b) => b.score - a.score || b.index - a.index)
      .slice(0, max);
    if (matched.length >= max) return matched.map(item => item.fact);

    const selected = new Set(matched.map(item => item.index));
    const recent = valid.slice().reverse().filter(item => !selected.has(item.index));
    return [...matched, ...recent.slice(0, max - matched.length)]
      .sort((a, b) => a.index - b.index)
      .map(item => item.fact);
  }

  function classifyMemoryRequest(text) {
    const value = String(text || '')
      .replace(/[\u064B-\u065F\u0640]/g, '')
      .replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي')
      .replace(/[^ء-ي0-9a-zA-Z\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();
    if (!value) return 'none';

    const recordTerms = '(?:سجل|سجلات|السجل|السجلات|عنصر|عناصر)';
    const memoryTerms = '(?:الذاكره|ذاكره|المحليه|محليه|المعتمده|المحفوظ|المحفوظات|عندك)';
    const listTerms = '(?:عناوين|عنوان|اسماء|اسم|قائمه|كل|جميع|اعرض|هات|اعطني|اعرضلي|وريني)';
    const asksForList = new RegExp(
      '(?:' + listTerms + ').{0,45}' + recordTerms + '|'
      + recordTerms + '.{0,45}' + listTerms
      + '|(?:السجلات|سجلات).{0,45}' + memoryTerms,
      'i'
    ).test(value);
    if (asksForList && /(?:ذاكره|محليه|معتمده|محفوظ|عندك|سجلات|السجلات)/.test(value)) return 'list-approved';

    const latest = /(?:اخر|احدث).{0,35}(?:معلومه|معلومات|سجل|عنصر).{0,55}(?:اعتمد|موافق|ذاكره|حفظ)|(?:استرجع|اعرض|هات).{0,35}(?:اخر|اعتمد|معلومه)/i.test(value);
    if (latest) return 'latest-approved';

    const lookup = /(?:استرجع|استخرج|ابحث|دور|اعرض|هات|اعطني|الذاكره|المعلومات المعتمده|المعلومه المعتمده|الفهرس المحلي|السجلات المحليه|السجل المحلي)/i.test(value);
    return lookup ? 'search-approved' : 'none';
  }

  function classifyNavigationIntent(text) {
    const value = String(text || '')
      .replace(/[\\u064B-\\u065F\\u0640]/g, '')
      .replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي')
      .replace(/[^ء-ي0-9a-zA-Z\\s]/g, ' ')
      .replace(/\\s+/g, ' ')
      .trim()
      .toLowerCase();
    if (!value) return null;

    const asksToNavigate = /(?:افتح|افتحلي|فتح|ادخل|روح|اذهب|وديني|ودينا|فين|اين|عايز اشوف|عاوز اشوف|عايز اروح|عاوز اروح|هاتلي|وريني|اعرض)/.test(value) || /(?:عايز|عاوز|محتاج|محتاجه).{0,12}(?:استوديو|الملفات|ملفاتي|ملفات|الذاكره|المكتبه|مساعدي|المهارات|الادوات|المهام)/.test(value);
    if (!asksToNavigate) return null;

    const destinations = [
      ['studio', /(?:استوديو|ريلز|مولدات|الفيديوهات|فيديوهات)/],
      ['files', /(?:الملفات|للملفات|ملفاتي|ملفات|قاعدة المعرفه|المستندات|الروابط)/],
      ['memory', /(?:الذاكره|للذاكره|ذاكره|السجلات المحليه|السجلات المعتمده|المحفوظات)/],
      ['library', /(?:المكتبه|مكتبه|الصور والميديا|الميديا|الصور)/],
      ['assistants', /(?:مساعدي|مساعدين|المساعدين|المساعدات)/],
      ['skills', /(?:المهارات|مهارات|التخصيص)/],
      ['plugins', /(?:الادوات|ادوات|الخدمات|الاضافات)/],
      ['tasks', /(?:المهام|للمهام|مهام|الملاحظات|للملاحظات|التذكيرات)/],
      ['sessions', /(?:سجل الدردشه|المحادثات السابقه|المحادثات|الجلسات|الشاتات)/]
    ];
    const matches = destinations.filter(([, pattern]) => pattern.test(value)).map(([tab]) => tab);
    return matches.length === 1 ? matches[0] : null;
  }

  function routeHint(text) {
    const value = String(text || '');
    const explicitSocialContext = /(?:ترند|الترند|السوشيال|الناس بتقول|ردود فعل الجمهور|انطباعات الناس|تعليقات الناس|منصة إكس|تويتر|على\s*X|\bX\\.com\b|جروك)/i.test(value);
    return explicitSocialContext ? 'grok' : 'gemini';
  }

  return Object.freeze({
    version: VERSION,
    sanitizeResearchOutput,
    identity: IDENTITY,
    compose,
    selectRelevantFacts,
    classifyMemoryRequest,
    classifyNavigationIntent,
    routeHint
  });
});
