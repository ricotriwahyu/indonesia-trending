import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { loadOwners, loadSeeds } from '../src/collect.mjs';

const root = path.resolve(import.meta.dirname, '..');

/** A fake GitHub client that answers from fixed data. */
function fakeGitHub({ profiles = {}, histories = {}, coreRemaining = 1000 } = {}) {
  return {
    remaining: 5000,
    coreRemaining,
    exhausted: false,
    restCalls: [],
    log() {},
    async graphql(query) {
      const data = {};
      for (const m of query.matchAll(/(o\d+): repositoryOwner\(login: "([^"]+)"\)/g)) data[m[1]] = profiles[m[2]] ?? null;
      return data;
    },
    async rest(p) {
      this.restCalls.push(p);
      this.coreRemaining--;
      return histories[p.split('/').slice(2, 4).join('/')] ?? null;
    },
  };
}

const repo = (name, stars, extra = {}) => ({
  nameWithOwner: name, description: null, url: `https://github.com/${name}`, stargazerCount: stars, forkCount: 0,
  isArchived: false, isTemplate: false, pushedAt: '2026-12-16T00:00:00Z', createdAt: '2026-01-01T00:00:00Z', primaryLanguage: null, ...extra,
});

test('loadOwners keeps Indonesian accounts, opt-ins and active repos; drops opt-outs', async () => {
  const gh = fakeGitHub({
    profiles: {
      andi: { __typename: 'User', login: 'Andi', name: 'Andi', location: 'Bandung', avatarUrl: 'x', followers: { totalCount: 40 }, repositories: { nodes: [repo('Andi/app', 12), repo('Andi/tiny', 2), repo('Andi/old', 50, { isArchived: true })] } },
      ghost: { __typename: 'User', login: 'ghost', name: null, location: 'Berlin', avatarUrl: 'x', followers: { totalCount: 1 }, repositories: { nodes: [repo('ghost/x', 99)] } },
      nolocation: { __typename: 'User', login: 'nolocation', name: null, location: null, avatarUrl: 'x', followers: { totalCount: 1 }, repositories: { nodes: [repo('nolocation/y', 7)] } },
      private: { __typename: 'User', login: 'private', name: null, location: 'Jakarta', avatarUrl: 'x', followers: { totalCount: 1 }, repositories: { nodes: [repo('private/z', 70)] } },
    },
  });
  const { owners, repos } = await loadOwners(gh, ['andi', 'ghost', 'private'], { include: new Set(['nolocation']), optout: new Set(['private']) });
  assert.deepEqual([...owners.keys()].sort(), ['andi', 'nolocation']);
  assert.equal(owners.get('nolocation').city, 'Indonesia');
  assert.deepEqual(repos.map((r) => r.nameWithOwner).sort(), ['Andi/app', 'nolocation/y']);
});

test('loadSeeds skips repos with history, prefers recently pushed ones, and respects the budget', async () => {
  const weeks = [{ week: Date.parse('2026-12-13T00:00:00Z') / 1000, total: 3, days: [1, 1, 1, 0, 0, 0, 0] }];
  const gh = fakeGitHub({ histories: { 'a/new-hot': weeks, 'a/new-big': weeks } });
  const repos = [
    { nameWithOwner: 'a/new-big', stars: 900, pushedAt: '2025-01-01T00:00:00Z' },
    { nameWithOwner: 'a/new-hot', stars: 20, pushedAt: '2026-12-16T00:00:00Z' },
    { nameWithOwner: 'a/known', stars: 50, pushedAt: '2026-12-16T00:00:00Z' },
  ];
  const history = { version: 1, dates: ['2026-12-16'], stars: { 'a/known': [48] } };
  const { seeds, queued, requested } = await loadSeeds(gh, repos, history, { today: '2026-12-17', now: Date.parse('2026-12-17T01:00:00Z'), budget: 1, concurrency: 1 });
  assert.equal(queued, 2);
  assert.equal(requested, 1);
  assert.deepEqual(gh.restCalls, ['/repos/a/new-hot/stargazers/history']);
  assert.equal(seeds.get('a/new-hot').get('2026-12-13'), 17);
});

test('build script turns the fixture into the site, API and feeds', () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'trending-'));
  const res = spawnSync(
    process.execPath,
    ['scripts/build.mjs', '--from', 'test/fixtures/collected.json', '--history', 'test/fixtures/history.json', '--now', '2026-12-17T01:00:00Z', '--out', out, '--site-url', 'https://example.test/'],
    { cwd: root, encoding: 'utf8' },
  );
  assert.equal(res.status, 0, res.stderr);
  const read = (p) => JSON.parse(fs.readFileSync(path.join(out, p), 'utf8'));

  for (const f of ['index.html', 'app.js', 'style.css', 'favicon.svg', '.nojekyll', 'feed/daily.xml', 'feed/weekly.xml', 'feed/monthly.xml', 'api/history.json']) {
    assert.ok(fs.existsSync(path.join(out, f)), `${f} exists`);
  }

  const weekly = read('api/repos/weekly.json').items.map((r) => [r.nameWithOwner, r.starsInPeriod, r.partial, r.city]);
  assert.deepEqual(weekly, [
    ['budi-dev/kopi-cli', 50, false, 'Jakarta'],
    ['sari-lab/batik-ui', 40, false, 'Bandung'],
    ['nina-contoh/angkot-map', 5, true, 'Surabaya'],
  ]);
  assert.deepEqual(read('api/repos/monthly.json').items.map((r) => [r.nameWithOwner, r.starsInPeriod]), [
    ['sari-lab/batik-ui', 70],
    ['budi-dev/kopi-cli', 50],
    ['nina-contoh/angkot-map', 5],
  ]);
  assert.deepEqual(read('api/developers/daily.json').items.map((d) => [d.login, d.starsInPeriod]), [['budi-dev', 10], ['nina-contoh', 5]]);

  const history = read('api/history.json');
  assert.ok(!('someone/removed-repo' in history.stars), 'untracked repos are dropped');
  assert.equal(history.dates.at(-1), '2026-12-17');

  const meta = read('api/meta.json');
  assert.equal(meta.stats.accounts, 3);
  assert.deepEqual(meta.languages.map((l) => l.name), ['Go', 'TypeScript']);

  const feed = fs.readFileSync(path.join(out, 'feed/daily.xml'), 'utf8');
  assert.match(feed, /<title>Trending Indonesia: repositori hari ini<\/title>/);
  assert.match(feed, /&lt;fast&gt; &amp; &quot;simple&quot;/);
  fs.rmSync(out, { recursive: true, force: true });
});
