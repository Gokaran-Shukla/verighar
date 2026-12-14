import { formValues, showErrors, referenceId, toast } from '../app.js';
import { validatePostStep, checkFile, normalizeMobile } from '../lib/validate.js';
import { readJSON, writeJSON, remove } from '../lib/storage.js';
import { TYPE_LABELS, priceText } from '../lib/format.js';
import { configured, getSession, insert, update, uploadDocument } from '../lib/api.js';

const STEPS = ['you', 'property', 'papers', 'consent'];
const DRAFT_KEY = 'vg.postDraft.v1';
const DRAFT_FIELDS = ['name', 'mobile', 'role', 'rera', 'mode', 'type', 'locality', 'address', 'pincode', 'bhk', 'size', 'price', 'description'];

const form = document.querySelector('[data-post-form]');
const el = (name) => form.elements.namedItem(name);
const stepEls = [...form.querySelectorAll('[data-step]')];
const labels = [...document.querySelectorAll('[data-step-label]')];
const backBtn = form.querySelector('[data-back]');
const nextBtn = form.querySelector('[data-next]');
const alertEl = form.querySelector('[data-post-alert]');
const done = document.querySelector('[data-post-done]');

let current = 0;

function setRadio(name, value) {
  form.querySelectorAll(`input[name="${name}"]`).forEach((r) => { r.checked = r.value === value; });
}

function syncConditional() {
  const v = formValues(form);
  const agent = v.role === 'agent';
  form.querySelector('[data-rera-field]').hidden = !agent;
  form.querySelector('[data-consent-doc]').hidden = !agent;
  const noBhk = v.type === 'plot' || v.type === 'shop';
  form.querySelector('[data-bhk-field]').hidden = noBhk;
  const rent = v.mode === 'rent';
  form.querySelector('[data-price-label]').textContent = rent ? 'Monthly rent (₹)' : 'Asking price (₹)';
  const n = Number(String(v.price || '').replace(/[,\s]/g, ''));
  form.querySelector('[data-price-hint]').textContent = n > 0 ? `Shown as ${priceText(n, v.mode)}` : (rent ? 'e.g. 15000' : 'e.g. 6500000 (₹65 Lakh)');
}

function show(i, { initial = false } = {}) {
  current = Math.max(0, Math.min(STEPS.length - 1, i));
  stepEls.forEach((s, k) => s.classList.toggle('is-active', k === current));
  labels.forEach((li, k) => {
    li.classList.toggle('done', k < current);
    if (k === current) li.setAttribute('aria-current', 'step'); else li.removeAttribute('aria-current');
  });
  backBtn.hidden = current === 0;
  nextBtn.textContent = current === STEPS.length - 1 ? 'Submit for verification' : 'Continue';
  alertEl.hidden = true;
  if (STEPS[current] === 'consent') buildReview();
  if (initial) return;
  const legend = stepEls[current].querySelector('legend');
  if (legend) {
    legend.setAttribute('tabindex', '-1');
    legend.focus({ preventScroll: true });
  }
  form.scrollIntoView({ block: 'start', behavior: 'smooth' });
}

function validateCurrent() {
  const step = STEPS[current];
  const v = formValues(form);
  let errors = {};
  if (step === 'papers') {
    const isPlot = v.type === 'plot';
    const add = (name, msg) => { if (msg) errors[name] = msg; };
    add('deed', checkFile(v.deed));
    add('tax', checkFile(v.tax, { required: !isPlot }));
    add('bill', checkFile(v.bill, { required: !isPlot }));
    if (v.role === 'agent') add('ownerConsent', checkFile(v.ownerConsent));
  } else {
    errors = validatePostStep(step, v);
    if (step === 'property' && (v.type === 'plot' || v.type === 'shop')) delete errors.bhk;
  }
  const ok = showErrors(form, errors, stepEls[current]);
  if (!ok) {
    const n = Object.keys(errors).length;
    alertEl.textContent = `Please fix ${n} ${n === 1 ? 'field' : 'fields'} before continuing.`;
    alertEl.hidden = false;
  }
  return ok;
}

function buildReview() {
  const v = formValues(form);
  const rows = [
    ['Name', v.name],
    ['Mobile', normalizeMobile(v.mobile)],
    ['Listing as', v.role === 'agent' ? `Agent (${String(v.rera || '').toUpperCase()})` : 'Owner'],
    ['Purpose', v.mode === 'rent' ? 'Rent out' : 'Sell'],
    ['Type', TYPE_LABELS[v.type] || '—'],
    ['Locality', v.locality],
    ['Address', `${v.address}, ${v.pincode}`],
    v.type !== 'plot' && v.type !== 'shop' ? ['Bedrooms', `${v.bhk} BHK`] : null,
    ['Size', `${v.size} sq ft`],
    ['Price', priceText(Number(String(v.price).replace(/[,\s]/g, '')), v.mode)],
    ['Documents', ['deed', 'tax', 'bill', 'ownerConsent'].filter((k) => v[k]).length + ' attached']
  ].filter(Boolean);
  const dl = form.querySelector('[data-review]');
  dl.replaceChildren();
  rows.forEach(([k, val]) => {
    const dt = document.createElement('dt'); dt.textContent = k;
    const dd = document.createElement('dd'); dd.textContent = val || '—';
    dl.append(dt, dd);
  });
}

