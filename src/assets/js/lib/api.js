// Small, dependency-free client for the VeriGhar backend (Supabase: Auth, REST and Storage over HTTPS).
// When the site is built without backend settings, configured() is false and pages fall back to preview mode.

import { readJSON, writeJSON, remove } from './storage.js';

const SESSION_KEY = 'vg.session.v1';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const isUuid = (v) => UUID_RE.test(String(v || ''));

function meta(name) {
  if (typeof document === 'undefined') return '';
  const el = document.querySelector(`meta[name="${name}"]`);
  return el ? el.content.trim() : '';
}

let config = null;
/** Tests (and Node) can inject settings; in the browser they come from <meta> tags the build writes. */
export function setConfig(c) { config = c; }
function cfg() {
  if (!config) config = { url: meta('vg-api').replace(/\/+$/, ''), key: meta('vg-anon'), fetch: globalThis.fetch?.bind(globalThis), storage: null };
  return config;
}

export function configured() {
  const c = cfg();
  // https only; plain http is allowed for localhost so the app can be tested on a developer machine.
  return /^(https:\/\/[a-z0-9.-]+|http:\/\/(localhost|127\.0\.0\.1)(:\d{2,5})?)$/i.test(c.url) && c.key.length > 20;
}

export class ApiError extends Error {
  constructor(message, { status = 0, code = '' } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

/** Turns server errors into sentences a user can act on. */
export function friendlyError(status, body) {
  const code = body && (body.code || body.error_code || body.error);
  const msg = body && (body.message || body.msg || body.error_description || '');
  if (status === 0) return new ApiError('No internet connection. Check your network and try again.', { status, code: 'network' });
  if (code === 'otp_expired' || /expired|invalid.*(otp|token)/i.test(msg)) return new ApiError('That code is wrong or has expired. Request a new one.', { status, code: 'otp' });
  if (status === 429 || code === 'over_sms_send_rate_limit') return new ApiError('Too many attempts. Please wait a minute and try again.', { status, code: 'rate' });
  if (status === 401 || code === 'PGRST301') return new ApiError('Please log in again.', { status, code: 'auth' });
  if (code === '42501' || status === 403) return new ApiError("You don't have permission to do that.", { status, code: '42501' });
  if (code === '23514' || code === '22023') return new ApiError('Some details are outside the allowed range. Please check and try again.', { status, code });
  if (code === '23505') return new ApiError('This has already been submitted.', { status, code });
  if (code === 'P0001' && msg) return new ApiError(msg, { status, code });
  if (status >= 500) return new ApiError('VeriGhar is having trouble right now. Please try again in a few minutes.', { status, code: 'server' });
  return new ApiError('Something went wrong. Please try again.', { status, code: code || 'unknown' });
}

async function http(path, { method = 'GET', body, headers = {}, token, timeout = 15000, raw = false } = {}) {
  const c = cfg();
  if (!configured()) throw new ApiError('VeriGhar is not connected yet.', { code: 'not_configured' });
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), timeout) : null;
  const h = { apikey: c.key, Authorization: `Bearer ${token || c.key}`, ...headers };
  const isBlob = typeof Blob !== 'undefined' && body instanceof Blob;
  if (body !== undefined && !isBlob && !h['Content-Type']) h['Content-Type'] = 'application/json';
  let res;
  try {
    res = await c.fetch(c.url + path, {
      method, headers: h, signal: ctrl ? ctrl.signal : undefined,
      body: body === undefined ? undefined : (isBlob ? body : JSON.stringify(body))
    });
  } catch {
    throw friendlyError(0);
  } finally {
    if (timer) clearTimeout(timer);
  }
  const text = await res.text();
  let data = null;
  if (text) { try { data = JSON.parse(text); } catch { data = raw ? text : null; } }
  if (!res.ok) throw friendlyError(res.status, data);
  return data;
}

// ---------------------------------------------------------------- session
function store() { return cfg().storage || { read: readJSON, write: writeJSON, remove }; }

export function getSession() {
  const s = store().read(SESSION_KEY, null);
  if (!s || typeof s.access_token !== 'string' || !s.user || !isUuid(s.user.id)) return null;
  return s;
}

function saveSession(data) {
  if (!data || !data.access_token) throw new ApiError('Login failed. Please try again.', { code: 'auth' });
  const s = {
    access_token: data.access_token,
    refresh_token: data.refresh_token,
    expires_at: Math.floor(Date.now() / 1000) + Number(data.expires_in || 3600),
    user: { id: data.user?.id, phone: data.user?.phone || '' }
  };
  store().write(SESSION_KEY, s);
  return s;
}

export function clearSession() { store().remove(SESSION_KEY); }

