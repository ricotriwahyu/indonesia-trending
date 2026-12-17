// Pure ranking logic: no network, easy to test.

export const PERIODS = /** @type {const} */ ({ daily: 1, weekly: 7, monthly: 30 });
/**
 * @typedef {{ login: string, name?: string|null, avatarUrl: string, location?: string|null, city: string, type: 'User'|'Organization', followers?: number }} Owner
 * @typedef {{ nameWithOwner: string, owner: string, description?: string|null, language?: string|null, languageColor?: string|null,
 *   stars: number, forks: number, url: string, pushedAt?: string, createdAt?: string, topics?: string[],
 *   gains: Record<keyof typeof PERIODS, { stars: number, partial: boolean }> }} Repo
 */

/**
 * Ranks repositories for one period. Ties are broken by gain relative to size, then total stars.
 * @param {Repo[]} repos
 * @param {keyof typeof PERIODS} period
 * @param {{ min?: number, limit?: number }} [opts]
 */
export function rankRepos(repos, period, { min = 1, limit = 300 } = {}) {
  return repos
    .filter((r) => r.gains[period].stars >= min)
    .sort(
      (a, b) =>
        b.gains[period].stars - a.gains[period].stars ||
        b.gains[period].stars / b.stars - a.gains[period].stars / a.stars ||
        b.stars - a.stars ||
        a.nameWithOwner.localeCompare(b.nameWithOwner),
    )
    .slice(0, limit)
    .map((r, i) => ({ rank: i + 1, ...r, starsInPeriod: r.gains[period].stars, partial: r.gains[period].partial }));
}

/**
 * Ranks developers (users, not organizations) by stars gained across all their repositories.
 * @param {Repo[]} repos
 * @param {Map<string, Owner>} owners keyed by lowercase login
 * @param {keyof typeof PERIODS} period
 */
export function rankDevelopers(repos, owners, period, { min = 1, limit = 200 } = {}) {
  /** @type {Map<string, { owner: Owner, stars: number, repos: Repo[] }>} */
  const byOwner = new Map();
  for (const r of repos) {
    const owner = owners.get(r.owner.toLowerCase());
    if (!owner || owner.type !== 'User') continue;
    const gained = r.gains[period].stars;
    if (!gained) continue;
    const entry = byOwner.get(owner.login) ?? { owner, stars: 0, repos: [] };
    entry.stars += gained;
    entry.repos.push(r);
    byOwner.set(owner.login, entry);
  }
  return [...byOwner.values()]
    .filter((e) => e.stars >= min)
    .sort((a, b) => b.stars - a.stars || a.owner.login.localeCompare(b.owner.login))
    .slice(0, limit)
    .map((e, i) => {
      const top = e.repos.sort((a, b) => b.gains[period].stars - a.gains[period].stars)[0];
      return {
        rank: i + 1,
        login: e.owner.login,
        name: e.owner.name ?? null,
        avatarUrl: e.owner.avatarUrl,
        city: e.owner.city,
        starsInPeriod: e.stars,
        trendingRepos: e.repos.length,
        topRepo: { nameWithOwner: top.nameWithOwner, description: top.description ?? null, starsInPeriod: top.gains[period].stars, url: top.url },
      };
    });
}

/** Parses an opt-out / include list: one login per line, # comments allowed. */
export function parseLoginList(text) {
  return new Set(
    text
      .split(/\r?\n/)
      .map((l) => l.replace(/#.*/, '').trim().toLowerCase())
      .filter((l) => /^[a-z0-9-]{1,39}$/.test(l)),
  );
}

/** Splits a follower range so each search query stays under GitHub's 1000-result cap. */
export function splitRange([lo, hi]) {
  if (hi === Infinity) return [[lo, lo * 2 - 1], [lo * 2, Infinity]];
  const mid = Math.floor((lo + hi) / 2);
  return [[lo, mid], [mid + 1, hi]];
}

export const rangeQualifier = ([lo, hi]) => (hi === Infinity ? `followers:>=${lo}` : lo === hi ? `followers:${lo}` : `followers:${lo}..${hi}`);
