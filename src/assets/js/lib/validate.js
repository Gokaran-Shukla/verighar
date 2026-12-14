// Input validation shared by every form. Returns error messages (strings) or '' when valid.

export function normalizeMobile(value) {
  let s = String(value ?? '').replace(/[\s\-().]/g, '');
  if (s.startsWith('+91')) s = s.slice(3);
  else if (s.length === 12 && s.startsWith('91')) s = s.slice(2);
  else if (s.length === 11 && s.startsWith('0')) s = s.slice(1);
  return s;
}

export function checkMobile(value) {
  const s = normalizeMobile(value);
  if (!s) return 'Enter your mobile number.';
  if (!/^[6-9]\d{9}$/.test(s)) return 'Enter a valid 10-digit Indian mobile number.';
  return '';
}

export function checkName(value) {
  const s = String(value ?? '').trim();
  if (!s) return 'Enter your name.';
  if (s.length < 2) return 'Name is too short.';
  if (s.length > 60) return 'Name is too long (60 characters max).';
  if (!/^[\p{L}\p{M} .'-]+$/u.test(s)) return 'Use letters only (Hindi or English).';
  return '';
}

export function checkRequired(value, label) {
  return String(value ?? '').trim() ? '' : `Enter ${label}.`;
}

export function checkChoice(value, options, label) {
  return options.includes(value) ? '' : `Choose ${label}.`;
}

export function checkInt(value, { min, max, label }) {
  const raw = String(value ?? '').replace(/[,\s]/g, '');
  if (!raw) return `Enter ${label}.`;
  if (!/^\d+$/.test(raw)) return `${label[0].toUpperCase() + label.slice(1)} must be a whole number.`;
  const n = Number(raw);
  if (n < min) return `${label[0].toUpperCase() + label.slice(1)} looks too low.`;
  if (n > max) return `${label[0].toUpperCase() + label.slice(1)} looks too high.`;
  return '';
}

/** Lucknow-area PIN codes start with 22 (226xxx city, 227xxx outskirts). */
export function checkPincode(value) {
  const s = String(value ?? '').trim();
  if (!s) return 'Enter the PIN code.';
  if (!/^\d{6}$/.test(s)) return 'PIN code must be 6 digits.';
  if (!s.startsWith('22')) return 'VeriGhar currently covers Lucknow only (PIN codes starting 22).';
  return '';
}

/** UP RERA agent numbers start with "UPRERA". We check the shape here; the real check happens against the RERA portal. */
export function checkRera(value) {
  const s = String(value ?? '').trim().toUpperCase();
  if (!s) return 'Agents must enter their UP RERA registration number.';
  if (!/^UPRERA[A-Z0-9]{4,24}$/.test(s)) return 'This does not look like a UP RERA number (it starts with UPRERA).';
  return '';
}

export const DOC_TYPES = ['application/pdf', 'image/jpeg', 'image/png'];
export const MAX_DOC_BYTES = 10 * 1024 * 1024;

export function checkFile(file, { required = true } = {}) {
  if (!file) return required ? 'Attach this document.' : '';
  if (!DOC_TYPES.includes(file.type)) return 'Use a PDF, JPG or PNG file.';
  if (file.size > MAX_DOC_BYTES) return 'File is larger than 10 MB.';
  if (file.size === 0) return 'This file is empty.';
  return '';
}

/** Validates one step of the post-property form. `d` is a plain object of field values. */
export function validatePostStep(step, d) {
  const e = {};
  const set = (k, msg) => { if (msg) e[k] = msg; };
  if (step === 'you') {
    set('name', checkName(d.name));
    set('mobile', checkMobile(d.mobile));
    set('role', checkChoice(d.role, ['owner', 'agent'], 'whether you are the owner or an agent'));
    if (d.role === 'agent') set('rera', checkRera(d.rera));
  }
  if (step === 'property') {
    set('mode', checkChoice(d.mode, ['rent', 'sale'], 'rent or sale'));
    set('type', checkChoice(d.type, ['flat', 'house', 'plot', 'pg', 'shop'], 'a property type'));
    set('locality', checkRequired(d.locality, 'the locality'));
    set('address', checkRequired(d.address, 'the address'));
    set('pincode', checkPincode(d.pincode));
    if (d.type !== 'plot' && d.type !== 'shop') set('bhk', checkInt(d.bhk, { min: 1, max: 10, label: 'number of bedrooms' }));
    set('size', checkInt(d.size, { min: 50, max: 100000, label: 'size' }));
    const priceRange = d.mode === 'rent' ? { min: 1000, max: 1000000 } : { min: 100000, max: 1000000000 };
    set('price', checkInt(d.price, { ...priceRange, label: 'price' }));
  }
  if (step === 'consent') {
    if (!d.consentTrue) e.consentTrue = 'Please confirm the details are true.';
    if (!d.consentData) e.consentData = 'Please agree to the verification check.';
  }
  return e;
}
