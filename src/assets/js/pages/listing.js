import { formValues, showErrors, closeDialog, toast, referenceId } from '../app.js';
import { checkName, checkMobile } from '../lib/validate.js';

function todayISO(offsetDays = 0) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// ----- Contact / visit request -----
const contact = document.querySelector('[data-contact-form]');
if (contact) {
  const date = contact.elements.namedItem('date');
  date.min = todayISO(0);
  date.max = todayISO(60);

  contact.addEventListener('submit', (e) => {
    e.preventDefault();
    const v = formValues(contact);
    const errors = {};
    const n = checkName(v.name); if (n) errors.name = n;
    const m = checkMobile(v.mobile); if (m) errors.mobile = m;
    if (!v.date) errors.date = 'Choose a visit date.';
    else if (v.date < date.min || v.date > date.max) errors.date = 'Pick a date within the next 60 days.';
    if (!v.consent) errors.consent = 'Please agree so we can share your verified name.';
    if (!showErrors(contact, errors)) return;

    // No backend yet: confirm on screen. When the API exists, POST here and show its reference.
    const done = contact.querySelector('[data-contact-done]');
    done.textContent = `Request ${referenceId('VR')} noted. In the live app the lister is notified and you'll get a confirmation by SMS.`;
    done.hidden = false;
    contact.querySelector('button[type="submit"]').disabled = true;
    toast('Visit request ready');
  });
}

// ----- Report -----
const report = document.querySelector('[data-report-form]');
if (report) {
  report.addEventListener('submit', (e) => {
    e.preventDefault();
    const v = formValues(report);
    const errors = v.reason ? {} : { reason: 'Choose what is wrong.' };
    if (!showErrors(report, errors)) return;
    const done = report.querySelector('[data-report-done]');
    done.textContent = `Report ${referenceId('FR')} recorded. Our team reviews reports within 24 hours.`;
    done.hidden = false;
    report.querySelector('button[type="submit"]').disabled = true;
    setTimeout(() => closeDialog(report.closest('dialog')), 2500);
  });
}
