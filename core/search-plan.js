/* Deterministic, offline search-query preparation for Sadeem.
 * Keeps the user's topic intact while removing conversational wrappers.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.SadeemSearchPlan = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const PREFIXES = [
    /^(?:من فضلك|لو سمحت|يا سَديم|يا سديم)[،,:\s]*/i,
    /^(?:ممكن\s+)?(?:تبحث|ابحث|دور|دورلي|دور لي|ابحث لي|ابحثلي)\s+(?:(?:عبر|على)\s+الإنترنت\s+)?(?:(?:باستخدام|بواسطة)\s+(?:Tavily|تاڤيلي)\s+)?(?:لي\s+)?(?:(?:عن|على)\s+)?/i,
    /^(?:عايز|عاوز|محتاج|محتاجة|اريد|أريد)\s+(?:اعرف|أعرف|معرفة|معلومات\s+عن|بحث\s+عن)\s*/i,
    /^(?:ما\s+هي|ما\s+هو|ما\s+الذي|ما\s+الفرق\s+بين|ايه\s+هي|إيه\s+هي|ايه\s+هو|إيه\s+هو)\s+/i
  ];

  function normalizeWhitespace(value) {
    return String(value || '').replace(/[\u064B-\u065F\u0640]/g, '')
      .replace(/[\u200e\u200f\u202a-\u202e]/g, '')
      .replace(/\s+/g, ' ').trim();
  }

  function createSearchPlan(input, options = {}) {
    const original = normalizeWhitespace(input);
    if (!original) return { query: '', original: '', shortened: false, strategy: 'empty' };

    let query = original;
    for (const pattern of PREFIXES) query = query.replace(pattern, '');
    query = query
      .replace(/[.。؛;،]?\s*(?:أرجع|ارجع|اعرض|هات|أعطني|اعطني|اذكر|قدّم|قدم|return|show|list)\s+.*$/i, '')
      .replace(/[؟?!،,:;]+$/g, '')
      .replace(/\s+([،,:;])/g, '$1')
      .replace(/^[\s،,:;.-]+|[\s،,:;.-]+$/g, '')
      .replace(/\s+/g, ' ')
      .trim();

    const maxLength = Number.isInteger(options.maxLength)
      ? Math.max(80, Math.min(options.maxLength, 500))
      : 240;
    if (query.length > maxLength) {
      const boundary = query.lastIndexOf(' ', maxLength);
      query = query.slice(0, boundary > maxLength * 0.65 ? boundary : maxLength).trim();
    }
    if (query.length < 3) query = original.slice(0, maxLength);

    return {
      query,
      original,
      shortened: query !== original,
      strategy: query === original ? 'preserve' : 'normalize'
    };
  }

  function classifySearchIntent(input) {
    const text = normalizeWhitespace(input).toLowerCase();
    const news = /(?:\bnews\b|\bheadlines?\b|\blatest news\b|اخبار|أخبار|خبر|الاخبار|الأخبار|آخر المستجدات|اخر المستجدات)/i.test(text);
    const lastDay = /(?:آخر\s*24\s*ساعة|اخر\s*24\s*ساعة|24\s*ساعة|اليوم|نهارده|النهارده|today|last\s+24\s+hours?|past\s+24\s+hours?)/i.test(text);
    const freshness = /(?:أحدث|احدث|آخر|اخر|اليوم|نهارده|النهارده|حالياً|حاليا|الآن|دلوقتي|مؤخراً|مؤخرا|جديد|الجديد|current|currently|latest|recent|recently|today|this week|this month)/i.test(text);
    const requiresWeb = news || freshness;
    return Object.freeze({
      requiresWeb,
      topic: news ? 'news' : 'general',
      days: news ? (lastDay ? 1 : 3) : null,
      timeRange: !news && lastDay ? 'day' : null
    });
  }

  return Object.freeze({ createSearchPlan, classifySearchIntent });
});
