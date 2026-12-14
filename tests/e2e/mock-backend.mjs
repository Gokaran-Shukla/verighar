// In-memory stand-in for the Supabase endpoints the site calls, for browser tests of the full flow.
// It mirrors the database rules that matter to the UI (who sees what); the real rules are tested in tests/db.
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';

const PORT = Number(process.argv[2] || 54321);
const OTP = '123456';
const users = new Map(); // phone -> profile
const listings = [];
const docs = [];
const files = new Map();
const visits = [];
const reports = [];

function profileFor(phone) {
  if (!users.has(phone)) users.set(phone, { id: randomUUID(), phone, full_name: null, role: phone.endsWith('03') ? 'verifier' : 'member', kyc: 'none' });
  return users.get(phone);
}
const byId = (id) => [...users.values()].find((u) => u.id === id);
const publicRow = (l) => {
  const { address, pincode, owner_id, rera_number, reject_reason, reviewed_by, status, ...rest } = l;
  return rest;
};

function send(res, status, body) {
  res.writeHead(status, {
    'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'apikey, authorization, content-type, prefer, x-upsert, cache-control',
    'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS'
  });
  res.end(body === undefined ? '' : JSON.stringify(body));
}

createServer(async (req, res) => {
  if (req.method === 'OPTIONS') return send(res, 204);
  const url = new URL(req.url, 'http://x');
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const raw = Buffer.concat(chunks);
  const json = () => { try { return JSON.parse(raw.toString() || 'null'); } catch { return null; } };
  const token = (req.headers.authorization || '').replace('Bearer ', '');
  const me = token.startsWith('tok-') ? byId(token.slice(4)) : null;
  const q = (k) => url.searchParams.get(k) || '';
  const eq = (k) => (q(k).startsWith('eq.') ? q(k).slice(3) : null);
  const p = url.pathname;

  // ---- auth
  if (p === '/auth/v1/otp') return send(res, 200, {});
  if (p === '/auth/v1/verify') {
    const b = json();
    if (b.token !== OTP) return send(res, 400, { error_code: 'otp_expired', msg: 'Token has expired or is invalid' });
    const u = profileFor(b.phone.replace('+', ''));
    return send(res, 200, { access_token: 'tok-' + u.id, refresh_token: 'r', expires_in: 3600, user: { id: u.id, phone: u.phone } });
  }
  if (p === '/auth/v1/logout') return send(res, 204);

  // ---- storage
  if (p.startsWith('/storage/v1/object/sign/documents/')) {
    if (!me || !['verifier', 'admin'].includes(me.role)) return send(res, 403, { error: 'Unauthorized' });
    return send(res, 200, { signedURL: `/object/sign/documents/${p.split('/documents/')[1]}?token=t` });
  }
  if (p.startsWith('/storage/v1/object/documents/')) {
    const path = p.split('/documents/')[1];
    if (!me || path.split('/')[0] !== me.id) return send(res, 403, { error: 'Unauthorized' });
    files.set(path, raw.length);
    return send(res, 200, { Key: path });
  }

  // ---- rest
  const table = p.replace('/rest/v1/', '');
  if (table === 'listings_public') {
    let rows = listings.filter((l) => l.status === 'live');
    if (eq('id')) rows = rows.filter((l) => l.id === eq('id'));
    if (q('id').startsWith('in.(')) { const ids = q('id').slice(4, -1).split(','); rows = rows.filter((l) => ids.includes(l.id)); }
    return send(res, 200, rows.map(publicRow));
  }
  if (!me && !(table === 'reports' && req.method === 'POST')) return send(res, 401, { code: 'PGRST301', message: 'JWT required' });

  if (table === 'profiles') {
    const target = byId(eq('id'));
    if (!target || (target.id !== me.id && !['verifier', 'admin'].includes(me.role))) return send(res, 200, []);
    if (req.method === 'PATCH') { target.full_name = json().full_name; return send(res, 200, [target]); }
    return send(res, 200, [target]);
  }
  if (table === 'listings') {
    if (req.method === 'POST') {
      const b = json();
      listings.push({ ...b, owner_id: me.id, status: 'pending', badge: 'basic', checks: {}, site_visit: null, created_at: new Date().toISOString() });
      return send(res, 201);
    }
    if (eq('status') === 'pending') {
      if (!['verifier', 'admin'].includes(me.role)) return send(res, 200, []);
      return send(res, 200, listings.filter((l) => l.status === 'pending').map((l) => {
        const o = byId(l.owner_id);
        return { ...l, owner: { full_name: o.full_name, phone: o.phone, kyc: o.kyc }, listing_documents: docs.filter((d) => d.listing_id === l.id) };
      }));
    }
    return send(res, 200, listings.filter((l) => l.owner_id === me.id));
  }
  if (table === 'listing_documents' && req.method === 'POST') {
    for (const d of [].concat(json())) {
      if (!files.has(d.storage_path)) return send(res, 400, { code: '23503', message: 'file missing' });
      docs.push(d);
    }
    return send(res, 201);
  }
  if (table === 'visit_requests') {
    if (req.method === 'POST') {
      const b = json();
      const l = listings.find((x) => x.id === b.listing_id && x.status === 'live' && x.owner_id !== me.id);
      if (!l) return send(res, 403, { code: '42501', message: 'new row violates row-level security policy' });
      visits.push({ ...b, id: randomUUID(), requester_id: me.id, status: 'sent', created_at: new Date().toISOString() });
      return send(res, 201);
    }
    const mine = visits.filter((v) => v.requester_id === me.id || listings.find((l) => l.id === v.listing_id)?.owner_id === me.id);
    if (req.method === 'PATCH') {
      const v = mine.find((x) => x.id === eq('id'));
      if (!v) return send(res, 200, []);
      v.status = json().status;
      return send(res, 200, [v]);
    }
    return send(res, 200, mine);
  }
  if (table === 'reports') {
    if (req.method === 'POST') { reports.push({ ...json(), id: randomUUID(), status: 'open', created_at: new Date().toISOString() }); return send(res, 201); }
    return send(res, 200, me && ['verifier', 'admin'].includes(me.role) ? reports.filter((r) => r.status !== 'closed') : []);
  }
  if (table === 'rpc/review_listing') {
    if (!['verifier', 'admin'].includes(me.role)) return send(res, 403, { code: '42501', message: 'Only VeriGhar staff can review listings' });
    const b = json();
    const l = listings.find((x) => x.id === b.p_listing);
    if (b.p_decision === 'approve') Object.assign(l, { status: 'live', badge: b.p_badge, checks: b.p_checks, site_visit: b.p_site_visit });
    else Object.assign(l, { status: 'rejected', reject_reason: b.p_reason });
    return send(res, 200, l);
  }
  if (table === 'rpc/visit_contact') {
    const v = visits.find((x) => x.id === json().p_request && x.status === 'accepted');
    if (!v) return send(res, 200, []);
    const l = listings.find((x) => x.id === v.listing_id);
    const other = byId(l.owner_id === me.id ? v.requester_id : l.owner_id);
    return send(res, 200, [{ name: other.full_name, phone: other.phone }]);
  }
  if (table === 'rpc/close_listing') {
    const l = listings.find((x) => x.id === json().p_listing && x.owner_id === me.id);
    if (l) l.status = 'closed';
    return send(res, 204);
  }
  if (table === 'rpc/set_report_status') {
    const r = reports.find((x) => x.id === json().p_report);
    if (r) r.status = json().p_status;
    return send(res, 204);
  }
  return send(res, 404, { message: 'not mocked: ' + p });
}).listen(PORT, () => console.log(`mock backend on ${PORT}`));
