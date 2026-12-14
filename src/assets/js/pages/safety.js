import { formValues, showErrors, referenceId } from '../app.js';
import { checkMobile, normalizeMobile } from '../lib/validate.js';
import { configured, insert } from '../lib/api.js';

const UUID_IN = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

const form = document.querySelector('[data-safety-report]');
if (form) {
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const v = formValues(form);
    const errors = {};
    const details = String(v.details || '').trim();
    if (details.length < 10) errors.details = 'Tell us a little more (at least 10 characters).';
    const phone = String(v.mobile || '').trim();
    if (phone) {
      const m = checkMobile(phone);
      if (m) errors.mobile = m;
    }
    if (!showErrors(form, errors)) return;

    const done = form.querySelector('[data-safety-done]');
    const submit = form.querySelector('button[type="submit"]');
    submit.disabled = true;
    try {
      if (configured()) {
        const listingRef = String(v.listing || '');
        const id = (UUID_IN.exec(listingRef) || [])[0] || null;
        const fullDetails = (!id && listingRef ? `Listing: ${listingRef.slice(0, 200)}\n` : '') + details;
        await insert('reports', {
          listing_id: id, reason: 'other', details: fullDetails.slice(0, 1500),
          contact_phone: phone ? normalizeMobile(phone) : null
        }, { requireLogin: false, returning: false });
        done.textContent = 'Report received. Our team reviews every report within 24 hours.';
      } else {
        done.textContent = `Report ${referenceId('FR')} recorded. In the live service our team reviews every report within 24 hours.`;
      }
      done.hidden = false;
    } catch (err) {
      showErrors(form, { details: err.message });
      submit.disabled = false;
    }
  });
}
