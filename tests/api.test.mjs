import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { setConfig, configured, sendOtp, verifyOtp, getSession, accessToken, select, insert, uploadDocument,
  friendlyError, toCardModel, isUuid, e164, clearSession } from '../src/assets/js/lib/api.js';

const URL_ = 'https://abc.supabase.co';
const KEY = 'anon-key-anon-key-anon-key-1234';
const UID = '11111111-1111-1111-1111-111111111111';

let calls;
let responder;
const mem = new Map();
const storage = {
  read: (k, f) => (mem.has(k) ? JSON.parse(mem.get(k)) : f),
  write: (k, v) => mem.set(k, JSON.stringify(v)),
  remove: (k) => mem.delete(k)
};

function reply(status, body) {
  return { ok: status >= 200 && status < 300, status, text: async () => (body === undefined ? '' : JSON.stringify(body)) };
}

beforeEach(() => {
  calls = [];
  mem.clear();
  responder = () => reply(200, []);
  setConfig({ url: URL_, key: KEY, storage, fetch: async (url, opts) => { calls.push({ url, opts }); return responder(url, opts); } });
});

const tokens = (expiresIn = 3600) => ({ access_token: 'acc', refresh_token: 'ref', expires_in: expiresIn, user: { id: UID, phone: '919876543210' } });

test('configured only with an https URL and a key', () => {
  assert.equal(configured(), true);
  setConfig({ url: 'http://insecure', key: KEY, storage, fetch: async () => reply(200) });
  assert.equal(configured(), false);
  setConfig({ url: '', key: '', storage, fetch: async () => reply(200) });
  assert.equal(configured(), false);
});

test('OTP is sent to the +91 number', async () => {
  await sendOtp('9876543210');
  assert.equal(calls[0].url, URL_ + '/auth/v1/otp');
  assert.equal(JSON.parse(calls[0].opts.body).phone, '+919876543210');
  assert.equal(calls[0].opts.headers.apikey, KEY);
  assert.equal(e164('98765 43210'), '+919876543210');
});

test('verifying the code stores a session', async () => {
  responder = () => reply(200, tokens());
  await verifyOtp('9876543210', '123456');
  assert.equal(getSession().user.id, UID);
  assert.equal(await accessToken(), 'acc');
});

test('nonsense codes are rejected before calling the server', async () => {
  await assert.rejects(verifyOtp('9876543210', 'ab'), /code/);
  assert.equal(calls.length, 0);
});

test('an expiring token is refreshed automatically', async () => {
  responder = () => reply(200, tokens(10));
  await verifyOtp('9876543210', '123456');
  responder = (url) => (url.includes('grant_type=refresh_token') ? reply(200, { ...tokens(), access_token: 'fresh' }) : reply(200, []));
  assert.equal(await accessToken(), 'fresh');
});

test('a rejected refresh logs the user out cleanly', async () => {
  responder = () => reply(200, tokens(10));
  await verifyOtp('9876543210', '123456');
  responder = () => reply(400, { error: 'invalid_grant' });
  await assert.rejects(accessToken(), /log in again/);
  assert.equal(getSession(), null);
});

test('a network drop during refresh keeps the session', async () => {
  responder = () => reply(200, tokens(10));
  await verifyOtp('9876543210', '123456');
  setConfig({ url: URL_, key: KEY, storage, fetch: async () => { throw new TypeError('offline'); } });
  await assert.rejects(accessToken(), /internet/);
  assert.ok(getSession());
});

test('logged-in requests carry the user token; public ones the anon key', async () => {
  await select('listings_public', 'select=*');
  assert.equal(calls[0].opts.headers.Authorization, `Bearer ${KEY}`);
  responder = () => reply(200, tokens());
  await verifyOtp('9876543210', '123456');
  responder = () => reply(201, undefined);
  await insert('visit_requests', { listing_id: UID, visit_date: '2026-12-20' }, { returning: false });
  const last = calls.at(-1);
  assert.equal(last.opts.headers.Authorization, 'Bearer acc');
  assert.equal(last.opts.headers.Prefer, 'return=minimal');
});

test('writes that need a login refuse when logged out', async () => {
  clearSession();
  await assert.rejects(insert('listings', {}), /log in/);
  assert.equal(calls.length, 0);
});

test('document paths are locked to user/listing/kind.ext', async () => {
  responder = () => reply(200, tokens());
  await verifyOtp('9876543210', '123456');
  const file = new Blob(['%PDF'], { type: 'application/pdf' });
  await assert.rejects(uploadDocument('../../etc/passwd', file), /Invalid/);
  responder = () => reply(200, { Key: 'ok' });
  await uploadDocument(`${UID}/${UID}/deed.pdf`, file);
  assert.ok(calls.at(-1).url.endsWith(`/storage/v1/object/documents/${UID}/${UID}/deed.pdf`));
});

test('server errors become plain-language messages', () => {
  assert.match(friendlyError(0).message, /internet/);
  assert.match(friendlyError(429, {}).message, /wait/);
  assert.match(friendlyError(403, { code: '42501' }).message, /permission/);
  assert.match(friendlyError(400, { code: 'P0001', message: 'Daily visit request limit reached' }).message, /Daily visit/);
  assert.match(friendlyError(500, {}).message, /trouble/);
});

test('timeouts and garbage responses do not crash', async () => {
  responder = () => ({ ok: false, status: 502, text: async () => '<html>Bad gateway</html>' });
  await assert.rejects(select('listings_public'), /trouble/);
});

test('database rows map to the card model', () => {
  const m = toCardModel({ id: UID, mode: 'rent', type: 'flat', bhk: 2, locality: 'Aliganj', price: '9500', size_sqft: 550,
    lister: 'owner', badge: 'owner', checks: { kyc: true, deed: true }, site_visit: null, created_at: '2026-12-14T10:00:00Z' });
  assert.equal(m.price, 9500);
  assert.equal(m.postedOn, '2026-12-14');
  assert.equal(m.checks.deed, true);
  assert.ok([1, 2, 3, 4].includes(m.tint));
  assert.ok(isUuid(m.id));
});
