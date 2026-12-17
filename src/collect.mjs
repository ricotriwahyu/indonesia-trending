// Collects Indonesian accounts, their recently active repositories, and star history.
import { normalizeLocation, SEARCH_CITIES } from './locations.mjs';
import { rangeQualifier, splitRange } from './trending.mjs';
import { dailyAdds, seedSeries } from './history.mjs';

const q = (s) => JSON.stringify(s);

/**
 * Finds accounts for a search query, splitting follower ranges so each query returns at most 1000 results.
 * @param {import('./github.mjs').GitHub} gh
 */
async function searchAccounts(gh, base, range, found, max) {
  const query = `${base} ${rangeQualifier(range)}`;
  const first = await gh.search('users', query);
  const total = first.total_count;
  if (total > 1000 && range[0] !== range[1]) {
    for (const part of splitRange(range).reverse()) {
      if (found.size >= max) return;
      await searchAccounts(gh, base, part, found, max);
    }
    return;
  }
  const add = (items) => {
    for (const u of items) if (found.size < max && !found.has(u.login.toLowerCase())) found.set(u.login.toLowerCase(), u.login);
  };
  add(first.items);
  const pages = Math.min(10, Math.ceil(Math.min(total, 1000) / 100));
  for (let page = 2; page <= pages && found.size < max; page++) add((await gh.search('users', query, { page })).items);
  gh.log(`  ${query}: ${total} (${found.size} accounts so far)`);
}

/**
 * Returns logins of Indonesian users and organizations, most-followed first.
 * @param {import('./github.mjs').GitHub} gh
 */
export async function findAccounts(gh, { minFollowers = 30, minOrgFollowers = 3, cityMinFollowers = 20, max = 8000 } = {}) {
  const found = new Map();
  await searchAccounts(gh, 'type:user location:Indonesia', [minFollowers, Infinity], found, max);
  await searchAccounts(gh, 'type:org location:Indonesia repos:>=1', [minOrgFollowers, Infinity], found, max);
  for (const city of SEARCH_CITIES) {
    if (found.size >= max) break;
    await searchAccounts(gh, `location:${q(city)} -location:Indonesia`, [cityMinFollowers, Infinity], found, max);
  }
  return [...found.values()];
}

const OWNER_FIELDS = `
  __typename login avatarUrl
  ... on User { name location followers { totalCount } }
  ... on Organization { name location }
  repositories(first: $repos, ownerAffiliations: OWNER, isFork: false, privacy: PUBLIC, orderBy: { field: PUSHED_AT, direction: DESC }) {
    nodes { nameWithOwner description url stargazerCount forkCount isArchived isTemplate pushedAt createdAt
      primaryLanguage { name color } }
  }`;

/**
 * Loads profile and recently pushed repositories for each login.
 * Only accounts whose location is Indonesian (or that are on the include list) are kept.
 * @param {import('./github.mjs').GitHub} gh
 * @param {string[]} logins
 * @param {{ include?: Set<string>, optout?: Set<string>, batch?: number, reposPerOwner?: number, minStars?: number, now?: number }} opts
 */
export async function loadOwners(gh, logins, { include = new Set(), optout = new Set(), batch = 25, reposPerOwner = 20, minStars = 5 } = {}) {
  const owners = new Map();
  const repos = [];
  const wanted = [...new Set([...logins, ...include])].filter((l) => !optout.has(l.toLowerCase()));
  for (let i = 0; i < wanted.length; i += batch) {
    if (gh.exhausted) {
      gh.log(`GraphQL budget low: stopped loading owners at ${i}/${wanted.length}`);
      break;
    }
    const slice = wanted.slice(i, i + batch);
    const query = `query($repos: Int!) { ${slice.map((l, j) => `o${j}: repositoryOwner(login: ${q(l)}) { ${OWNER_FIELDS} }`).join('\n')} }`;
    const data = await gh.graphql(query, { repos: reposPerOwner });
    slice.forEach((login, j) => {
      const o = data[`o${j}`];
      if (!o) return;
      const city = normalizeLocation(o.location) ?? (include.has(o.login.toLowerCase()) ? 'Indonesia' : null);
      if (!city) return;
      owners.set(o.login.toLowerCase(), {
        login: o.login,
        name: o.name || null,
        avatarUrl: o.avatarUrl,
        city,
        type: o.__typename,
        followers: o.followers?.totalCount ?? null,
      });
      for (const r of o.repositories?.nodes ?? []) {
        if (r.isArchived || r.isTemplate || r.stargazerCount < minStars) continue;
        repos.push({
          nameWithOwner: r.nameWithOwner,
          owner: o.login,
          description: r.description,
          language: r.primaryLanguage?.name ?? null,
          languageColor: r.primaryLanguage?.color ?? null,
          stars: r.stargazerCount,
          forks: r.forkCount,
          url: r.url,
          pushedAt: r.pushedAt,
          createdAt: r.createdAt,
        });
      }
    });
    if ((i / batch) % 20 === 0) gh.log(`  owners ${Math.min(i + batch, wanted.length)}/${wanted.length}, repos ${repos.length}, points left ${gh.remaining}`);
  }
  return { owners, repos };
}

/**
 * Fetches daily star history for repositories that have no history yet, most promising first,
 * within a REST request budget. Returns nameWithOwner → (date → star count).
 * @param {import('./github.mjs').GitHub} gh
 * @param {{ nameWithOwner: string, stars: number, pushedAt?: string }[]} repos
 * @param {{ stars: Record<string, (number|null)[]>, dates: string[] }} history
 */
export async function loadSeeds(gh, repos, history, { today, budget = 700, reserve = 50, now = Date.now(), concurrency = 6 } = {}) {
  const seeds = new Map();
  const hasPast = (name) => (history.stars[name] ?? []).some((v, i) => v != null && history.dates[i] < today);
  const recent = (r) => now - Date.parse(r.pushedAt ?? 0) < 30 * 86_400_000;
  const queue = repos
    .filter((r) => !hasPast(r.nameWithOwner))
    .sort((a, b) => Number(recent(b)) - Number(recent(a)) || b.stars - a.stars);
  let used = 0;
  let next = 0;
  const worker = async () => {
    while (next < queue.length && used < budget && gh.coreRemaining > reserve) {
      const r = queue[next++];
      used++;
      const weeks = await gh.rest(`/repos/${r.nameWithOwner}/stargazers/history`);
      if (Array.isArray(weeks)) seeds.set(r.nameWithOwner, seedSeries(r.stars, dailyAdds(weeks), today));
    }
  };
  await Promise.all(Array.from({ length: concurrency }, worker));
  return { seeds, queued: queue.length, requested: used };
}
