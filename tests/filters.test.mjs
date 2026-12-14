import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { parseFilters, filtersToParams, applyFilters, matches, DEFAULT_FILTERS } from '../src/assets/js/lib/filters.js';

const listings = JSON.parse(await readFile(new URL('../src/data/listings.json', import.meta.url), 'utf8'));

test('defaults when the URL is empty', () => {
  assert.deepEqual(parseFilters(new URLSearchParams('')), { ...DEFAULT_FILTERS });
});

test('hostile or nonsense URL values are cleaned, not trusted', () => {
  const f = parseFilters(new URLSearchParams('mode=hack&type=<script>&bhk=999&min=-5&max=abc&sort=drop&q=%3Cimg%20src%3Dx%3EGomti'));
  assert.equal(f.mode, 'rent');
  assert.equal(f.type, '');
  assert.equal(f.bhk, 5);
  assert.equal(f.minPrice, 0);
  assert.equal(f.maxPrice, 0);
  assert.equal(f.sort, 'trust');
  assert.ok(!f.q.includes('<') && !f.q.includes('>'));
});

test('very long search text is cut to 60 characters', () => {
  assert.equal(parseFilters({ q: 'a'.repeat(500) }).q.length, 60);
});

test('min and max are swapped if entered backwards', () => {
  const f = parseFilters({ min: '30000', max: '10000' });
  assert.equal(f.minPrice, 10000);
  assert.equal(f.maxPrice, 30000);
});

test('round trip through the URL keeps the same filters', () => {
  const f = parseFilters({ mode: 'sale', q: 'Indira Nagar', type: 'house', bhk: '3', min: '100000', max: '9000000', verified: '0', sort: 'price-asc' });
  assert.deepEqual(parseFilters(filtersToParams(f)), f);
});

test('verified-only hides Basic listings', () => {
  const on = applyFilters(listings, { ...DEFAULT_FILTERS, mode: 'rent' });
  const off = applyFilters(listings, { ...DEFAULT_FILTERS, mode: 'rent', verifiedOnly: false });
  assert.ok(on.every((l) => l.badge !== 'basic'));
  assert.ok(off.some((l) => l.badge === 'basic'));
});

test('locality search is case-insensitive and needs every word', () => {
  const r = applyFilters(listings, { ...DEFAULT_FILTERS, mode: 'rent', q: 'gomti NAGAR' });
  assert.ok(r.length > 0);
  assert.ok(r.every((l) => /gomti nagar/i.test(l.locality + ' ' + l.area)));
  assert.equal(applyFilters(listings, { ...DEFAULT_FILTERS, q: 'gomti atlantis' }).length, 0);
});

test('4 BHK filter means 4 or more', () => {
  const r = applyFilters(listings, { ...DEFAULT_FILTERS, mode: 'sale', bhk: 4, verifiedOnly: false });
  assert.ok(r.length > 0 && r.every((l) => l.bhk >= 4));
});

test('price sorting works both ways', () => {
  const asc = applyFilters(listings, { ...DEFAULT_FILTERS, mode: 'sale', verifiedOnly: false, sort: 'price-asc' }).map((l) => l.price);
  const desc = applyFilters(listings, { ...DEFAULT_FILTERS, mode: 'sale', verifiedOnly: false, sort: 'price-desc' }).map((l) => l.price);
  assert.deepEqual(asc, [...asc].sort((a, b) => a - b));
  assert.deepEqual(desc, [...desc].sort((a, b) => b - a));
});

test('trust sort puts Site Verified first', () => {
  const r = applyFilters(listings, { ...DEFAULT_FILTERS, mode: 'rent', verifiedOnly: false });
  assert.equal(r[0].badge, 'site');
});

test('bad data never throws', () => {
  assert.equal(matches(null, DEFAULT_FILTERS), false);
  assert.deepEqual(applyFilters(undefined, DEFAULT_FILTERS), []);
});
