// Minimal GitHub API client: REST search with pacing, GraphQL with retries and a point budget.

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class GitHub {
  /** @param {{ token: string, log?: (msg: string) => void, minRemaining?: number }} opts */
  constructor({ token, log = () => {}, minRemaining = 40 }) {
    if (!token) throw new Error('A GitHub token is required (GITHUB_TOKEN or GH_TOKEN).');
    this.token = token;
    this.log = log;
    this.minRemaining = minRemaining;
    this.remaining = Infinity;
    this.coreRemaining = Infinity;
    this.pointsUsed = 0;
    this.lastSearch = 0;
  }

  get headers() {
    return {
      authorization: `bearer ${this.token}`,
      'user-agent': 'indonesia-trending',
      accept: 'application/vnd.github+json',
      'x-github-api-version': '2022-11-28',
    };
  }

  /** True when the GraphQL budget is nearly spent and collection should stop. */
  get exhausted() {
    return this.remaining < this.minRemaining;
  }

  /** REST search, paced to the 30 requests/minute search limit. */
  async search(kind, q, { page = 1, perPage = 100 } = {}) {
    for (let attempt = 0; ; attempt++) {
      const wait = this.lastSearch + 2_100 - Date.now();
      if (wait > 0) await sleep(wait);
      this.lastSearch = Date.now();
      const url = `https://api.github.com/search/${kind}?q=${encodeURIComponent(q)}&per_page=${perPage}&page=${page}`;
      const res = await fetch(url, { headers: this.headers });
      if (res.ok) return res.json();
      const retryable = res.status === 403 || res.status === 429 || res.status >= 500;
      if (!retryable || attempt >= 4) throw new Error(`search ${q} → HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
      const reset = Number(res.headers.get('x-ratelimit-reset')) * 1000;
      const delay = res.headers.get('retry-after') ? Number(res.headers.get('retry-after')) * 1000 : reset > Date.now() ? reset - Date.now() + 1000 : 5_000 * (attempt + 1);
      this.log(`search throttled (${res.status}), waiting ${Math.round(delay / 1000)}s`);
      await sleep(Math.min(delay, 90_000));
    }
  }

  /**
   * REST GET with retries. Tracks the core rate limit in `coreRemaining`.
   * Returns null for 404/403-not-rate-limited (deleted or restricted repositories).
   */
  async rest(pathname) {
    for (let attempt = 0; ; attempt++) {
      let res;
      try {
        res = await fetch(`https://api.github.com${pathname}`, { headers: this.headers });
      } catch (error) {
        if (attempt >= 3) throw error;
        await sleep(2_000 * (attempt + 1));
        continue;
      }
      const left = Number(res.headers.get('x-ratelimit-remaining'));
      if (Number.isFinite(left)) this.coreRemaining = left;
      if (res.ok) return res.json();
      const limited = res.status === 429 || (res.status === 403 && (left === 0 || res.headers.get('retry-after')));
      if (res.status === 404 || res.status === 451 || (res.status === 403 && !limited)) return null;
      if (attempt >= 3) throw new Error(`GET ${pathname} → HTTP ${res.status}`);
      if (limited && left === 0) {
        this.coreRemaining = 0;
        return null; // budget spent: callers stop
      }
      await sleep(res.headers.get('retry-after') ? Number(res.headers.get('retry-after')) * 1000 : 3_000 * (attempt + 1));
    }
  }

  /** GraphQL with retries on 502/503 and secondary rate limits. Returns data; partial errors are logged. */
  async graphql(query, variables = {}) {
    const body = JSON.stringify({ query: query.includes('rateLimit') ? query : query.replace(/^\s*(query[^{]*)?\{/, (m) => `${m} rateLimit { cost remaining }`), variables });
    for (let attempt = 0; ; attempt++) {
      let res;
      try {
        res = await fetch('https://api.github.com/graphql', { method: 'POST', headers: { ...this.headers, 'content-type': 'application/json' }, body });
      } catch (error) {
        if (attempt >= 4) throw error;
        await sleep(2_000 * (attempt + 1));
        continue;
      }
      const text = await res.text();
      let json;
      try {
        json = JSON.parse(text);
      } catch {
        json = null;
      }
      if (res.ok && json?.data) {
        const rl = json.data.rateLimit;
        if (rl) {
          this.remaining = rl.remaining;
          this.pointsUsed += rl.cost;
        }
        for (const e of json.errors ?? []) if (e.type !== 'NOT_FOUND') this.log(`graphql: ${e.message}`);
        return json.data;
      }
      if (attempt >= 4 || (res.status < 500 && res.status !== 403 && res.status !== 429)) {
        throw new Error(`graphql → HTTP ${res.status}: ${text.slice(0, 200)}`);
      }
      const delay = res.headers.get('retry-after') ? Number(res.headers.get('retry-after')) * 1000 : 3_000 * (attempt + 1);
      this.log(`graphql HTTP ${res.status}, retry in ${Math.round(delay / 1000)}s`);
      await sleep(Math.min(delay, 90_000));
    }
  }
}
