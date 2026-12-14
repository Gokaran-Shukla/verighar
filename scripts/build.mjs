// Builds the static site from src/ into dist/. No dependencies: plain Node 18+.
//   SITE_URL   public address used in canonical links and the sitemap (default https://verighar.in/)
//   BASE_PATH  path the site is served under, used only by 404.html (default /; GitHub Pages project sites use /verighar/)

import { readFile, writeFile, mkdir, rm, readdir, copyFile, stat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { listingCardHTML, listingDetailHTML, checklistHTML, headline, esc } from '../src/assets/js/lib/render.js';
import { priceText } from '../src/assets/js/lib/format.js';
import { MODES, TYPES } from '../src/assets/js/lib/filters.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(ROOT, 'src');
const DIST = path.join(ROOT, 'dist');

const withSlash = (s) => (s.endsWith('/') ? s : s + '/');
const SITE_URL = withSlash(process.env.SITE_URL || 'https://verighar.in/');
const BASE_PATH = withSlash(process.env.BASE_PATH || '/');
// Backend (optional). Without these the site runs in preview mode: everything works, nothing is sent.
const API_URL = (process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
const API_KEY = (process.env.SUPABASE_ANON_KEY || '').trim();

function fail(msg) {
  console.error(`\n✗ Build failed: ${msg}\n`);
  process.exit(1);
}

// ---------- Data validation: a bad listing stops the build instead of breaking a page ----------
function validateListings(list) {
  if (!Array.isArray(list) || list.length === 0) fail('src/data/listings.json must be a non-empty array.');
  const ids = new Set();
  list.forEach((l, i) => {
    const where = `listing #${i + 1} (${l && l.id})`;
    if (!l || typeof l !== 'object') fail(`${where} is not an object.`);
    if (!/^[a-z0-9-]{1,40}$/.test(l.id || '')) fail(`${where}: id must be lowercase letters, digits and dashes.`);
    if (ids.has(l.id)) fail(`${where}: duplicate id.`);
    ids.add(l.id);
    if (!MODES.includes(l.mode)) fail(`${where}: mode must be one of ${MODES.join(', ')}.`);
    if (!TYPES.includes(l.type)) fail(`${where}: type must be one of ${TYPES.join(', ')}.`);
    if (!Number.isFinite(l.price) || l.price <= 0) fail(`${where}: price must be a positive number.`);
    if (!['site', 'owner', 'basic'].includes(l.badge)) fail(`${where}: badge must be site, owner or basic.`);
    if (!['owner', 'agent'].includes(l.lister)) fail(`${where}: lister must be owner or agent.`);
    if (typeof l.locality !== 'string' || !l.locality.trim()) fail(`${where}: locality is required.`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(l.postedOn || '')) fail(`${where}: postedOn must be YYYY-MM-DD.`);
    if (!l.checks || typeof l.checks !== 'object') fail(`${where}: checks object is required.`);
    if (l.badge === 'site' && !l.checks.visit) fail(`${where}: a Site Verified listing needs checks.visit.`);
    if (l.badge !== 'basic' && !(l.checks.kyc && l.checks.deed)) fail(`${where}: Verified badges need checks.kyc and checks.deed.`);
  });
}

async function copyDir(from, to) {
  await mkdir(to, { recursive: true });
  for (const entry of await readdir(from, { withFileTypes: true })) {
    const a = path.join(from, entry.name);
    const b = path.join(to, entry.name);
    if (entry.isDirectory()) await copyDir(a, b);
    else await copyFile(a, b);
  }
}

async function listFiles(dir, base = dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await listFiles(p, base)));
    else out.push(path.relative(base, p).split(path.sep).join('/'));
  }
  return out.sort();
}

const META_RE = /^<!--\s*meta\s*(\{[\s\S]*?\})\s*-->\s*\n?/;

function parseMeta(source, file) {
  const m = META_RE.exec(source);
  if (!m) fail(`${file} must start with a <!-- meta {...} --> comment.`);
  try {
    return { meta: JSON.parse(m[1]), body: source.slice(m[0].length) };
  } catch (e) {
    fail(`${file}: meta comment is not valid JSON (${e.message}).`);
  }
}

