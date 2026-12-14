import { showErrors, toast } from '../app.js';
import { configured, getSession, select, update, rpc, signOut, isUuid } from '../lib/api.js';
import { checkName } from '../lib/validate.js';
import { priceText, dateText, TYPE_LABELS } from '../lib/format.js';
import { esc } from '../lib/render.js';

const errorEl = document.querySelector('[data-account-error]');
const STATUS_TEXT = { pending: 'Waiting for verification', live: 'Live', rejected: 'Not approved', closed: 'Closed' };
const VISIT_TEXT = { sent: 'Waiting for owner', accepted: 'Accepted', declined: 'Declined', cancelled: 'Cancelled' };

function showError(message) {
  errorEl.textContent = message;
  errorEl.hidden = false;
}

function label(l) {
  const bhk = l.bhk && !['plot', 'shop', 'pg'].includes(l.type) ? `${l.bhk} BHK ` : '';
  return `${bhk}${(TYPE_LABELS[l.type] || 'Property').toLowerCase()} · ${l.locality}`;
}

function contactHTML(id) {
  return `<button type="button" class="btn btn-secondary btn-small" data-contact="${esc(id)}">Show contact</button><span class="small" data-contact-out="${esc(id)}"></span>`;
}

async function loadAll(uid) {
  const [profile] = await select('profiles', `select=full_name,phone,role,kyc&id=eq.${uid}`, { requireLogin: true });
  if (profile) {
    document.querySelector('[data-account-phone]').textContent = `Logged in as +${String(profile.phone || '').replace(/^\+?/, '')}`;
    document.querySelector('#a-name').value = profile.full_name || '';
    const kyc = { none: 'ID not verified yet — you’ll be asked to verify before your first listing goes live.', pending: 'ID verification in progress.', verified: '✓ ID verified.', failed: 'ID verification failed — contact support.' };
    document.querySelector('[data-kyc-line]').textContent = kyc[profile.kyc] || '';
    document.querySelector('[data-staff-link]').hidden = !['verifier', 'admin'].includes(profile.role);
  }

  const mine = await select('listings', `select=id,mode,type,bhk,locality,price,status,badge,reject_reason,created_at&owner_id=eq.${uid}&order=created_at.desc&limit=50`, { requireLogin: true });
  const myBox = document.querySelector('[data-my-listings]');
  myBox.innerHTML = mine.length ? `<ul class="row-list">${mine.map((l) => `
    <li>
      <div><strong>${esc(label(l))}</strong><br><span class="small muted">${esc(priceText(l.price, l.mode))} · posted ${esc(dateText(String(l.created_at).slice(0, 10)))}</span>
      ${l.status === 'rejected' && l.reject_reason ? `<br><span class="small error-inline">Reason: ${esc(l.reject_reason)}</span>` : ''}</div>
      <div class="row-actions"><span class="status status-${esc(l.status)}">${esc(STATUS_TEXT[l.status] || l.status)}</span>
      ${l.status === 'live' ? `<a class="btn btn-secondary btn-small" href="listing.html?id=${esc(l.id)}">View</a>` : ''}
      ${['pending', 'live'].includes(l.status) ? `<button type="button" class="btn btn-secondary btn-small" data-close-listing="${esc(l.id)}">${l.status === 'live' ? 'Mark rented / sold' : 'Withdraw'}</button>` : ''}</div>
    </li>`).join('')}</ul>` : '<p class="muted">No listings yet.</p>';

  const visits = await select('visit_requests', 'select=id,listing_id,requester_id,visit_date,message,status,created_at&order=created_at.desc&limit=100', { requireLogin: true });
  const myIds = new Set(mine.map((l) => l.id));
  const incoming = visits.filter((v) => myIds.has(v.listing_id));
  const outgoing = visits.filter((v) => v.requester_id === uid);

  const byId = new Map(mine.map((l) => [l.id, l]));
  const outIds = [...new Set(outgoing.map((v) => v.listing_id))].filter(isUuid);
  if (outIds.length) {
    const pub = await select('listings_public', `select=id,mode,type,bhk,locality,price&id=in.(${outIds.join(',')})`);
    pub.forEach((l) => byId.set(l.id, l));
  }

  document.querySelector('[data-incoming]').innerHTML = incoming.length ? `<ul class="row-list">${incoming.map((v) => `
    <li>
      <div><strong>${esc(dateText(v.visit_date))}</strong> · ${esc(byId.get(v.listing_id) ? label(byId.get(v.listing_id)) : 'Your listing')}
      ${v.message ? `<br><span class="small">“${esc(v.message)}”</span>` : ''}</div>
      <div class="row-actions"><span class="status status-${esc(v.status)}">${esc(VISIT_TEXT[v.status] || v.status)}</span>
      ${v.status === 'sent' ? `<button type="button" class="btn btn-primary btn-small" data-visit="${esc(v.id)}" data-to="accepted">Accept</button><button type="button" class="btn btn-secondary btn-small" data-visit="${esc(v.id)}" data-to="declined">Decline</button>` : ''}
      ${v.status === 'accepted' ? contactHTML(v.id) : ''}</div>
    </li>`).join('')}</ul>` : '<p class="muted">No requests yet.</p>';

  document.querySelector('[data-outgoing]').innerHTML = outgoing.length ? `<ul class="row-list">${outgoing.map((v) => {
    const l = byId.get(v.listing_id);
    return `<li>
      <div><strong>${esc(dateText(v.visit_date))}</strong> · ${l ? `<a href="listing.html?id=${esc(l.id)}">${esc(label(l))}</a>` : 'Listing no longer available'}</div>
      <div class="row-actions"><span class="status status-${esc(v.status)}">${esc(VISIT_TEXT[v.status] || v.status)}</span>
      ${v.status === 'sent' ? `<button type="button" class="btn btn-secondary btn-small" data-visit="${esc(v.id)}" data-to="cancelled">Cancel</button>` : ''}
      ${v.status === 'accepted' ? contactHTML(v.id) : ''}</div>
    </li>`;
  }).join('')}</ul>` : '<p class="muted">You haven’t requested any visits yet. <a href="listings.html">Browse homes</a></p>';
}

