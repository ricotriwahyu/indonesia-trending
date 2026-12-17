// Trending Indonesia front end: loads the static JSON API and renders lists with filters.
const T = {
  id: {
    title: 'Lagi naik di open source Indonesia',
    subtitle: 'Repositori dan developer Indonesia yang paling banyak dapat bintang di GitHub. Diperbarui tiap pagi.',
    repos: 'Repositori', developers: 'Developer', daily: 'Hari ini', weekly: 'Minggu ini', monthly: 'Bulan ini',
    language: 'Bahasa', city: 'Kota', search: 'Cari', searchPlaceholder: 'Cari nama, deskripsi…',
    allLanguages: 'Semua bahasa', allCities: 'Semua kota', empty: 'Belum ada yang cocok dengan filter ini.',
    how: 'Cara kerja', optout: 'Minta dihapus', include: 'Daftarkan akunmu',
    disclaimer: 'Tidak berafiliasi dengan GitHub. Data dari GitHub API publik; hanya akun yang lokasinya di Indonesia.',
    starsPeriod: { daily: 'bintang hari ini', weekly: 'bintang minggu ini', monthly: 'bintang bulan ini' },
    partial: 'data riwayat belum lengkap',
    shown: (n, total) => `Menampilkan ${n} dari ${total}`,
    updated: (d, s) => `Diperbarui ${d} · ${s.accounts.toLocaleString('id-ID')} akun, ${s.repositories.toLocaleString('id-ID')} repositori dipantau`,
    topRepo: 'Repo terpanas', reposTrending: (n) => `${n} repo naik`, noDesc: 'Tanpa deskripsi', error: 'Gagal memuat data. Coba muat ulang.',
  },
  en: {
    title: 'Rising in Indonesian open source',
    subtitle: 'Repositories and developers from Indonesia gaining the most GitHub stars. Updated every morning.',
    repos: 'Repositories', developers: 'Developers', daily: 'Today', weekly: 'This week', monthly: 'This month',
    language: 'Language', city: 'City', search: 'Search', searchPlaceholder: 'Search name, description…',
    allLanguages: 'All languages', allCities: 'All cities', empty: 'Nothing matches these filters yet.',
    how: 'How it works', optout: 'Opt out', include: 'Add your account',
    disclaimer: 'Not affiliated with GitHub. Data from the public GitHub API; only accounts located in Indonesia.',
    starsPeriod: { daily: 'stars today', weekly: 'stars this week', monthly: 'stars this month' },
    partial: 'history still incomplete',
    shown: (n, total) => `Showing ${n} of ${total}`,
    updated: (d, s) => `Updated ${d} · watching ${s.accounts.toLocaleString('en-US')} accounts and ${s.repositories.toLocaleString('en-US')} repositories`,
    topRepo: 'Hottest repo', reposTrending: (n) => `${n} rising repo${n === 1 ? '' : 's'}`, noDesc: 'No description', error: 'Could not load data. Try reloading.',
  },
};

const params = new URLSearchParams(location.search);
const state = {
  tab: params.get('tab') === 'developers' ? 'developers' : 'repos',
  since: ['daily', 'weekly', 'monthly'].includes(params.get('since')) ? params.get('since') : 'daily',
  language: params.get('language') ?? '',
  city: params.get('city') ?? '',
  q: params.get('q') ?? '',
  lang: localStorage.getItem('lang') ?? (params.get('hl') === 'en' ? 'en' : 'id'),
};
const $ = (s) => document.querySelector(s);
const cache = new Map();
let meta = null;

const el = (tag, attrs = {}, ...children) => {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') node.className = v;
    else if (k === 'style') node.style.cssText = v;
    else node.setAttribute(k, v);
  }
  node.append(...children.flat().filter((c) => c != null && c !== false));
  return node;
};
const fmt = (n) => n.toLocaleString(state.lang === 'id' ? 'id-ID' : 'en-US');
const t = (k) => T[state.lang][k];
const avatar = (url, size) => {
  const u = new URL(url);
  u.searchParams.set('s', String(size));
  return u.href;
};

async function load(kind, since) {
  const key = `${kind}/${since}`;
  if (!cache.has(key)) cache.set(key, fetch(`api/${kind}/${since}.json`).then((r) => (r.ok ? r.json() : Promise.reject(new Error(r.status)))));
  return cache.get(key);
}

function syncUrl() {
  const p = new URLSearchParams();
  if (state.tab !== 'repos') p.set('tab', state.tab);
  if (state.since !== 'daily') p.set('since', state.since);
  for (const k of ['language', 'city', 'q']) if (state[k]) p.set(k, state[k]);
  history.replaceState(null, '', `${location.pathname}${p.size ? `?${p}` : ''}`);
}

function applyI18n() {
  document.documentElement.lang = state.lang;
  for (const n of document.querySelectorAll('[data-i18n]')) n.textContent = t(n.dataset.i18n);
  for (const n of document.querySelectorAll('[data-i18n-placeholder]')) n.placeholder = t(n.dataset.i18nPlaceholder);
  $('#lang').textContent = state.lang === 'id' ? 'EN' : 'ID';
  if (meta) fillFilters();
}

