// HTML builders shared by the build script (pre-rendered pages) and the browser (filtered results).
// Every value from data passes through esc(), so listing text can never inject markup.

import { priceParts, dateText, TYPE_LABELS, BADGE_LABELS } from './format.js';

export function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const HOUSE_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M3 11l9-7 9 7v10H3z"/><path d="M9 21v-6h6v6"/></svg>';
const HEART_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 21l-8-8a5 5 0 017-7l1 1 1-1a5 5 0 017 7z"/></svg>';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Sample listings have pre-built pages; live listings from the database open in listing.html. */
export function listingUrl(l) {
  return UUID_RE.test(String(l.id)) ? `listing.html?id=${l.id}` : `home-${encodeURIComponent(l.id)}.html`;
}

export function headline(l) {
  const bhk = l.bhk && l.type !== 'plot' && l.type !== 'shop' && l.type !== 'pg' ? `${l.bhk} BHK ` : '';
  const kind = l.type === 'flat' ? 'flat' : (TYPE_LABELS[l.type] || 'Property').toLowerCase();
  return `${bhk}${kind}`.replace(/^./, (c) => c.toUpperCase());
}

export function badgeHTML(l) {
  const b = BADGE_LABELS[l.badge] ? l.badge : 'basic';
  let html = `<span class="badge badge-${b}">${esc(BADGE_LABELS[b])}</span>`;
  html += l.lister === 'agent'
    ? '<span class="badge badge-agent">RERA agent</span>'
    : '<span class="badge badge-basic">Owner listed</span>';
  return html;
}

export function metaLine(l) {
  const bits = [];
  if (l.sizeSqft) bits.push(`${Number(l.sizeSqft).toLocaleString('en-IN')} sq ft`);
  if (l.furnishing) bits.push(l.furnishing);
  if (l.tenants && l.mode === 'rent') bits.push(l.tenants);
  return bits.join(' · ');
}

export function listingCardHTML(l, { saved = false } = {}) {
  const p = priceParts(l.price, l.mode);
  const tint = [1, 2, 3, 4].includes(l.tint) ? l.tint : 1;
  const name = `${headline(l)} in ${l.locality}`;
  return `<article class="card listing-card" data-id="${esc(l.id)}">
  <div class="thumb tint-${tint}">${HOUSE_SVG}<span class="tag">${l.mode === 'rent' ? 'For rent' : 'For sale'}</span>${l.checks?.photos ? '<span class="geo">Photos taken in app</span>' : ''}</div>
  <button type="button" class="icon-btn save-btn js-only" data-save="${esc(l.id)}" aria-pressed="${saved ? 'true' : 'false'}" aria-label="Save ${esc(name)}">${HEART_SVG}</button>
  <div class="body">
    <div class="badge-row">${badgeHTML(l)}</div>
    <p class="price">${esc(p.main)}${p.suffix ? ` <small>${esc(p.suffix)}</small>` : ''}</p>
    <a class="title" href="${listingUrl(l)}">${esc(headline(l))} · ${esc(l.locality)}</a>
    <p class="meta">${esc(metaLine(l))}</p>
  </div>
</article>`;
}

function checkItem(ok, okText, noText) {
  return ok
    ? `<li><span class="ok" aria-hidden="true">✓</span><span>${okText}</span></li>`
    : `<li><span class="no" aria-hidden="true">–</span><span>${noText}</span></li>`;
}

export function checklistHTML(l) {
  const c = l.checks || {};
  return `<ul class="checklist">
    ${checkItem(c.kyc, 'Lister ID verified through DigiLocker with a live selfie match', 'Lister ID not yet verified')}
    ${checkItem(c.deed, 'Ownership papers matched with UP government records (IGRS UP / UP Bhulekh)', 'Ownership papers not yet checked')}
    ${checkItem(c.tax, 'House tax receipt and electricity bill in the owner’s name', 'Utility and tax bills not yet checked')}
    ${checkItem(c.photos, 'Photos taken inside the VeriGhar app at the property’s location', 'Photos not taken in the app')}
    ${checkItem(Boolean(c.visit), c.visit ? `VeriGhar team visited the property on ${esc(dateText(c.visit))}` : '', 'No site visit yet')}
  </ul>`;
}

