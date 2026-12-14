import { formValues, showErrors, closeDialog, toast, referenceId, syncSaveButtons } from '../app.js';
import { checkName, checkMobile } from '../lib/validate.js';
import { configured, getSession, select, insert, update, isUuid, toCardModel } from '../lib/api.js';
import { listingDetailHTML, headline } from '../lib/render.js';

const params = new URLSearchParams(location.search);
const liveBox = document.querySelector('[data-live-listing]');
let listingId = liveBox ? params.get('id') : (document.querySelector('[data-save]')?.getAttribute('data-save') || '');
const live = () => configured() && isUuid(listingId);

function todayISO(offsetDays = 0) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// ----- Live listing page (listing.html?id=…) -----
async function loadLive() {
  const heading = liveBox.querySelector('[data-live-heading]');
  const message = liveBox.querySelector('[data-live-message]');
  const notFound = (text) => {
    heading.textContent = 'Listing not available';
    message.innerHTML = '';
    message.append(text + ' ');
    const a = document.createElement('a');
    a.href = 'listings.html';
    a.textContent = 'Browse verified homes';
    message.append(a);
  };
  if (!isUuid(listingId)) { notFound('This link is incomplete.'); return; }
  if (!configured()) { notFound('Live listings open when VeriGhar launches.'); return; }
  try {
    const [row] = await select('listings_public', `select=*&id=eq.${listingId}`);
    if (!row) { notFound('It may have been rented, sold or removed.'); return; }
    const l = toCardModel(row);
    liveBox.innerHTML = listingDetailHTML(l);
    document.title = `${headline(l)} in ${l.locality} — VeriGhar`;
    syncSaveButtons(liveBox);
  } catch (err) {
    notFound(err.message);
  }
}
if (liveBox) loadLive();

// ----- Contact / visit request -----
const contact = document.querySelector('[data-contact-form]');
if (contact) {
  const date = contact.elements.namedItem('date');
  date.min = todayISO(0);
  date.max = todayISO(60);

  contact.addEventListener('submit', async (e) => {
    e.preventDefault();
    const v = formValues(contact);
    const errors = {};
    const n = checkName(v.name); if (n) errors.name = n;
    const m = checkMobile(v.mobile); if (m) errors.mobile = m;
    if (!v.date) errors.date = 'Choose a visit date.';
    else if (v.date < date.min || v.date > date.max) errors.date = 'Pick a date within the next 60 days.';
    if (!v.consent) errors.consent = 'Please agree so we can share your verified name.';
    if (!showErrors(contact, errors)) return;

    const done = contact.querySelector('[data-contact-done]');
    const submit = contact.querySelector('button[type="submit"]');

    if (!live()) {
      done.textContent = `Request ${referenceId('VR')} noted. In the live app the lister is notified and you'll get a confirmation by SMS.`;
      done.hidden = false;
      submit.disabled = true;
      toast('Visit request ready');
      return;
    }

    const session = getSession();
    if (!session) {
      toast('Please log in to send the request');
      location.href = `login.html?next=${encodeURIComponent(`listing.html?id=${listingId}`)}`;
      return;
    }
    submit.disabled = true;
    try {
      await update('profiles', `id=eq.${session.user.id}`, { full_name: v.name.trim() }).catch(() => null);
      await insert('visit_requests', { listing_id: listingId, visit_date: v.date, message: String(v.message || '').trim() || null }, { returning: false });
      done.textContent = 'Request sent. The owner will accept or suggest a change; track it in My account.';
      done.hidden = false;
      toast('Visit request sent');
    } catch (err) {
      showErrors(contact, { consent: err.message });
      submit.disabled = false;
    }
  });
}

// ----- Report -----
const report = document.querySelector('[data-report-form]');
if (report) {
  report.addEventListener('submit', async (e) => {
    e.preventDefault();
    const v = formValues(report);
    if (!showErrors(report, v.reason ? {} : { reason: 'Choose what is wrong.' })) return;
    const done = report.querySelector('[data-report-done]');
    const submit = report.querySelector('button[type="submit"]');
    submit.disabled = true;
    try {
      if (configured()) {
        await insert('reports', { listing_id: isUuid(listingId) ? listingId : null, reason: v.reason, details: String(v.details || '').trim().slice(0, 1500) || null },
          { requireLogin: false, returning: false });
        done.textContent = 'Report received. Our team reviews every report within 24 hours.';
      } else {
        done.textContent = `Report ${referenceId('FR')} recorded. Our team reviews reports within 24 hours.`;
      }
      done.hidden = false;
      setTimeout(() => closeDialog(report.closest('dialog')), 2500);
    } catch (err) {
      showErrors(report, { reason: err.message });
      submit.disabled = false;
    }
  });
}
