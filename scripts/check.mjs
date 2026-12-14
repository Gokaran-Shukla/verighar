// Quality gate run in CI after the build. Fails if any page breaks a rule that keeps the site robust.
import { readFile, readdir, access } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DIST = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist');
const problems = [];
const report = (file, msg) => problems.push(`${file}: ${msg}`);

const exists = (p) => access(p).then(() => true, () => false);
const attr = (tag, name) => {
  const m = new RegExp(`\\s${name}\\s*=\\s*"([^"]*)"`, 'i').exec(tag);
  return m ? m[1] : null;
};

const pages = (await readdir(DIST)).filter((f) => f.endsWith('.html')).sort();
if (pages.length === 0) {
  console.error('No pages in dist/. Run npm run build first.');
  process.exit(1);
}
const idsByPage = new Map();

for (const file of pages) {
  const html = await readFile(path.join(DIST, file), 'utf8');
  const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
  idsByPage.set(file, new Set(ids));

  if (!/^<!doctype html>/i.test(html)) report(file, 'missing <!doctype html>');
  if (!/<html lang="[a-z-]+"/.test(html)) report(file, 'missing lang on <html>');
  const title = /<title>([^<]*)<\/title>/.exec(html);
  if (!title || !title[1].trim()) report(file, 'empty <title>');
  if (!/<meta name="description" content="[^"]{20,}"/.test(html)) report(file, 'meta description missing or too short');
  if (!/<meta name="viewport"/.test(html)) report(file, 'missing viewport meta');
  if (!/http-equiv="Content-Security-Policy"/.test(html)) report(file, 'missing Content-Security-Policy');
  const h1s = (html.match(/<h1[\s>]/g) || []).length;
  if (h1s !== 1) report(file, `expected exactly one <h1>, found ${h1s}`);
  if (/\sstyle\s*=/.test(html)) report(file, 'inline style attribute (blocked by the CSP)');
  if (/\son[a-z]+\s*=/.test(html)) report(file, 'inline event handler (blocked by the CSP)');
  for (const m of html.matchAll(/<script\b[^>]*>/g)) {
    const tag = m[0];
    if (!attr(tag, 'src') && attr(tag, 'type') !== 'application/json') report(file, 'inline <script> (blocked by the CSP)');
  }
  if (/\{\{[A-Z_]+\}\}/.test(html)) report(file, 'unfilled template placeholder');

  const dupes = ids.filter((id, i) => ids.indexOf(id) !== i);
  if (dupes.length) report(file, `duplicate ids: ${[...new Set(dupes)].join(', ')}`);

  // Every form control needs an accessible name.
  for (const m of html.matchAll(/<(input|select|textarea)\b[^>]*>/g)) {
    const tag = m[0];
    const type = attr(tag, 'type');
    if (type === 'hidden' || type === 'submit') continue;
    const id = attr(tag, 'id');
    const before = html.slice(Math.max(0, m.index - 400), m.index);
    const wrapped = before.lastIndexOf('<label') > before.lastIndexOf('</label>');
    const labelled = (id && html.includes(`for="${id}"`)) || wrapped || attr(tag, 'aria-label');
    if (!labelled) report(file, `form control without a label: ${tag.slice(0, 80)}`);
  }

  // aria references must point at real elements.
  for (const m of html.matchAll(/aria-(?:labelledby|describedby)="([^"]+)"/g)) {
    for (const ref of m[1].split(/\s+/)) if (!ids.includes(ref)) report(file, `aria reference to missing id "${ref}"`);
  }

  // Icon-only buttons need a label.
  for (const m of html.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)) {
    const text = m[2].replace(/<svg[\s\S]*?<\/svg>/g, '').replace(/<[^>]+>/g, '').trim();
    if (!text && !/aria-label="/.test(m[1])) report(file, 'button with no text and no aria-label');
  }
}

// Internal links and assets must resolve.
for (const file of pages) {
  const html = await readFile(path.join(DIST, file), 'utf8');
  for (const m of html.matchAll(/\s(href|src)="([^"]+)"/g)) {
    const raw = m[2].replace(/&amp;/g, '&');
    if (/^(https?:|mailto:|tel:|data:)/.test(raw)) continue;
    if (file === '404.html' && raw === '/') continue;
    const [pathPart, hash] = raw.split('#');
    const target = pathPart.split('?')[0];
    if (!target) {
      if (hash && !idsByPage.get(file).has(hash)) report(file, `link to missing anchor #${hash}`);
      continue;
    }
    if (target.startsWith('/')) continue; // only the 404 <base> uses absolute paths
    if (!(await exists(path.join(DIST, target)))) { report(file, `broken link: ${raw}`); continue; }
    if (hash && target.endsWith('.html') && !idsByPage.get(target)?.has(hash)) report(file, `link to missing anchor ${raw}`);
  }
}

// Manifest icons and service worker.
const manifest = JSON.parse(await readFile(path.join(DIST, 'manifest.webmanifest'), 'utf8'));
for (const icon of manifest.icons) if (!(await exists(path.join(DIST, icon.src)))) report('manifest.webmanifest', `missing icon ${icon.src}`);
const sw = await readFile(path.join(DIST, 'sw.js'), 'utf8');
if (sw.includes('__VERSION__') || sw.includes('__PRECACHE__')) report('sw.js', 'build did not stamp version/precache list');
const precache = JSON.parse(/const PRECACHE = (\[[\s\S]*?\]);/.exec(sw)[1]);
for (const f of precache) if (!(await exists(path.join(DIST, f)))) report('sw.js', `precache file missing: ${f}`);
if (!precache.includes('offline.html')) report('sw.js', 'offline.html must be precached');

if (problems.length) {
  console.error(`✗ ${problems.length} problem(s):\n` + problems.map((p) => '  - ' + p).join('\n'));
  process.exit(1);
}
console.log(`✓ ${pages.length} pages passed: structure, CSP, accessibility labels, links, anchors, icons, service worker.`);
