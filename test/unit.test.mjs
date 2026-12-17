import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeLocation } from '../src/locations.mjs';
import { dailyAdds, gainsFromHistory, seedSeries, updateHistory } from '../src/history.mjs';
import { parseLoginList, rangeQualifier, rankDevelopers, rankRepos, splitRange } from '../src/trending.mjs';
import { rss } from '../src/output.mjs';

describe('normalizeLocation', () => {
  const cases = [
    ['Jakarta, Indonesia', 'Jakarta'],
    ['South Jakarta', 'Jakarta'],
    ['Tangerang Selatan, Banten', 'Tangerang'],
    ['BSD City', 'Tangerang'],
    ['Jogja', 'Yogyakarta'],
    ['Sleman, DIY', 'Yogyakarta'],
    ['Denpasar, Bali', 'Bali'],
    ['Depok, West Java', 'Depok'],
    ['Indonesia', 'Indonesia'],
    ['Bekasi 🇮🇩', 'Bekasi'],
    ['East Java', 'Indonesia'],
    ['ID', 'Indonesia'],
    ['Malaysia', null],
    ['San Francisco, CA', null],
    ['Solo developer', null],
    ['', null],
    [null, null],
  ];
  for (const [input, expected] of cases) test(`${JSON.stringify(input)} → ${expected}`, () => assert.equal(normalizeLocation(input), expected));
});

describe('star history', () => {
  // Week starting Sunday 2026-12-13 (epoch seconds), stars added per day Sun..Sat.
  const weeks = [
    { week: Date.parse('2026-12-13T00:00:00Z') / 1000, total: 15, days: [1, 2, 3, 4, 5, 0, 0] },
    { week: Date.parse('2026-12-06T00:00:00Z') / 1000, total: 7, days: [1, 1, 1, 1, 1, 1, 1] },
  ];

  test('dailyAdds maps each day to its count', () => {
    const adds = dailyAdds(weeks);
    assert.equal(adds.get(Date.parse('2026-12-17T00:00:00Z')), 5);
    assert.equal(adds.get(Date.parse('2026-12-06T00:00:00Z')), 1);
    assert.equal(adds.size, 14);
  });

  test('seedSeries rebuilds counts at the start of each day', () => {
    const s = seedSeries(100, dailyAdds(weeks), '2026-12-17');
    assert.equal(s.get('2026-12-17'), 100); // live count
    assert.equal(s.get('2026-12-16'), 100 - 5 - 4); // minus today and the 16th
    assert.equal(s.get('2026-12-13'), 100 - 15);
    assert.equal(s.get('2026-12-10'), 100 - 15 - 3); // the 10th, 11th and 12th added one each
  });

  test('updateHistory merges old rows, seeds and today, and drops repos no longer tracked', () => {
    const prev = { version: 1, dates: ['2026-12-10', '2026-12-16'], stars: { 'a/x': [1, 5], 'gone/y': [1, 1] } };
    const seeds = new Map([['b/z', new Map([['2026-12-10', 3], ['2026-12-17', 9]])]]);
    const h = updateHistory(prev, [{ nameWithOwner: 'a/x', stars: 7 }, { nameWithOwner: 'b/z', stars: 9 }], seeds, '2026-12-17');
    assert.deepEqual(h.dates, ['2026-12-10', '2026-12-16', '2026-12-17']);
    assert.deepEqual(h.stars, { 'a/x': [1, 5, 7], 'b/z': [3, null, 9] });
  });

  test('updateHistory keeps at most 35 days', () => {
    const dates = Array.from({ length: 40 }, (_, i) => new Date(Date.parse('2026-11-01T00:00:00Z') + i * 864e5).toISOString().slice(0, 10));
    const h = updateHistory({ version: 1, dates, stars: { 'a/x': dates.map((_, i) => i) } }, [{ nameWithOwner: 'a/x', stars: 99 }], new Map(), '2026-12-17');
    assert.equal(h.dates[0], '2026-11-12');
    assert.equal(h.dates.at(-1), '2026-12-17');
  });

  test('gainsFromHistory: exact, partial and missing', () => {
    const h = { version: 1, dates: ['2026-11-17', '2026-12-10', '2026-12-16', '2026-12-17'], stars: { 'a/x': [10, 40, 70, 80], 'b/y': [null, null, 20, 25], 'c/z': [null, null, null, 5] } };
    assert.deepEqual(gainsFromHistory(h, 'a/x', '2026-12-17'), { daily: { stars: 10, partial: false }, weekly: { stars: 40, partial: false }, monthly: { stars: 70, partial: false } });
    assert.deepEqual(gainsFromHistory(h, 'b/y', '2026-12-17').weekly, { stars: 5, partial: true });
    assert.deepEqual(gainsFromHistory(h, 'c/z', '2026-12-17').daily, { stars: 0, partial: true });
    assert.deepEqual(gainsFromHistory(h, 'nope/n', '2026-12-17').monthly, { stars: 0, partial: true });
  });

  test('gains never go negative when stars are removed', () => {
    const h = { version: 1, dates: ['2026-12-16', '2026-12-17'], stars: { 'a/x': [50, 45] } };
    assert.equal(gainsFromHistory(h, 'a/x', '2026-12-17').daily.stars, 0);
  });
});