export function listingDetailHTML(l) {
  const p = priceParts(l.price, l.mode);
  const tint = [1, 2, 3, 4].includes(l.tint) ? l.tint : 1;
  const name = `${headline(l)} in ${l.locality}`;
  const facts = [
    ['Type', TYPE_LABELS[l.type] || 'Property'],
    l.bhk ? ['Bedrooms', `${l.bhk} BHK`] : null,
    l.sizeSqft ? ['Size', `${Number(l.sizeSqft).toLocaleString('en-IN')} sq ft`] : null,
    l.furnishing ? ['Furnishing', l.furnishing] : null,
    l.floor ? ['Floor', l.floor] : null,
    l.mode === 'rent' && l.tenants ? ['Preferred tenants', l.tenants] : null,
    l.available ? ['Available', l.available] : null,
    ['Posted', dateText(l.postedOn)]
  ].filter(Boolean);
  const deposit = l.mode === 'rent' && l.deposit ? `<p class="muted">Security deposit ₹${Number(l.deposit).toLocaleString('en-IN')}</p>` : '';
  const amenities = Array.isArray(l.amenities) && l.amenities.length
    ? `<h3>Amenities</h3><ul class="amenities">${l.amenities.map((a) => `<li>${esc(a)}</li>`).join('')}</ul>` : '';
  const crumbMode = l.mode === 'rent' ? 'Rent' : 'Buy';
  return `<div class="container has-mobile-cta">
  <nav class="small page-head" aria-label="Breadcrumb"><a href="listings.html?mode=${esc(l.mode)}">${crumbMode}</a> › <a href="listings.html?mode=${esc(l.mode)}&amp;q=${encodeURIComponent(l.locality)}">${esc(l.locality)}</a> › <span aria-current="page">${esc(headline(l))}</span></nav>
  <div class="detail-layout">
    <div class="detail-main">
      <div class="gallery tint-${tint}" role="img" aria-label="Photo placeholder for ${esc(name)}">${HOUSE_SVG}${l.checks?.photos ? '<span class="thumb-geo geo-chip">Photos taken in app · GPS matched</span>' : ''}</div>
      <section class="card card-pad">
        <div class="badge-row">${badgeHTML(l)}</div>
        <h1 class="detail-title">${esc(headline(l))} in ${esc(l.locality)}</h1>
        <p class="muted">${esc(l.area ? l.area + ', ' : '')}${esc(l.locality)}, Lucknow</p>
        <dl class="facts">${facts.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>
      </section>
      <section class="card card-pad" aria-labelledby="checked-h">
        <h2 id="checked-h">What VeriGhar checked</h2>
        ${checklistHTML(l)}
        <p class="small muted">Badges show what we checked, not a guarantee of legal title. <a href="verify.html">How we verify</a></p>
      </section>
      <section class="card card-pad" aria-labelledby="about-h">
        <h2 id="about-h">About this home</h2>
        <p>${esc(l.description)}</p>
        ${amenities}
      </section>
    </div>
    <aside class="detail-side" aria-label="Price and contact">
      <div class="card card-pad">
        <p class="price-big">${esc(p.main)}${p.suffix ? ` <small>${esc(p.suffix)}</small>` : ''}</p>
        ${deposit}
        <p class="small">Listed by ${l.lister === 'agent' ? 'a RERA-registered agent' : 'the owner'}. Phone numbers stay hidden until you both agree.</p>
        <div class="action-stack">
          <button type="button" class="btn btn-primary btn-block js-only" data-open="contact-dialog">Contact ${l.lister === 'agent' ? 'agent' : 'owner'} securely</button>
          <noscript><p class="form-alert error">Turn on JavaScript to contact the ${l.lister === 'agent' ? 'agent' : 'owner'}.</p></noscript>
          <div class="action-row">
            <button type="button" class="btn btn-secondary js-only" data-save="${esc(l.id)}" aria-pressed="false">Save</button>
            <button type="button" class="btn btn-secondary js-only" data-share>Share</button>
          </div>
          <a class="btn btn-secondary btn-block" href="safety.html#escrow">How token escrow works</a>
          <button type="button" class="link-btn js-only" data-open="report-dialog">Report this listing</button>
        </div>
      </div>
      <div class="notice notice-warn" role="note">
        <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 3l10 18H2z"/><path d="M12 10v5M12 18v.5"/></svg>
        <div><strong>Never pay outside VeriGhar.</strong><span class="small">If anyone asks for UPI or cash before a visit, report them.</span></div>
      </div>
      <p class="sample-note">Sample listing for demonstration.</p>
    </aside>
  </div>
  <div class="mobile-cta" aria-label="Quick contact">
    <p class="price">${esc(p.main)}${p.suffix ? ` <small>${esc(p.suffix)}</small>` : ''}</p>
    <button type="button" class="btn btn-primary" data-open="contact-dialog">Contact securely</button>
  </div>
</div>`;
}
