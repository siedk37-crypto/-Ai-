const test = require('node:test');
const assert = require('node:assert/strict');
const quality = require('../core/research-quality');

test('normalizes Arabic digits and extracts a requested result count', () => {
  assert.equal(quality.requestedCount('اعرض ٣ أخبار حقيقية', 5), 3);
  assert.equal(quality.requestedCount('اعرض 9 مصادر', 5), 5);
  assert.equal(quality.requestedCount('ابحث عن أخبار', 4), 4);
});

test('normalizes tracking parameters and fragments in source URLs', () => {
  assert.equal(
    quality.normalizeUrl('https://www.example.com/story/?utm_source=x&b=2#top'),
    'https://example.com/story?b=2'
  );
});

test('removes duplicate URLs and near-identical headlines', () => {
  const results = [
    { title: 'OpenAI announces a new AI model', url: 'https://a.example/news?id=1&utm_source=x', content: 'A' , score: 0.9},
    { title: 'OpenAI announces a new AI model', url: 'https://b.example/news/2', content: 'B', score: 0.8 },
    { title: 'OpenAI announces a new AI model', url: 'https://a.example/news?id=1', content: 'C', score: 0.7 },
    { title: 'A different research breakthrough', url: 'https://c.example/story', content: 'D', score: 0.6 }
  ];
  const selected = quality.selectResults(results, { limit: 5 });
  assert.equal(selected.length, 2);
  assert.deepEqual(selected.map(item => item.title), [
    'OpenAI announces a new AI model',
    'A different research breakthrough'
  ]);
});

test('prefers independent publisher domains before taking a second result from one domain', () => {
  const results = [
    { title: 'Story one', url: 'https://a.example/1', content: '1', score: 0.99 },
    { title: 'Story two', url: 'https://a.example/2', content: '2', score: 0.98 },
    { title: 'Story three', url: 'https://b.example/3', content: '3', score: 0.9 }
  ];
  const selected = quality.selectResults(results, { limit: 3 });
  assert.deepEqual(selected.map(item => new URL(item.url).hostname), [
    'a.example', 'b.example', 'a.example'
  ]);
});

test('strict news selection excludes undated and stale timestamped results', () => {
  const now = Date.parse('2026-12-10T06:00:00Z');
  const results = [
    { title: 'Fresh story', url: 'https://a.example/1', content: 'fresh', publishedDate: '2026-12-10T04:00:00Z' },
    { title: 'Undated story', url: 'https://b.example/2', content: 'unknown' },
    { title: 'Old story', url: 'https://c.example/3', content: 'old', publishedDate: '2026-12-08T04:00:00Z' },
    { title: 'Date-only story', url: 'https://d.example/4', content: 'date', publishedDate: '2026-12-10' }
  ];
  const selected = quality.selectResults(results, {
    limit: 5, requirePublishedDate: true, days: 1, now
  });
  assert.deepEqual(selected.map(item => item.title), ['Fresh story', 'Date-only story']);
  assert.equal(selected[1].publicationDatePrecision, 'day');
});

test('rejects unsafe and missing source URLs', () => {
  const selected = quality.selectResults([
    { title: 'Unsafe', url: 'javascript:alert(1)', content: 'x' },
    { title: 'Missing', content: 'x' }
  ]);
  assert.equal(selected.length, 0);
});
