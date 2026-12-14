// Staff verification desk. The page only hides itself from non-staff; the database enforces who can do what.
import { toast } from '../app.js';
import { configured, getSession, select, rpc, documentLink } from '../lib/api.js';
import { priceText, dateText, TYPE_LABELS } from '../lib/format.js';
import { esc } from '../lib/render.js';

const errorEl = document.querySelector('[data-admin-error]');
const DOC_NAMES = { deed: 'Sale deed / khatauni', tax: 'House tax receipt', bill: 'Electricity bill', owner_consent: "Owner's consent" };
const REASON_TEXT = { money: 'Asked for money before visit', fake: 'Fake property or photos', owner: 'Lister is not the owner', taken: 'Already rented or sold', other: 'Other' };

function showError(message) {
  errorEl.textContent = message;
  errorEl.hidden = false;
}

function today() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function listingCard(l) {
  const owner = l.owner || {};
  const docs = l.listing_documents || [];
  const id = esc(l.id);
  const bhk = l.bhk && !['plot', 'shop', 'pg'].includes(l.type) ? `${l.bhk} BHK ` : '';
  return `<article class="card card-pad review-card" data-review="${id}">
    <div class="section-row">
      <h2>${esc(bhk + (TYPE_LABELS[l.type] || l.type))} · ${esc(l.locality)}</h2>
      <span class="status status-pending">Submitted ${esc(dateText(String(l.created_at).slice(0, 10)))}</span>
    </div>
    <dl class="review-list">
      <dt>Lister</dt><dd>${esc(owner.full_name || 'Name not set')} · +${esc(String(owner.phone || '').replace(/^\+?/, ''))} · ID check: ${esc(owner.kyc || 'none')}</dd>
      <dt>Listed as</dt><dd>${l.lister === 'agent' ? `Agent (${esc(l.rera_number)})` : 'Owner'}</dd>
      <dt>Address</dt><dd>${esc(l.address)}, ${esc(l.pincode)}</dd>
      <dt>Price</dt><dd>${esc(priceText(l.price, l.mode))}</dd>
      <dt>Size</dt><dd>${esc(l.size_sqft)} sq ft</dd>
      ${l.description ? `<dt>Description</dt><dd>${esc(l.description)}</dd>` : ''}
    </dl>
    <h3>Documents</h3>
    ${docs.length ? `<ul class="row-list">${docs.map((d) => `<li><span>${esc(DOC_NAMES[d.kind] || d.kind)}</span><button type="button" class="btn btn-secondary btn-small" data-open-doc="${esc(d.storage_path)}">Open</button></li>`).join('')}</ul>` : '<p class="form-alert error">No documents uploaded.</p>'}
    <fieldset class="radio-row review-checks">
      <legend>Checks passed</legend>
      <label class="check"><input type="checkbox" name="kyc-${id}" ${owner.kyc === 'verified' ? 'checked' : ''}> <span>ID verified (DigiLocker + selfie)</span></label>
      <label class="check"><input type="checkbox" name="deed-${id}"> <span>Ownership matches IGRS UP / UP Bhulekh</span></label>
      <label class="check"><input type="checkbox" name="tax-${id}"> <span>House tax + electricity bill in the same name</span></label>
      <label class="check"><input type="checkbox" name="photos-${id}"> <span>Photos taken in the app at the property</span></label>
    </fieldset>
    <div class="form-grid">
      <div class="field">
        <label for="badge-${id}">Badge</label>
        <select class="input" id="badge-${id}" name="badge-${id}">
          <option value="owner">Verified Owner</option>
          <option value="site">Site Verified (needs visit date)</option>
          <option value="basic">Basic only</option>
        </select>
      </div>
      <div class="field">
        <label for="visit-${id}">Site visit date</label>
        <input class="input" type="date" id="visit-${id}" name="visit-${id}" max="${today()}">
      </div>
      <div class="field span-all">
        <label for="reason-${id}">Reason (required to reject)</label>
        <input class="input" id="reason-${id}" name="reason-${id}" maxlength="300" placeholder="e.g. Name on sale deed doesn't match ID">
      </div>
    </div>
    <div class="action-row">
      <button type="button" class="btn btn-primary" data-decide="approve" data-id="${id}">Approve and publish</button>
      <button type="button" class="btn btn-danger" data-decide="reject" data-id="${id}">Reject</button>
    </div>
  </article>`;
}

function reportRow(r) {
  return `<li>
    <div><strong>${esc(REASON_TEXT[r.reason] || r.reason)}</strong> · ${esc(dateText(String(r.created_at).slice(0, 10)))}
    ${r.listing_id ? ` · <a href="listing.html?id=${esc(r.listing_id)}">listing</a>` : ''}
    ${r.details ? `<br><span class="small">${esc(r.details)}</span>` : ''}
    ${r.contact_phone ? `<br><span class="small muted">Reporter: +91 ${esc(r.contact_phone)}</span>` : ''}</div>
    <div class="row-actions"><span class="status status-${esc(r.status)}">${esc(r.status)}</span>
    ${r.status === 'open' ? `<button type="button" class="btn btn-secondary btn-small" data-report="${esc(r.id)}" data-to="reviewing">Start review</button>` : ''}
    ${r.status !== 'closed' ? `<button type="button" class="btn btn-secondary btn-small" data-report="${esc(r.id)}" data-to="closed">Close</button>` : ''}</div>
  </li>`;
}