async function start() {
  if (!configured()) {
    document.querySelector('[data-preview-note]').hidden = false;
    return;
  }
  const session = getSession();
  if (!session) {
    location.replace('login.html?next=account.html');
    return;
  }
  document.querySelectorAll('[data-signed-in]').forEach((el) => { el.hidden = false; });
  const uid = session.user.id;

  const reload = () => loadAll(uid).catch((e) => showError(e.message));
  await reload();

  document.addEventListener('click', async (e) => {
    const t = e.target instanceof Element ? e.target : null;
    if (!t) return;
    const visitBtn = t.closest('[data-visit]');
    const closeBtn = t.closest('[data-close-listing]');
    const contactBtn = t.closest('[data-contact]');
    try {
      if (visitBtn) {
        visitBtn.disabled = true;
        await update('visit_requests', `id=eq.${visitBtn.dataset.visit}`, { status: visitBtn.dataset.to });
        toast('Updated');
        await reload();
      } else if (closeBtn) {
        closeBtn.disabled = true;
        await rpc('close_listing', { p_listing: closeBtn.dataset.closeListing });
        toast('Listing closed');
        await reload();
      } else if (contactBtn) {
        const [c] = await rpc('visit_contact', { p_request: contactBtn.dataset.contact });
        const out = document.querySelector(`[data-contact-out="${CSS.escape(contactBtn.dataset.contact)}"]`);
        out.textContent = c ? ` ${c.name || 'Name not set'} · +${String(c.phone || '').replace(/^\+?/, '')}` : ' Contact not available.';
        contactBtn.hidden = true;
      }
    } catch (err) {
      showError(err.message);
      if (visitBtn) visitBtn.disabled = false;
      if (closeBtn) closeBtn.disabled = false;
    }
  });

  const form = document.querySelector('[data-profile-form]');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = form.elements.namedItem('name').value.trim();
    const err = checkName(name);
    if (!showErrors(form, err ? { name: err } : {})) return;
    try {
      await update('profiles', `id=eq.${uid}`, { full_name: name });
      toast('Name saved');
    } catch (error) {
      showErrors(form, { name: error.message });
    }
  });

  document.querySelector('[data-signout]').addEventListener('click', async () => {
    await signOut();
    location.replace('index.html');
  });
}

start();