function fillFilters() {
  const lang = $('#language');
  lang.replaceChildren(el('option', { value: '' }, t('allLanguages')), ...meta.languages.map((l) => el('option', { value: l.name }, l.name)));
  lang.value = state.language;
  const city = $('#city');
  city.replaceChildren(el('option', { value: '' }, t('allCities')), ...meta.cities.map((c) => el('option', { value: c }, c)));
  city.value = state.city;
  $('#q').value = state.q;
  const when = new Date(meta.generatedAt).toLocaleString(state.lang === 'id' ? 'id-ID' : 'en-US', { dateStyle: 'long', timeStyle: 'short', timeZone: 'Asia/Jakarta' });
  $('#updated').textContent = t('updated')(`${when} WIB`, meta.stats);
  lang.disabled = state.tab === 'developers';
}

const matches = (item) => {
  const q = state.q.trim().toLowerCase();
  if (state.city && item.city !== state.city) return false;
  if (state.tab === 'repos') {
    if (state.language && item.language !== state.language) return false;
    return !q || `${item.nameWithOwner} ${item.description ?? ''} ${(item.topics ?? []).join(' ')}`.toLowerCase().includes(q);
  }
  return !q || `${item.login} ${item.name ?? ''} ${item.topRepo.nameWithOwner}`.toLowerCase().includes(q);
};

function repoItem(r) {
  const [owner, name] = r.nameWithOwner.split('/');
  return el(
    'li',
    { class: 'item' },
    el('div', { class: 'rank' }, String(r.rank)),
    el(
      'div',
      {},
      el('div', { class: 'title' }, el('img', { class: 'avatar', src: avatar(r.avatarUrl, 44), alt: '', loading: 'lazy', width: 22, height: 22 }), el('a', { href: r.url, rel: 'noopener' }, el('span', { class: 'owner' }, `${owner} / `), name)),
      el('p', { class: 'desc' }, r.description ?? t('noDesc')),
      el(
        'div',
        { class: 'meta' },
        r.language && el('span', {}, el('i', { class: 'dot', style: `background:${r.languageColor ?? 'var(--muted)'}` }), r.language),
        el('span', { title: 'stars' }, '★ ', fmt(r.stars)),
        el('span', { title: 'forks' }, '⑂ ', fmt(r.forks)),
        el('span', { class: 'city' }, r.city),
      ),
    ),
    el('div', { class: 'gain', title: r.partial ? t('partial') : null }, el('strong', {}, `+${fmt(r.starsInPeriod)}${r.partial ? '*' : ''}`), el('small', {}, t('starsPeriod')[state.since])),
  );
}

function devItem(d) {
  return el(
    'li',
    { class: 'item' },
    el('div', { class: 'rank' }, String(d.rank)),
    el(
      'div',
      {},
      el(
        'div',
        { class: 'dev' },
        el('img', { class: 'avatar big', src: avatar(d.avatarUrl, 88), alt: '', loading: 'lazy', width: 44, height: 44 }),
        el('div', { class: 'who' }, el('b', {}, el('a', { href: `https://github.com/${d.login}`, rel: 'noopener' }, d.name || d.login)), el('span', {}, `@${d.login} · `, el('span', { class: 'city' }, d.city))),
      ),
      el('p', { class: 'toprepo' }, `${t('topRepo')}: `, el('a', { href: d.topRepo.url, rel: 'noopener' }, d.topRepo.nameWithOwner), d.topRepo.description ? ` · ${d.topRepo.description}` : '', ` · ${t('reposTrending')(d.trendingRepos)}`),
    ),
    el('div', { class: 'gain' }, el('strong', {}, `+${fmt(d.starsInPeriod)}`), el('small', {}, t('starsPeriod')[state.since])),
  );
}

async function render() {
  for (const b of document.querySelectorAll('[data-tab]')) b.setAttribute('aria-selected', String(b.dataset.tab === state.tab));
  for (const b of document.querySelectorAll('[data-since]')) b.setAttribute('aria-pressed', String(b.dataset.since === state.since));
  $('#language').disabled = state.tab === 'developers';
  syncUrl();
  try {
    const data = await load(state.tab, state.since);
    const items = data.items.filter(matches);
    $('#list').replaceChildren(...items.slice(0, 100).map(state.tab === 'repos' ? repoItem : devItem));
    $('#empty').hidden = items.length > 0;
    $('#summary').textContent = t('shown')(Math.min(items.length, 100), data.items.length);
  } catch {
    $('#list').replaceChildren();
    $('#summary').textContent = t('error');
  }
}

document.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => ((state.tab = b.dataset.tab), render())));
document.querySelectorAll('[data-since]').forEach((b) => b.addEventListener('click', () => ((state.since = b.dataset.since), render())));
$('#language').addEventListener('change', (e) => ((state.language = e.target.value), render()));
$('#city').addEventListener('change', (e) => ((state.city = e.target.value), render()));
let timer;
$('#q').addEventListener('input', (e) => {
  clearTimeout(timer);
  timer = setTimeout(() => ((state.q = e.target.value), render()), 150);
});
$('#lang').addEventListener('click', () => {
  state.lang = state.lang === 'id' ? 'en' : 'id';
  localStorage.setItem('lang', state.lang);
  applyI18n();
  render();
});
$('#theme').addEventListener('click', () => {
  const dark = document.documentElement.dataset.theme ? document.documentElement.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
  document.documentElement.dataset.theme = dark ? 'light' : 'dark';
  localStorage.setItem('theme', document.documentElement.dataset.theme);
});

applyI18n();
fetch('api/meta.json')
  .then((r) => r.json())
  .then((m) => {
    meta = m;
    fillFilters();
  })
  .catch(() => {});
render();
