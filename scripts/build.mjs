#!/usr/bin/env node
// Builds the static site in ./site: collects data from GitHub (or reads a saved collection),
// updates the star history and writes the JSON API and RSS feeds.
//
//   node scripts/build.mjs --history prev.json         daily run, needs GITHUB_TOKEN
//   node scripts/build.mjs --max-accounts 300          quick run for development
//   node scripts/build.mjs --from collected.json       rebuild from a saved collection (no network)
//   node scripts/build.mjs --save collected.json       also save the collection
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { GitHub } from '../src/github.mjs';
import { findAccounts, loadOwners, loadSeeds } from '../src/collect.mjs';
import { emptyHistory, gainsFromHistory, updateHistory, utcDate } from '../src/history.mjs';
import { buildOutputs } from '../src/output.mjs';
import { parseLoginList } from '../src/trending.mjs';

const root = path.resolve(import.meta.dirname, '..');
const { values } = parseArgs({
  options: {
    from: { type: 'string' },
    save: { type: 'string' },
    history: { type: 'string' },
    out: { type: 'string', default: path.join(root, 'site') },
    'max-accounts': { type: 'string', default: '8000' },
    'seed-budget': { type: 'string', default: process.env.SEED_BUDGET ?? '700' },
    'site-url': { type: 'string', default: process.env.SITE_URL ?? 'https://ricotriwahyu.github.io/indonesia-trending/' },
    now: { type: 'string' },
  },
});
const log = (m) => process.stderr.write(`${m}\n`);
const readList = (f) => parseLoginList(fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '');
const now = values.now ? Date.parse(values.now) : Date.now();
const today = utcDate(now);

function readHistory(file) {
  if (!file || !fs.existsSync(file)) return emptyHistory();
  try {
    const h = JSON.parse(fs.readFileSync(file, 'utf8'));
    return h?.version === 1 && Array.isArray(h.dates) ? h : emptyHistory();
  } catch {
    log(`ignoring unreadable history ${file}`);
    return emptyHistory();
  }
}

async function collect(previous) {
  const token = process.env.GITHUB_TOKEN ?? process.env.GH_TOKEN;
  const gh = new GitHub({ token, log });
  const started = Date.now();
  const optout = readList(path.join(root, 'data/optout.txt'));
  const include = readList(path.join(root, 'data/include.txt'));

  log('1/3 searching Indonesian accounts…');
  const logins = await findAccounts(gh, { max: Number(values['max-accounts']) });
  log(`    ${logins.length} accounts found`);

  log('2/3 loading profiles and repositories…');
  const { owners, repos } = await loadOwners(gh, logins, { include, optout });
  log(`    ${owners.size} Indonesian accounts, ${repos.length} repositories with 5+ stars`);

  log('3/3 seeding star history for new repositories…');
  const { seeds, queued, requested } = await loadSeeds(gh, repos, previous, { today, now, budget: Number(values['seed-budget']) });
  log(`    seeded ${seeds.size} of ${queued} repositories without history (${requested} requests), ${gh.pointsUsed} GraphQL points used`);

  return {
    owners,
    repos,
    seeds,
    stats: { searched: logins.length, seeded: seeds.size, waitingForHistory: queued - seeds.size, minutes: Math.round((Date.now() - started) / 6000) / 10 },
  };
}

const previous = readHistory(values.history);
let collected;
if (values.from) {
  const raw = JSON.parse(fs.readFileSync(values.from, 'utf8'));
  collected = {
    ...raw,
    owners: new Map(raw.owners.map((o) => [o.login.toLowerCase(), o])),
    seeds: new Map(Object.entries(raw.seeds ?? {}).map(([k, v]) => [k, new Map(Object.entries(v))])),
  };
} else collected = await collect(previous);

if (values.save) {
  const seeds = Object.fromEntries([...collected.seeds].map(([k, v]) => [k, Object.fromEntries(v)]));
  fs.writeFileSync(values.save, JSON.stringify({ ...collected, owners: [...collected.owners.values()], seeds }));
}

const history = updateHistory(previous, collected.repos, collected.seeds, today);
for (const r of collected.repos) r.gains = gainsFromHistory(history, r.nameWithOwner, today);
const withData = collected.repos.filter((r) => history.stars[r.nameWithOwner].filter((v) => v != null).length > 1).length;
collected.stats = { ...collected.stats, withHistory: withData, historyDays: history.dates.length };

const generatedAt = new Date(now).toISOString();
const files = buildOutputs(collected, { siteUrl: values['site-url'], generatedAt });
files['api/history.json'] = JSON.stringify(history);

const out = path.resolve(values.out);
fs.rmSync(out, { recursive: true, force: true });
fs.cpSync(path.join(root, 'web'), out, { recursive: true });
for (const [rel, content] of Object.entries(files)) {
  fs.mkdirSync(path.dirname(path.join(out, rel)), { recursive: true });
  fs.writeFileSync(path.join(out, rel), content);
}
fs.writeFileSync(path.join(out, '.nojekyll'), '');
log(`Wrote ${Object.keys(files).length} data files to ${out} (${withData}/${collected.repos.length} repositories have history)`);
