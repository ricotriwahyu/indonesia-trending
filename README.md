# Trending Indonesia

[![CI](https://github.com/ricotriwahyu/indonesia-trending/actions/workflows/ci.yml/badge.svg)](https://github.com/ricotriwahyu/indonesia-trending/actions/workflows/ci.yml)
[![Build and deploy](https://github.com/ricotriwahyu/indonesia-trending/actions/workflows/deploy.yml/badge.svg)](https://github.com/ricotriwahyu/indonesia-trending/actions/workflows/deploy.yml)
![Dependencies](https://img.shields.io/badge/dependencies-0-brightgreen)
![License](https://img.shields.io/badge/license-MIT-blue)

**Which open source projects from Indonesia are taking off right now?** Trending Indonesia ranks repositories and developers based in Indonesia by the GitHub stars they gained today, this week and this month.

**Live site: https://ricotriwahyu.github.io/indonesia-trending/**

It is rebuilt every morning at 08:00 WIB by GitHub Actions and served from GitHub Pages: no server, no database, no dependencies.

<p align="center">
  <img src="docs/repos-light.png" alt="Repositories trending this week, light theme" width="49%" />
  <img src="docs/developers-dark.png" alt="Developers trending this month, dark theme" width="49%" />
</p>

## Features

- **Repositories and developers** tabs, for today, this week or this month.
- **Filters** by programming language and city (Jakarta, Bandung, Yogyakarta, Surabaya, Bali, …), plus search.
- **Shareable links**: filters live in the URL, e.g. [`?tab=developers&since=weekly&city=Bandung`](https://ricotriwahyu.github.io/indonesia-trending/?tab=developers&since=weekly&city=Bandung).
- **Bahasa Indonesia / English** toggle, light and dark theme.
- **JSON API and RSS feeds** for bots, newsletters and dashboards (see below).
- **Opt-out and opt-in** through issue forms.

## How it works

GitHub has no API for "trending", so the daily build works it out in three steps ([`scripts/build.mjs`](scripts/build.mjs)):

1. **Find Indonesian accounts.** The GitHub search API is queried for users and organizations whose profile location is Indonesia or an Indonesian city. Search returns at most 1,000 results per query, so follower ranges are split until each query fits ([`src/collect.mjs`](src/collect.mjs)). Free-text locations such as "Jaksel", "BSD City" or "Sleman, DIY" are mapped to a city ([`src/locations.mjs`](src/locations.mjs)).
2. **Load their repositories.** Each account's 20 most recently pushed public repositories are read with batched GraphQL queries. Forks, archived repositories, templates and repositories with fewer than 5 stars are skipped.
3. **Measure star growth.** Since July 2026 GitHub no longer lists who starred a repository, so star growth comes from two privacy-safe sources ([`src/history.mjs`](src/history.mjs)):
   - **Daily snapshots.** Every build stores each repository's star count. The site itself keeps the last 35 days in [`api/history.json`](https://ricotriwahyu.github.io/indonesia-trending/api/history.json), and the next build downloads it, so no data is committed to this repository.
   - **Seeding.** For a repository seen for the first time, GitHub's [`stargazers/history`](https://github.blog/changelog/2026-09-04-new-api-endpoint-provides-privacy-safe-star-history-data) endpoint (daily star counts, no usernames) rebuilds its last 30 days in one request. Recently pushed repositories are seeded first, within the API budget of the run.

"Today" is the change since the previous morning's build, "this week" since 7 days ago and "this month" since 30 days ago. When the exact start day is not known yet, the nearest later day is used and the number is marked with `*`. Stars can be removed, so gains never go below zero. A developer's score is the sum over their repositories; organizations appear only in the repositories tab.

The whole run fits in the default `GITHUB_TOKEN` budget (about 1,000 REST requests and 1,000 GraphQL points per hour). Adding an optional repository secret `TRENDING_TOKEN` (a fine-grained token with no permissions) raises the budget so new repositories are seeded faster.

## API

Static JSON, regenerated daily. No key, CORS enabled by GitHub Pages.

| Endpoint | Contents |
| --- | --- |
| [`api/meta.json`](https://ricotriwahyu.github.io/indonesia-trending/api/meta.json) | Build time, number of accounts and repositories, languages and cities |
| `api/repos/{daily,weekly,monthly}.json` | Up to 300 repositories: rank, name, description, language, stars, forks, city, `starsInPeriod`, `partial` |
| `api/developers/{daily,weekly,monthly}.json` | Up to 200 developers: rank, login, name, city, `starsInPeriod`, top repository |
| `api/history.json` | Star count per repository per day, last 35 days |
| `feed/{daily,weekly,monthly}.xml` | RSS 2.0, top 25 repositories |

```bash
curl -s https://ricotriwahyu.github.io/indonesia-trending/api/repos/weekly.json \
  | jq -r '.items[:5][] | "\(.rank). \(.nameWithOwner) +\(.starsInPeriod)★ (\(.city))"'
```

## Run it yourself

Node 22 or newer, no `npm install` needed.

```bash
npm test                                             # unit and pipeline tests, offline
npm run build:fixture                                # build ./site from test fixtures, offline

export GITHUB_TOKEN=$(gh auth token)
node scripts/build.mjs --max-accounts 300            # quick real run (a few minutes)
node scripts/build.mjs --history previous.json       # full daily run, continuing a history
npx serve site                                       # or any static file server
```

Useful options: `--seed-budget <n>` (history requests per run), `--save collected.json` and `--from collected.json` (save a collection and rebuild the site from it without the network), `--now <ISO date>`.

## Limits

- **Coverage.** Only accounts the search API can reach are included: users with at least 30 followers whose location names Indonesia, users with at least 20 followers whose location names a large city, and organizations with at least 3 followers. A developer with a smaller following or no location will be missed unless they [add themselves](https://github.com/ricotriwahyu/indonesia-trending/issues/new?template=include.yml).
- **Location is self-reported.** It comes from GitHub profiles as typed by their owners.
- **History builds up.** The first build only knows the history of repositories it could seed; others show up once two snapshots exist. Numbers marked `*` are partial.
- **Not affiliated with GitHub.** This is an independent project using the public GitHub API.

## Privacy and opt-out

Only public profile fields (login, display name, avatar, city) and public repository data are shown. No emails, no stargazer identities. To be removed, open an [opt-out issue](https://github.com/ricotriwahyu/indonesia-trending/issues/new?template=opt-out.yml) from your account: your login goes into [`data/optout.txt`](data/optout.txt) and disappears at the next build.

## License

[MIT](LICENSE) © Rico Tri Wahyu
