// Maps free-text GitHub profile locations to an Indonesian city or region.

/** [canonical name, ...patterns]. Order matters: more specific places first. */
const PLACES = [
  ['Tangerang', /\btangerang\b|\btangsel\b|\bserpong\b|\bbsd\b|\bciputat\b/],
  ['Depok', /\bdepok\b/],
  ['Bekasi', /\bbekasi\b|\bcikarang\b/],
  ['Bogor', /\bbogor\b|\bcibinong\b/],
  ['Jakarta', /\bjakarta\b|\bdki\b|\bjkt\b|\bbatavia\b/],
  ['Bandung', /\bbandung\b|\bcimahi\b/],
  ['Yogyakarta', /\byogyakarta\b|\byogya\b|\bjogja(karta)?\b|\bjogjakarta\b|\bsleman\b|\bbantul\b|\bdiy\b/],
  ['Surabaya', /\bsurabaya\b/],
  ['Sidoarjo', /\bsidoarjo\b/],
  ['Malang', /\bmalang\b|\bbatu, ?(east java|jawa timur)\b/],
  ['Semarang', /\bsemarang\b|\bsalatiga\b/],
  ['Surakarta', /\bsurakarta\b|\bsolo, ?(central java|jawa tengah|indonesia)\b/],
  ['Purwokerto', /\bpurwokerto\b|\bbanyumas\b/],
  ['Medan', /\bmedan\b/],
  ['Bali', /\bbali\b|\bdenpasar\b|\bbadung\b|\bgianyar\b|\bubud\b|\bcanggu\b/],
  ['Makassar', /\bmakassar\b/],
  ['Palembang', /\bpalembang\b/],
  ['Padang', /\bpadang\b/],
  ['Pekanbaru', /\bpekanbaru\b/],
  ['Batam', /\bbatam\b/],
  ['Balikpapan', /\bbalikpapan\b/],
  ['Samarinda', /\bsamarinda\b/],
  ['Pontianak', /\bpontianak\b/],
  ['Banjarmasin', /\bbanjarmasin\b|\bbanjarbaru\b/],
  ['Manado', /\bmanado\b/],
  ['Lampung', /\blampung\b/],
  ['Jember', /\bjember\b/],
  ['Kediri', /\bkediri\b/],
  ['Cirebon', /\bcirebon\b/],
  ['Tasikmalaya', /\btasikmalaya\b/],
  ['Aceh', /\baceh\b|\bbanda aceh\b/],
  ['Jambi', /\bjambi\b/],
  ['Mataram', /\bmataram\b|\blombok\b/],
  ['Kupang', /\bkupang\b/],
  ['Ambon', /\bambon\b/],
  ['Jayapura', /\bjayapura\b|\bpapua\b/],
];

const INDONESIA = /\bindonesia\b|\bindonesian\b|\bnusantara\b|^id$|,\s*id$|🇮🇩|\b(jawa|java|sumatera|sumatra|kalimantan|borneo|sulawesi)\b/;

/**
 * Returns the city/region for a location string, "Indonesia" when it only names the country,
 * or null when it does not look Indonesian.
 * @param {string | null | undefined} raw
 * @returns {string | null}
 */
export function normalizeLocation(raw) {
  if (!raw) return null;
  const s = raw.toLowerCase().normalize('NFKC').trim();
  for (const [name, re] of PLACES) if (re.test(s)) return name;
  return INDONESIA.test(s) ? 'Indonesia' : null;
}

/** City names used for extra search queries (profiles that name the city but not the country). */
export const SEARCH_CITIES = [
  'Jakarta', 'Bandung', 'Surabaya', 'Yogyakarta', 'Jogja', 'Malang', 'Semarang', 'Medan', 'Denpasar', 'Bali',
  'Makassar', 'Depok', 'Bogor', 'Tangerang', 'Bekasi', 'Surakarta', 'Palembang', 'Sidoarjo', 'Batam', 'Pekanbaru',
];
