import { formValues, showErrors, referenceId } from '../app.js';
import { checkMobile } from '../lib/validate.js';

const form = document.querySelector('[data-safety-report]');
if (form) {
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const v = formValues(form);
    const errors = {};
    if (String(v.details || '').trim().length < 10) errors.details = 'Tell us a little more (at least 10 characters).';
    if (String(v.mobile || '').trim()) {
      const m = checkMobile(v.mobile);
      if (m) errors.mobile = m;
    }
    if (!showErrors(form, errors)) return;
    const done = form.querySelector('[data-safety-done]');
    done.textContent = `Report ${referenceId('FR')} recorded. In the live service our team reviews every report within 24 hours.`;
    done.hidden = false;
    form.querySelector('button[type="submit"]').disabled = true;
  });
}
