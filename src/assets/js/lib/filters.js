// Search filters. Every value read from the URL is whitelisted or clamped, so a hand-edited URL can't break the page.

export const MODES = ['rent', 'sale'];
export const TYPES = ['flat', 'house', 'plot', 'pg', 'shop'];
export const SORTS = ['trust', 'newest', 'price-asc', 'price-desc'];
export const BADGE_RANK = { basic: 0, owner: 1, site: 2 };

export const DEFAULT_FILTERS = Object.freeze({
  mode: 'rent',
  q: '',
  type: '',
  bhk: 0,
  minPrice: 0,
  maxPrice: 0,
  verifiedOnly: true,
  sort: 'trust'
});

function intIn(value, min, max, fallback) {
  const n = Number.parseInt(String(value ?? ''), 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function clean(value, maxLen) {
  return String(value ?? '')
    .replace(/[\u0000-\u001F\u007F<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

/** Accepts URLSearchParams or a plain object. Always returns a complete, safe filter object. */
export function parseFilters(input) {
  const get = (k) => (input && typeof input.get === 'function' ? input.get(k) : input?.[k]);
  const mode = MODES.includes(get('mode')) ? get('mode') : DEFAULT_FILTERS.mode;
  const type = TYPES.includes(get('type')) ? get('type') : '';
  const sort = SORTS.includes(get('sort')) ? get('sort') : DEFAULT_FILTERS.sort;
  let minPrice = intIn(get('min'), 0, 1e10, 0);
  let maxPrice = intIn(get('max'), 0, 1e10, 0);
  if (maxPrice && minPrice > maxPrice) [minPrice, maxPrice] = [maxPrice, minPrice];
  const v = get('verified');
  return {
    mode,
    q: clean(get('q'), 60),
    type,
    bhk: intIn(get('bhk'), 0, 5, 0),
    minPrice,
    maxPrice,
    verifiedOnly: !(v === '0' || v === 'false' || v === false),
    sort
  };
}

/** Inverse of parseFilters: only non-default values go into the URL, so links stay short. */
export function filtersToParams(f) {
  const p = new URLSearchParams();
  p.set('mode', f.mode);
  if (f.q) p.set('q', f.q);
  if (f.type) p.set('type', f.type);
  if (f.bhk) p.set('bhk', String(f.bhk));
  if (f.minPrice) p.set('min', String(f.minPrice));
  if (f.maxPrice) p.set('max', String(f.maxPrice));
  if (!f.verifiedOnly) p.set('verified', '0');
  if (f.sort !== DEFAULT_FILTERS.sort) p.set('sort', f.sort);
  return p;
}

function norm(s) {
  return String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '');
}

export function matches(listing, f) {
  if (!listing || typeof listing !== 'object') return false;
  if (listing.mode !== f.mode) return false;
  if (f.type && listing.type !== f.type) return false;
  if (f.bhk) {
    // "4" means 4 or more
    if (f.bhk >= 4 ? (listing.bhk || 0) < 4 : listing.bhk !== f.bhk) return false;
  }
  if (f.minPrice && listing.price < f.minPrice) return false;
  if (f.maxPrice && listing.price > f.maxPrice) return false;
  if (f.verifiedOnly && (BADGE_RANK[listing.badge] ?? 0) < BADGE_RANK.owner) return false;
  if (f.q) {
    const hay = norm([listing.locality, listing.area, listing.title, listing.type, listing.description].join(' '));
    const words = norm(f.q).split(' ').filter(Boolean);
    if (!words.every((w) => hay.includes(w))) return false;
  }
  return true;
}

export function sortListings(list, sort) {
  const copy = list.slice();
  const byDate = (a, b) => String(b.postedOn).localeCompare(String(a.postedOn));
  switch (sort) {
    case 'newest':
      return copy.sort(byDate);
    case 'price-asc':
      return copy.sort((a, b) => a.price - b.price || byDate(a, b));
    case 'price-desc':
      return copy.sort((a, b) => b.price - a.price || byDate(a, b));
    default:
      return copy.sort((a, b) => (BADGE_RANK[b.badge] ?? 0) - (BADGE_RANK[a.badge] ?? 0) || byDate(a, b));
  }
}

export function applyFilters(list, f) {
  return sortListings((Array.isArray(list) ? list : []).filter((l) => matches(l, f)), f.sort);
}