/** Returns a valid access token, refreshing it if it is about to expire. Null when logged out. */
export async function accessToken() {
  const s = getSession();
  if (!s) return null;
  if (s.expires_at - 60 > Date.now() / 1000) return s.access_token;
  try {
    const data = await http('/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: { refresh_token: s.refresh_token } });
    return saveSession(data).access_token;
  } catch (err) {
    if (err.code !== 'network') clearSession();
    throw err.code === 'network' ? err : new ApiError('Your login has expired. Please log in again.', { code: 'auth' });
  }
}

export function e164(mobile10) { return '+91' + String(mobile10).replace(/\D/g, '').slice(-10); }

export async function sendOtp(mobile10) {
  await http('/auth/v1/otp', { method: 'POST', body: { phone: e164(mobile10), create_user: true } });
}

export async function verifyOtp(mobile10, code) {
  const token = String(code || '').replace(/\D/g, '');
  if (token.length < 4 || token.length > 8) throw new ApiError('Enter the code from the SMS.', { code: 'otp' });
  const data = await http('/auth/v1/verify', { method: 'POST', body: { type: 'sms', phone: e164(mobile10), token } });
  return saveSession(data);
}

export async function signOut() {
  const s = getSession();
  clearSession();
  if (s) { try { await http('/auth/v1/logout', { method: 'POST', token: s.access_token }); } catch { /* already logged out locally */ } }
}

// ---------------------------------------------------------------- data
async function authed(path, opts = {}) {
  const token = await accessToken();
  if (!token && opts.requireLogin !== false) throw new ApiError('Please log in first.', { code: 'auth' });
  return http(path, { ...opts, token: token || undefined });
}

/** select('listings_public', 'select=*&mode=eq.rent') */
export function select(table, query = 'select=*', { requireLogin = false } = {}) {
  return authed(`/rest/v1/${encodeURIComponent(table)}?${query}`, { requireLogin });
}

export function insert(table, row, { requireLogin = true, returning = true } = {}) {
  return authed(`/rest/v1/${encodeURIComponent(table)}`, {
    method: 'POST', body: row, requireLogin,
    headers: { Prefer: returning ? 'return=representation' : 'return=minimal' }
  });
}

export function update(table, filter, patch) {
  return authed(`/rest/v1/${encodeURIComponent(table)}?${filter}`, { method: 'PATCH', body: patch, headers: { Prefer: 'return=representation' } });
}

export function rpc(fn, args = {}) {
  return authed(`/rest/v1/rpc/${encodeURIComponent(fn)}`, { method: 'POST', body: args });
}

const SAFE_PATH = /^[0-9a-f-]{36}\/[0-9a-f-]{36}\/[a-z_]+\.(pdf|jpg|png)$/;

export async function uploadDocument(path, file) {
  if (!SAFE_PATH.test(path)) throw new ApiError('Invalid document path.', { code: 'path' });
  return authed(`/storage/v1/object/documents/${path}`, {
    method: 'POST', body: file, timeout: 120000,
    headers: { 'Content-Type': file.type || 'application/octet-stream', 'x-upsert': 'true', 'Cache-Control': '3600' }
  });
}

/** Short-lived link (5 minutes) for staff to open a private document. */
export async function documentLink(path) {
  if (!SAFE_PATH.test(path)) throw new ApiError('Invalid document path.', { code: 'path' });
  const data = await authed(`/storage/v1/object/sign/documents/${path}`, { method: 'POST', body: { expiresIn: 300 } });
  const signed = data && (data.signedURL || data.signedUrl);
  if (!signed) throw new ApiError('Could not open the document.', { code: 'sign' });
  return cfg().url + '/storage/v1' + signed;
}

// ---------------------------------------------------------------- mapping
/** Converts a listings_public row into the shape the card and detail renderers use. */
export function toCardModel(row) {
  const hash = [...String(row.id)].reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) >>> 0, 7);
  const checks = row.checks && typeof row.checks === 'object' ? row.checks : {};
  return {
    id: row.id,
    mode: row.mode,
    type: row.type,
    bhk: row.bhk || 0,
    locality: row.locality,
    area: row.area || '',
    price: Number(row.price),
    deposit: row.deposit ? Number(row.deposit) : null,
    sizeSqft: row.size_sqft,
    furnishing: row.furnishing || '',
    description: row.description || '',
    lister: row.lister,
    badge: row.badge,
    tenants: '',
    postedOn: String(row.created_at || '').slice(0, 10),
    checks: { kyc: !!checks.kyc, deed: !!checks.deed, tax: !!checks.tax, photos: !!checks.photos, visit: row.site_visit || null },
    amenities: [],
    tint: (hash % 4) + 1
  };
}