function saveDraft() {
  const v = formValues(form);
  const draft = {};
  DRAFT_FIELDS.forEach((k) => { if (typeof v[k] === 'string') draft[k] = v[k].slice(0, 800); });
  writeJSON(DRAFT_KEY, draft);
}

function restoreDraft() {
  const d = readJSON(DRAFT_KEY, null);
  if (!d || typeof d !== 'object') return;
  DRAFT_FIELDS.forEach((k) => {
    if (typeof d[k] !== 'string') return;
    if (k === 'role' || k === 'mode') setRadio(k, d[k]);
    else if (el(k)) el(k).value = d[k];
  });
  toast('Restored your saved draft');
}

form.addEventListener('input', () => { syncConditional(); saveDraft(); });
form.addEventListener('change', syncConditional);

backBtn.addEventListener('click', () => show(current - 1));

function newId() {
  if (globalThis.crypto && crypto.randomUUID) return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

const EXT = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png' };
const DOC_KIND = { deed: 'deed', tax: 'tax', bill: 'bill', ownerConsent: 'owner_consent' };

// Kept between retries so a second click doesn't create a duplicate listing.
const submission = { id: null, uploaded: new Set(), listingSaved: false, docsSaved: false };

async function submitLive() {
  const session = getSession();
  if (!session) {
    saveDraft();
    location.href = 'login.html?next=post.html';
    return null;
  }
  const uid = session.user.id;
  const v = formValues(form);
  submission.id = submission.id || newId();
  const id = submission.id;
  const docs = Object.entries(DOC_KIND).filter(([field]) => v[field]).map(([field, kind]) => ({
    kind, file: v[field], path: `${uid}/${id}/${kind}.${EXT[v[field].type]}`
  }));

  for (const [i, d] of docs.entries()) {
    if (submission.uploaded.has(d.path)) continue;
    nextBtn.textContent = `Uploading documents (${i + 1} of ${docs.length})…`;
    await uploadDocument(d.path, d.file);
    submission.uploaded.add(d.path);
  }

  nextBtn.textContent = 'Saving your listing…';
  await update('profiles', `id=eq.${uid}`, { full_name: v.name.trim() }).catch(() => null);
  const noBhk = v.type === 'plot' || v.type === 'shop';
  if (!submission.listingSaved) {
    await insert('listings', {
      id, mode: v.mode, type: v.type, bhk: noBhk ? null : Number(v.bhk),
      locality: v.locality.trim(), address: v.address.trim(), pincode: v.pincode.trim(),
      size_sqft: Number(String(v.size).replace(/[,\s]/g, '')), price: Number(String(v.price).replace(/[,\s]/g, '')),
      description: String(v.description || '').trim() || null,
      lister: v.role === 'agent' ? 'agent' : 'owner',
      rera_number: v.role === 'agent' ? String(v.rera).trim().toUpperCase() : null
    }, { returning: false });
    submission.listingSaved = true;
  }
  if (!submission.docsSaved && docs.length) {
    await insert('listing_documents', docs.map((d) => ({ listing_id: id, kind: d.kind, storage_path: d.path })), { returning: false });
    submission.docsSaved = true;
  }
  return id.slice(0, 8).toUpperCase();
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!validateCurrent()) return;
  if (current < STEPS.length - 1) { show(current + 1); return; }

  let ref = referenceId('VG');
  if (configured()) {
    nextBtn.disabled = true;
    backBtn.disabled = true;
    try {
      const liveRef = await submitLive();
      if (!liveRef) return;
      ref = 'VG-' + liveRef;
    } catch (err) {
      alertEl.textContent = `${err.message} Your answers are kept — press Submit again to retry.`;
      alertEl.hidden = false;
      nextBtn.disabled = false;
      backBtn.disabled = false;
      nextBtn.textContent = 'Submit for verification';
      return;
    }
  }
  remove(DRAFT_KEY);
  form.hidden = true;
  document.querySelector('[data-stepper]').hidden = true;
  done.querySelector('[data-ref]').textContent = ref;
  if (configured()) {
    done.querySelector('[data-done-note]').textContent = 'You can follow its progress in My account.';
  }
  done.hidden = false;
  done.focus();
});

// When the backend is live, posting needs a login (so every listing is tied to a verified phone).
if (configured()) {
  document.querySelector('[data-preview-only]').hidden = true;
  const session = getSession();
  if (!session) {
    document.querySelector('[data-login-first]').hidden = false;
    form.hidden = true;
    document.querySelector('[data-stepper]').hidden = true;
  } else {
    const phone = String(session.user.phone || '').replace(/\D/g, '').slice(-10);
    if (phone) { el('mobile').value = phone; el('mobile').readOnly = true; }
  }
}

restoreDraft();
syncConditional();
show(0, { initial: true });