function markCurrent(html, nav) {
  if (!nav) return html;
  return html.split(`data-nav="${nav}"`).join(`data-nav="${nav}" aria-current="page"`);
}

function fillAll(text, values) {
  return text.replace(/\{\{([A-Z_]+)\}\}/g, (whole, key) => (key in values ? values[key] : whole));
}

function backendSettings() {
  if (!API_URL && !API_KEY) return { CONNECT: '', API_META: '' };
  if (!/^(https:\/\/[a-z0-9.-]+|http:\/\/(localhost|127\.0\.0\.1)(:\d{2,5})?)$/i.test(API_URL)) fail('SUPABASE_URL must look like https://xxxx.supabase.co');
  if (!/^[A-Za-z0-9._-]{20,}$/.test(API_KEY)) fail('SUPABASE_ANON_KEY is missing or malformed (use the public anon/publishable key, never the service key).');
  if (/service_role|sb_secret_/.test(API_KEY) || (API_KEY.split('.').length === 3 && /service_role/.test(Buffer.from(API_KEY.split('.')[1], 'base64').toString()))) {
    fail('That is the SECRET service key. Use the public anon/publishable key instead.');
  }
  return {
    CONNECT: ' ' + API_URL,
    API_META: `\n  <meta name="vg-api" content="${esc(API_URL)}">\n  <meta name="vg-anon" content="${esc(API_KEY)}">`
  };
}

