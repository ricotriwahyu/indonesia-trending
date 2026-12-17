// Daily star-count history per repository.
//
// GitHub no longer lists stargazers publicly (July 2026), so gains are measured two ways:
//  1. Snapshots: each run stores today's star count; gains are differences between days.
//  2. Seeding: for repositories without history yet, GitHub's privacy-safe
//     /repos/{owner}/{repo}/stargazers/history endpoint (daily star counts per week)
//     rebuilds the past 30 days in one request.
//
// A snapshot for date D holds the star count at the start of UTC day D.

const DAY = 86_400_000;
export const KEEP_DAYS = 35;

export const utcDate = (ms) => new Date(ms).toISOString().slice(0, 10);
const dayStart = (date) => Date.parse(`${date}T00:00:00Z`);

/**
 * Converts the stargazers/history response into a map of UTC day start (ms) → stars added that day.
 * @param {{ week: number, days: number[] }[]} weeks
 */
export function dailyAdds(weeks) {
  const adds = new Map();
  for (const w of weeks ?? []) {
    (w.days ?? []).forEach((n, i) => adds.set(w.week * 1000 + i * DAY, n));
  }
  return adds;
}

/**
 * Rebuilds star counts at the start of each of the last `days` UTC days from the current count and daily additions.
 * @returns {Map<string, number>} date → count
 */
export function seedSeries(currentStars, adds, today, days = KEEP_DAYS) {
  // Today's value is the live count. Day D (past) is the count at the start of D:
  // the live count minus everything added from D up to now.
  const series = new Map([[today, currentStars]]);
  const todayMs = dayStart(today);
  let count = currentStars - (adds.get(todayMs) ?? 0);
  for (let d = 1; d <= days; d++) {
    const ms = todayMs - d * DAY;
    count -= adds.get(ms) ?? 0;
    series.set(utcDate(ms), Math.max(0, count));
  }
  return series;
}

/** Empty history. */
export const emptyHistory = () => ({ version: 1, dates: [], stars: {} });

/**
 * Adds today's snapshot (and seeded series) to the history and drops days older than KEEP_DAYS.
 * @param {{ dates: string[], stars: Record<string, (number|null)[]> }} prev
 * @param {{ nameWithOwner: string, stars: number }[]} repos
 * @param {Map<string, Map<string, number>>} seeds nameWithOwner → (date → count)
 * @param {string} today YYYY-MM-DD
 */
export function updateHistory(prev, repos, seeds, today) {
  const oldest = utcDate(dayStart(today) - KEEP_DAYS * DAY);
  const dates = [...new Set([...(prev?.dates ?? []), ...[...seeds.values()].flatMap((s) => [...s.keys()]), today])]
    .filter((d) => d >= oldest && d <= today)
    .sort();
  const index = new Map(dates.map((d, i) => [d, i]));
  const stars = {};
  const prevIndex = new Map((prev?.dates ?? []).map((d, i) => [d, i]));
  for (const r of repos) {
    const row = new Array(dates.length).fill(null);
    const old = prev?.stars?.[r.nameWithOwner];
    if (old) for (const [d, i] of prevIndex) if (index.has(d) && old[i] != null) row[index.get(d)] = old[i];
    const seed = seeds.get(r.nameWithOwner);
    if (seed) for (const [d, n] of seed) if (index.has(d) && row[index.get(d)] == null) row[index.get(d)] = n;
    row[index.get(today)] = r.stars;
    stars[r.nameWithOwner] = row;
  }
  return { version: 1, dates, stars };
}

/**
 * Stars gained in the last 1, 7 and 30 days, from the history.
 * When the exact start day is missing, the nearest later day is used and `partial` is set.
 */
export function gainsFromHistory(history, nameWithOwner, today) {
  const row = history.stars[nameWithOwner];
  const out = {};
  for (const [period, days] of [['daily', 1], ['weekly', 7], ['monthly', 30]]) {
    if (!row) {
      out[period] = { stars: 0, partial: true };
      continue;
    }
    const now = row[history.dates.indexOf(today)];
    const target = utcDate(dayStart(today) - days * DAY);
    const i = history.dates.findIndex((d, j) => d >= target && row[j] != null);
    const exact = i !== -1 && history.dates[i] === target;
    const base = i === -1 || history.dates[i] === today ? null : row[i];
    out[period] = base == null || now == null ? { stars: 0, partial: true } : { stars: Math.max(0, now - base), partial: !exact };
  }
  return out;
}
