import { pageData, syncSaveButtons } from '../app.js';
import { parseFilters, filtersToParams, applyFilters, DEFAULT_FILTERS } from '../lib/filters.js';
import { listingCardHTML } from '../lib/render.js';
import { isSaved } from '../lib/storage.js';
import { configured, select, toCardModel } from '../lib/api.js';

let all = pageData();
const form = document.querySelector('[data-filter-form]');
const results = document.querySelector('[data-results]');
const countEl = document.querySelector('[data-count]');
const emptyEl = document.querySelector('[data-empty]');
const sortEl = document.querySelector('[data-sort]');
const panel = document.querySelector('[data-filters]');
const toggle = document.querySelector('[data-filters-toggle]');
const $ = (name) => form.elements.namedItem(name);

let filters = parseFilters(new URLSearchParams(location.search));

function writeForm(f) {
  form.querySelectorAll('input[name="mode"]').forEach((r) => { r.checked = r.value === f.mode; });
  $('q').value = f.q;
  $('type').value = f.type;
  $('bhk').value = f.bhk ? String(f.bhk) : '';
  $('min').value = f.minPrice || '';
  $('max').value = f.maxPrice || '';
  $('verified').checked = f.verifiedOnly;
  sortEl.value = f.sort;
  const rent = f.mode === 'rent';
  $('min').step = rent ? '500' : '100000';
  $('max').step = rent ? '500' : '100000';
  $('max').placeholder = rent ? 'e.g. 20000' : 'e.g. 8000000';
}

function readForm() {
  const p = new URLSearchParams();
  const mode = form.querySelector('input[name="mode"]:checked');
  p.set('mode', mode ? mode.value : 'rent');
  p.set('q', $('q').value);
  p.set('type', $('type').value);
  p.set('bhk', $('bhk').value);
  p.set('min', $('min').value);
  p.set('max', $('max').value);
  p.set('verified', $('verified').checked ? '1' : '0');
  p.set('sort', sortEl.value);
  return parseFilters(p);
}

function render() {
  const list = applyFilters(all, filters);
  results.innerHTML = list.map((l) => listingCardHTML(l, { saved: isSaved(l.id) })).join('');
  const n = list.length;
  const what = filters.mode === 'rent' ? 'to rent' : 'for sale';
  countEl.textContent = `${n} ${n === 1 ? 'home' : 'homes'} ${what}${filters.q ? ` matching “${filters.q}”` : ''}`;
  emptyEl.hidden = n !== 0;
  syncSaveButtons(results);
}

function commit() {
  filters = readForm();
  const qs = filtersToParams(filters).toString();
  try {
    history.replaceState(null, '', `${location.pathname}?${qs}`);
  } catch { /* some embedded browsers block history; results still update */ }
  render();
}

let debounce;
form.addEventListener('input', (e) => {
  clearTimeout(debounce);
  const wait = e.target.name === 'q' || e.target.name === 'min' || e.target.name === 'max' ? 250 : 0;
  debounce = setTimeout(commit, wait);
});
form.addEventListener('change', commit);
form.addEventListener('submit', (e) => { e.preventDefault(); commit(); });
sortEl.addEventListener('change', commit);

document.querySelectorAll('[data-reset]').forEach((btn) => btn.addEventListener('click', () => {
  filters = { ...DEFAULT_FILTERS, mode: filters.mode };
  writeForm(filters);
  commit();
  $('q').focus();
}));

toggle.addEventListener('click', () => {
  const open = panel.getAttribute('data-collapsed') === 'true';
  panel.setAttribute('data-collapsed', open ? 'false' : 'true');
  toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
});

writeForm(filters);
if (all.length === 0) countEl.textContent = 'Listings could not be loaded. Please refresh the page.';
else render();

// With the backend on, real verified listings replace the samples as soon as there are any.
if (configured()) {
  select('listings_public', 'select=*&order=created_at.desc&limit=500')
    .then((rows) => {
      if (!Array.isArray(rows) || rows.length === 0) return;
      all = rows.map(toCardModel);
      document.querySelectorAll('.sample-note').forEach((n) => { n.hidden = true; });
      render();
    })
    .catch(() => { /* keep showing what we have; the page still works */ });
}
