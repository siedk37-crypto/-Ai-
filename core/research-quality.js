(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.SadeemResearchQuality = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const DAY_MS = 24 * 60 * 60 * 1000;

  function normalizeDigits(value) {
    return String(value || '').replace(/[٠-٩]/g, digit => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)));
  }

  function requestedCount(input, fallback = 3) {
    const text = normalizeDigits(input);
    const match = text.match(/(?:^|\\s)([1-9]\\d?)\\s*(?:أخبار|اخبار|خبر|مصادر|نتائج)/i);
    if (!match) return Math.max(1, Math.min(5, Number(fallback) || 3));
    return Math.max(1, Math.min(5, Number(match[1])));
  }

  function normalizeUrl(value) {
    try {
      const url = new URL(String(value || '').trim());
      if (url.protocol !== 'http:' && url.protocol !== 'https:') return '';
      url.hash = '';
      for (const key of Array.from(url.searchParams.keys())) {
        if (/^(utm_.+|fbclid|gclid|mc_cid|mc_eid|ref_src)$/i.test(key)) url.searchParams.delete(key);
      }
      url.hostname = url.hostname.toLowerCase().replace(/^www\\./, '');
      if (url.pathname.length > 1) url.pathname = url.pathname.replace(/\\/+$/, '');
      url.searchParams.sort();
      return url.toString().replace(/\\/$/, url.pathname === '/' ? '/' : '');
    } catch (_) {
      return '';
    }
  }

  function normalizeTitle(value) {
    return String(value || '')
      .normalize('NFKC')
      .toLowerCase()
      .replace(/[\\u064B-\\u065F\\u0670\\u0640]/g, '')
      .replace(/[أإآ]/g, 'ا')
      .replace(/ة/g, 'ه')
      .replace(/ى/g, 'ي')
      .replace(/[^\\p{L}\\p{N}]+/gu, ' ')
      .trim()
      .replace(/\\s+/g, ' ');
  }

  function titleSimilarity(a, b) {
    const left = new Set(normalizeTitle(a).split(' ').filter(Boolean));
    const right = new Set(normalizeTitle(b).split(' ').filter(Boolean));
    if (!left.size || !right.size) return 0;
    let overlap = 0;
    for (const token of left) if (right.has(token)) overlap += 1;
    return overlap / (left.size + right.size - overlap);
  }

  function parsePublicationDate(value) {
    const raw = String(value || '').trim();
    if (!raw) return null;
    if (/^\\d{4}-\\d{2}-\\d{2}$/.test(raw)) {
      const timestamp = Date.parse(raw + 'T12:00:00Z');
      return Number.isFinite(timestamp) ? { timestamp, precision: 'day' } : null;
    }
    const timestamp = Date.parse(raw);
    return Number.isFinite(timestamp) ? { timestamp, precision: 'timestamp' } : null;
  }

  function selectResults(results, options = {}) {
    const limit = Math.max(1, Math.min(8, Number(options.limit) || 5));
    const requirePublishedDate = Boolean(options.requirePublishedDate);
    const maxAgeDays = Math.max(1, Math.min(365, Number(options.days) || 1));
    const now = Number.isFinite(options.now) ? options.now : Date.now();
    const candidates = [];

    for (const item of Array.isArray(results) ? results : []) {
      if (!item || !String(item.content || '').trim()) continue;
      const url = normalizeUrl(item.url);
      if (!url) continue;
      const title = String(item.title || '').trim();
      if (!title) continue;
      const date = parsePublicationDate(item.publishedDate);
      if (requirePublishedDate && !date) continue;
      if (date && date.precision === 'timestamp') {
        if (date.timestamp > now + 6 * 60 * 60 * 1000) continue;
        if (date.timestamp < now - maxAgeDays * DAY_MS) continue;
      }
      candidates.push({
        ...item,
        title,
        url,
        publicationDatePrecision: date ? date.precision : 'unknown',
        _host: new URL(url).hostname.replace(/^www\\./, ''),
        _score: Number.isFinite(Number(item.score)) ? Number(item.score) : 0
      });
    }

    candidates.sort((a, b) => b._score - a._score);
    const unique = [];
    for (const candidate of candidates) {
      const duplicate = unique.some(existing =>
        existing.url === candidate.url ||
        titleSimilarity(existing.title, candidate.title) >= 0.82
      );
      if (!duplicate) unique.push(candidate);
    }

    const selected = [];
    const seenHosts = new Set();
    for (const item of unique) {
      if (selected.length >= limit) break;
      if (seenHosts.has(item._host)) continue;
      selected.push(item);
      seenHosts.add(item._host);
    }
    if (selected.length < limit) {
      for (const item of unique) {
        if (selected.length >= limit) break;
        if (!selected.includes(item)) selected.push(item);
      }
    }

    return selected.map(({ _host, _score, ...item }) => item);
  }

  return Object.freeze({ requestedCount, normalizeUrl, normalizeTitle, titleSimilarity, parsePublicationDate, selectResults });
});