async function loadQueue() {
  const rows = await select('listings',
    'select=*,owner:profiles!listings_owner_id_fkey(full_name,phone,kyc),listing_documents(kind,storage_path)&status=eq.pending&order=created_at.asc&limit=50',
    { requireLogin: true });
  document.querySelector('[data-queue-count]').textContent = `(${rows.length})`;
  document.querySelector('[data-queue]').innerHTML = rows.length ? rows.map(listingCard).join('') : '<p class="muted">Nothing waiting. Well done.</p>';
}

async function loadReports() {
  const rows = await select('reports', 'select=*&status=neq.closed&order=created_at.asc&limit=100', { requireLogin: true });
  document.querySelector('[data-report-count]').textContent = `(${rows.length})`;
  document.querySelector('[data-reports]').innerHTML = rows.length ? `<ul class="row-list">${rows.map(reportRow).join('')}</ul>` : '<p class="muted">No open reports.</p>';
}

async function decide(btn) {
  const id = btn.dataset.id;
  const card = btn.closest('[data-review]');
  const val = (name) => card.querySelector(`[name="${CSS.escape(name + '-' + id)}"]`);
  const checks = Object.fromEntries(['kyc', 'deed', 'tax', 'photos'].map((k) => [k, val(k).checked]));
  const badge = val('badge').value;
  const visit = val('visit').value || null;
  const reason = val('reason').value.trim();
  if (btn.dataset.decide === 'reject' && !reason) { showError('Write a reason before rejecting — the owner will see it.'); val('reason').focus(); return; }
  if (btn.dataset.decide === 'approve' && badge !== 'basic' && !(checks.kyc && checks.deed)) { showError('A Verified badge needs the ID and ownership checks ticked.'); return; }
  if (btn.dataset.decide === 'approve' && badge === 'site' && !visit) { showError('Site Verified needs the visit date.'); val('visit').focus(); return; }
  card.querySelectorAll('button').forEach((b) => { b.disabled = true; });
  try {
    await rpc('review_listing', { p_listing: id, p_decision: btn.dataset.decide, p_badge: badge, p_checks: checks, p_site_visit: visit, p_reason: reason || null });
    toast(btn.dataset.decide === 'approve' ? 'Published' : 'Rejected');
    errorEl.hidden = true;
    await loadQueue();
  } catch (err) {
    showError(err.message);
    card.querySelectorAll('button').forEach((b) => { b.disabled = false; });
  }
}

async function start() {
  if (!configured()) { document.querySelector('[data-preview-note]').hidden = false; return; }
  const session = getSession();
  if (!session) { location.replace('login.html?next=admin.html'); return; }
  const [me] = await select('profiles', `select=role&id=eq.${session.user.id}`, { requireLogin: true }).catch(() => []);
  if (!me || !['verifier', 'admin'].includes(me.role)) { showError('This desk is for VeriGhar staff only.'); return; }

  document.querySelectorAll('[data-staff]').forEach((el) => { el.hidden = false; });
  await Promise.all([loadQueue(), loadReports()]).catch((e) => showError(e.message));

  document.addEventListener('click', async (e) => {
    const t = e.target instanceof Element ? e.target : null;
    if (!t) return;
    const tab = t.closest('[data-tab]');
    if (tab) {
      document.querySelectorAll('[data-tab]').forEach((b) => b.setAttribute('aria-selected', String(b === tab)));
      document.querySelectorAll('[data-panel]').forEach((p) => { p.hidden = p.dataset.panel !== tab.dataset.tab; });
      return;
    }
    const decideBtn = t.closest('[data-decide]');
    if (decideBtn) { decide(decideBtn); return; }
    const doc = t.closest('[data-open-doc]');
    if (doc) {
      // Open the tab first (browsers block pop-ups opened after a delay), then point it at the short-lived link.
      const tabWin = window.open('about:blank', '_blank');
      try {
        const url = await documentLink(doc.dataset.openDoc);
        if (tabWin) { tabWin.opener = null; tabWin.location.href = url; } else { location.href = url; }
      } catch (err) {
        if (tabWin) tabWin.close();
        showError(err.message);
      }
      return;
    }
    const rep = t.closest('[data-report]');
    if (rep) {
      try { await rpc('set_report_status', { p_report: rep.dataset.report, p_status: rep.dataset.to }); await loadReports(); }
      catch (err) { showError(err.message); }
    }
  });
}

start();
