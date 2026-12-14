// Formatting helpers. Pure functions: used in the browser and at build time (Node).

const inr = (() => {
  try {
    return new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });
  } catch {
    return null;
  }
})();

/** 18000 -> "18,000" (Indian digit grouping). Falls back to a manual grouping if Intl is missing. */
export function groupIN(value) {
  const n = Math.round(Number(value) || 0);
  if (inr) return inr.format(n);
  const s = String(Math.abs(n));
  const last3 = s.slice(-3);
  const rest = s.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',');
  return (n < 0 ? '-' : '') + (rest ? rest + ',' + last3 : last3);
}

function trimZeros(x) {
  return String(Number(x.toFixed(2)));
}

/** Sale prices in Lakh / Crore, rent as ₹ per month. Returns { main, suffix }. */
export function priceParts(price, mode) {
  const n = Number(price);
  if (!Number.isFinite(n) || n <= 0) return { main: 'Price on request', suffix: '' };
  if (mode === 'rent') return { main: '₹' + groupIN(n), suffix: '/month' };
  if (n >= 1e7) return { main: '₹' + trimZeros(n / 1e7) + ' Cr', suffix: '' };
  if (n >= 1e5) return { main: '₹' + trimZeros(n / 1e5) + ' Lakh', suffix: '' };
  return { main: '₹' + groupIN(n), suffix: '' };
}

export function priceText(price, mode) {
  const p = priceParts(price, mode);
  return p.suffix ? p.main + ' ' + p.suffix : p.main;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "2026-12-02" -> "2 Dec 2026". Parses the string itself so time zones can't shift the day. */
export function dateText(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
  if (!m) return '';
  const month = MONTHS[Number(m[2]) - 1];
  if (!month) return '';
  return Number(m[3]) + ' ' + month + ' ' + m[1];
}

export const TYPE_LABELS = {
  flat: 'Flat',
  house: 'Independent house',
  plot: 'Plot',
  pg: 'PG / hostel',
  shop: 'Shop / office'
};

export const BADGE_LABELS = {
  site: '✓ Site Verified',
  owner: 'Verified Owner',
  basic: 'Basic'
};
