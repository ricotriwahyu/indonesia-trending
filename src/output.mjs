// Turns collected data into the static JSON API and RSS feeds.
import { PERIODS, rankDevelopers, rankRepos } from './trending.mjs';

const esc = (s) => String(s ?? '').replace(/[<>&'"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' })[c]);

const LABEL = { daily: 'hari ini', weekly: 'minggu ini', monthly: 'bulan ini' };

/** RSS 2.0 feed of the top repositories for a period. */
export function rss(ranked, period, { siteUrl, generatedAt }) {
  const items = ranked.slice(0, 25).map(
    (r) => `    <item>
      <title>${esc(`#${r.rank} ${r.nameWithOwner} (+${r.starsInPeriod} ★)`)}</title>
      <link>${esc(r.url)}</link>
      <guid isPermaLink="false">${esc(`${r.nameWithOwner}@${generatedAt.slice(0, 10)}/${period}`)}</guid>
      <description>${esc([r.description, r.language && `Bahasa: ${r.language}`, `Total ${r.stars} bintang`, `Kota: ${r.city}`].filter(Boolean).join(' · '))}</description>
      <pubDate>${new Date(generatedAt).toUTCString()}</pubDate>
    </item>`,
  );
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>Trending Indonesia: repositori ${LABEL[period]}</title>
    <link>${esc(siteUrl)}</link>
    <atom:link href="${esc(`${siteUrl}feed/${period}.xml`)}" rel="self" type="application/rss+xml"/>
    <description>Repositori dari developer Indonesia yang paling banyak dapat bintang ${LABEL[period]}.</description>
    <language>id</language>
    <lastBuildDate>${new Date(generatedAt).toUTCString()}</lastBuildDate>
${items.join('\n')}
  </channel>
</rss>
`;
}

/**
 * Builds every output file as a map of relative path → content.
 * @param {{ owners: Map<string, any>, repos: any[], stats: object }} collected
 */
export function buildOutputs(collected, { siteUrl, generatedAt }) {
  const { owners, repos, stats } = collected;
  const withCity = repos.map((r) => ({ ...r, city: owners.get(r.owner.toLowerCase())?.city ?? 'Indonesia', avatarUrl: owners.get(r.owner.toLowerCase())?.avatarUrl }));
  const files = {};
  const languages = new Map();
  const cities = new Map();
  for (const period of Object.keys(PERIODS)) {
    const ranked = rankRepos(withCity, period).map(({ gains, pushedAt, createdAt, ...r }) => r);
    const devs = rankDevelopers(repos, owners, period);
    for (const r of ranked) {
      if (r.language) languages.set(r.language, r.languageColor);
      cities.set(r.city, (cities.get(r.city) ?? 0) + 1);
    }
    for (const d of devs) cities.set(d.city, (cities.get(d.city) ?? 0) + 1);
    files[`api/repos/${period}.json`] = JSON.stringify({ period, generatedAt, items: ranked });
    files[`api/developers/${period}.json`] = JSON.stringify({ period, generatedAt, items: devs });
    files[`feed/${period}.xml`] = rss(ranked, period, { siteUrl, generatedAt });
  }
  files['api/meta.json'] = JSON.stringify(
    {
      generatedAt,
      siteUrl,
      stats: { accounts: owners.size, repositories: repos.length, ...stats },
      languages: [...languages].sort((a, b) => a[0].localeCompare(b[0])).map(([name, color]) => ({ name, color })),
      cities: [...cities].sort((a, b) => b[1] - a[1]).map(([name]) => name),
    },
    null,
    2,
  );
  return files;
}