describe('ranking', () => {
  const g = (d, w = d, m = w) => ({ daily: { stars: d, partial: false }, weekly: { stars: w, partial: false }, monthly: { stars: m, partial: false } });
  const repos = [
    { nameWithOwner: 'u/big', owner: 'u', stars: 5000, gains: g(10) },
    { nameWithOwner: 'u/small', owner: 'u', stars: 50, gains: g(10) },
    { nameWithOwner: 'o/lib', owner: 'o', stars: 100, gains: g(30) },
    { nameWithOwner: 'v/idle', owner: 'v', stars: 900, gains: g(0, 0, 4) },
  ];
  const owners = new Map([
    ['u', { login: 'u', type: 'User', city: 'Jakarta', avatarUrl: 'a' }],
    ['o', { login: 'o', type: 'Organization', city: 'Bandung', avatarUrl: 'b' }],
    ['v', { login: 'v', type: 'User', city: 'Medan', avatarUrl: 'c' }],
  ]);

  test('repos: most stars gained first; ties go to the smaller repo', () => {
    assert.deepEqual(rankRepos(repos, 'daily').map((r) => `${r.rank}:${r.nameWithOwner}`), ['1:o/lib', '2:u/small', '3:u/big']);
    assert.equal(rankRepos(repos, 'monthly').length, 4);
  });

  test('developers: sums gains per user and skips organizations', () => {
    const devs = rankDevelopers(repos, owners, 'daily');
    assert.deepEqual(devs.map((d) => [d.login, d.starsInPeriod, d.trendingRepos]), [['u', 20, 2]]);
    assert.equal(devs[0].topRepo.nameWithOwner, 'u/big');
  });

  test('parseLoginList ignores comments and invalid lines', () => {
    assert.deepEqual([...parseLoginList('# header\nBudi-Dev\n  sari  # note\nnot a login!\n')], ['budi-dev', 'sari']);
  });

  test('follower ranges split until the search cap is met', () => {
    assert.deepEqual(splitRange([30, Infinity]), [[30, 59], [60, Infinity]]);
    assert.deepEqual(splitRange([30, 59]), [[30, 44], [45, 59]]);
    assert.equal(rangeQualifier([30, Infinity]), 'followers:>=30');
    assert.equal(rangeQualifier([30, 44]), 'followers:30..44');
    assert.equal(rangeQualifier([7, 7]), 'followers:7');
  });
});

test('rss escapes text and links', () => {
  const xml = rss([{ rank: 1, nameWithOwner: 'a/<b>', url: 'https://github.com/a/b?x=1&y=2', description: 'Tom & "Jerry"', stars: 3, starsInPeriod: 2, city: 'Jakarta' }], 'daily', { siteUrl: 'https://example.test/', generatedAt: '2026-12-17T01:00:00.000Z' });
  assert.match(xml, /<title>#1 a\/&lt;b&gt; \(\+2 ★\)<\/title>/);
  assert.match(xml, /x=1&amp;y=2/);
  assert.match(xml, /Tom &amp; &quot;Jerry&quot;/);
  assert.doesNotMatch(xml, /<b>/);
});