async function main() {
  const listings = JSON.parse(await readFile(path.join(SRC, 'data/listings.json'), 'utf8'));
  validateListings(listings);

  const partial = async (n) => readFile(path.join(SRC, 'partials', n), 'utf8');
  const [head, header, footer, bottomnav, dialogs] = await Promise.all(['head.html', 'header.html', 'footer.html', 'bottomnav.html', 'listing-dialogs.html'].map(partial));
  const backend = backendSettings();

  await rm(DIST, { recursive: true, force: true });
  await mkdir(DIST, { recursive: true });

  const dataScript = `<script type="application/json" id="vg-data">${JSON.stringify(listings).replace(/</g, '\\u003c')}</script>`;
  const verified = listings.filter((l) => l.badge !== 'basic');
  const featured = verified.filter((l) => l.mode === 'rent').slice(0, 3);
  const heroListing = listings.find((l) => l.badge === 'site' && l.mode === 'rent') || listings[0];

  const shared = {
    FEATURED: featured.map((l) => listingCardHTML(l)).join('\n'),
    ALL_LISTINGS: listings.map((l) => listingCardHTML(l)).join('\n'),
    COUNT: String(listings.length),
    DIALOGS: dialogs,
    HERO_CARD: `${listingCardHTML(heroListing)}
      <div class="card card-pad hero-checks"><h2>What we checked for this home</h2>${checklistHTML(heroListing)}</div>`
  };

  const pages = [];

  function renderPage(source, file, outName, extra = {}) {
    const { meta, body } = parseMeta(source, file);
    const title = fillAll(meta.title || 'VeriGhar', extra);
    const description = fillAll(meta.description || '', extra);
    const canonical = outName === 'index.html' ? SITE_URL : SITE_URL + outName;
    let headHtml = fillAll(head, { TITLE: esc(title), DESCRIPTION: esc(description), ...backend });
    headHtml += `\n  <link rel="canonical" href="${esc(canonical)}">`;
    if (meta.noindex) headHtml += '\n  <meta name="robots" content="noindex">';
    if (outName === '404.html') headHtml = `<base href="${esc(BASE_PATH)}">\n  ` + headHtml;
    const scripts = ['<script type="module" src="assets/js/app.js"></script>'];
    if (meta.script) scripts.push(`<script type="module" src="assets/js/pages/${meta.script}.js"></script>`);
    const html = `<!doctype html>
<html lang="en">
<head>
  ${headHtml}
</head>
<body>
${markCurrent(header, meta.nav)}
<main id="main" tabindex="-1">
${fillAll(body, { ...shared, ...extra })}
</main>
${footer}
${markCurrent(bottomnav, meta.nav)}
${meta.data ? dataScript : ''}
${scripts.join('\n')}
</body>
</html>
`;
    const leftover = /\{\{[A-Z_]+\}\}/.exec(html);
    if (leftover) fail(`${file}: unfilled placeholder ${leftover[0]}.`);
    pages.push({ outName, indexable: !meta.noindex });
    return html;
  }

  // Static pages
  for (const name of (await readdir(path.join(SRC, 'pages'))).filter((n) => n.endsWith('.html')).sort()) {
    const source = await readFile(path.join(SRC, 'pages', name), 'utf8');
    await writeFile(path.join(DIST, name), renderPage(source, `src/pages/${name}`, name));
  }

  // One pre-rendered page per listing: works without JavaScript and can be found by search engines.
  const template = await readFile(path.join(SRC, 'templates/home.html'), 'utf8');
  for (const l of listings) {
    const outName = `home-${l.id}.html`;
    const extra = {
      L_TITLE: `${headline(l)} in ${l.locality}, Lucknow — ${priceText(l.price, l.mode)}`,
      L_DESC: `${headline(l)} ${l.mode === 'rent' ? 'for rent' : 'for sale'} in ${l.locality}, Lucknow. ${String(l.description || '').slice(0, 120)}`,
      DETAIL: listingDetailHTML(l)
    };
    await writeFile(path.join(DIST, outName), renderPage(template, 'src/templates/home.html', outName, extra));
  }

  // Static files
  await copyDir(path.join(SRC, 'assets'), path.join(DIST, 'assets'));
  await copyDir(path.join(SRC, 'data'), path.join(DIST, 'data'));
  await copyFile(path.join(SRC, 'manifest.webmanifest'), path.join(DIST, 'manifest.webmanifest'));
  await writeFile(path.join(DIST, '.nojekyll'), '');
  if (process.env.CNAME) await writeFile(path.join(DIST, 'CNAME'), process.env.CNAME.trim() + '\n');

  const today = new Date().toISOString().slice(0, 10);
  const urls = pages.filter((p) => p.indexable).map((p) => (p.outName === 'index.html' ? SITE_URL : SITE_URL + p.outName));
  await writeFile(path.join(DIST, 'sitemap.xml'),
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((u) => `  <url><loc>${esc(u)}</loc><lastmod>${today}</lastmod></url>`).join('\n')}\n</urlset>\n`);
  await writeFile(path.join(DIST, 'robots.txt'), `User-agent: *\nAllow: /\nSitemap: ${SITE_URL}sitemap.xml\n`);

  // Service worker: version = hash of every file, so any change ships a fresh cache.
  const files = (await listFiles(DIST)).filter((f) => !['sw.js', '.nojekyll', 'CNAME', '404.html'].includes(f));
  const hash = createHash('sha256');
  for (const f of files) hash.update(f).update(await readFile(path.join(DIST, f)));
  const version = hash.digest('hex').slice(0, 12);
  const precache = files.filter((f) => !f.startsWith('data/'));
  const sw = (await readFile(path.join(SRC, 'sw.js'), 'utf8'))
    .replace('__VERSION__', version)
    .replace('__PRECACHE__', JSON.stringify(precache, null, 2));
  await writeFile(path.join(DIST, 'sw.js'), sw);

  let bytes = 0;
  for (const f of await listFiles(DIST)) bytes += (await stat(path.join(DIST, f))).size;
  console.log(backend.CONNECT ? `✓ Backend connected: ${API_URL}` : '• No backend settings: building in preview mode');
  console.log(`✓ Built ${pages.length} pages (${listings.length} listings) into dist/ — ${(bytes / 1024).toFixed(0)} KB, cache ${version}`);
}

main().catch((err) => fail(err.stack || String(err)));
