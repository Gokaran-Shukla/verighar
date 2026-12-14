import { test } from 'node:test';
import assert from 'node:assert/strict';
import { esc, listingCardHTML, listingDetailHTML } from '../src/assets/js/lib/render.js';
import { priceText, groupIN, dateText } from '../src/assets/js/lib/format.js';

const evil = {
  id: 'vg-999', mode: 'rent', type: 'flat', bhk: 2, locality: '<img src=x onerror=alert(1)>', area: '"quoted"',
  price: 18000, postedOn: '2026-12-01', lister: 'owner', badge: 'owner', tint: 1,
  checks: { kyc: true, deed: true, tax: true, photos: true, visit: null },
  amenities: ['<b>bold</b>'], description: '</script><script>alert(1)</script>'
};

test('escaping neutralises HTML', () => {
  assert.equal(esc('<a href="x">&\'</a>'), '&lt;a href=&quot;x&quot;&gt;&amp;&#39;&lt;/a&gt;');
});

test('listing text from data can never inject markup', () => {
  const html = listingCardHTML(evil) + listingDetailHTML(evil);
  assert.ok(!html.includes('<img src=x'));
  assert.ok(!html.includes('<script>'));
  assert.ok(!html.includes('<b>bold</b>'));
});

test('Indian price formats', () => {
  assert.equal(priceText(18000, 'rent'), '₹18,000 /month');
  assert.equal(priceText(8500000, 'sale'), '₹85 Lakh');
  assert.equal(priceText(21000000, 'sale'), '₹2.1 Cr');
  assert.equal(priceText(0, 'sale'), 'Price on request');
  assert.equal(groupIN(1234567), '12,34,567');
});

test('dates are formatted without time-zone drift', () => {
  assert.equal(dateText('2026-12-04'), '4 Dec 2026');
  assert.equal(dateText('nonsense'), '');
});
