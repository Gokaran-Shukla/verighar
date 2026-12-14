# VeriGhar — Har ghar verified

Lucknow's verified-only property platform: rent, buy or sell with owners whose ID and property papers have been checked. This repository holds the **website and installable mobile web app** (a PWA: add it to the home screen on Android or iPhone and it opens like an app, even offline).

> Preview build: forms validate everything but nothing is sent to a server yet. All listings are sample data.

## What's in it

| Page | What it does |
| --- | --- |
| Home (`index.html`) | Search box (works without JavaScript), how verification works, featured verified homes |
| Search (`listings.html`) | Instant filters: rent/buy, locality, type, BHK, budget, "verified only", sorting. Filters live in the URL, so searches can be shared |
| Listing pages (`home-*.html`) | One pre-built page per listing: what was checked, facts, amenities, secure contact form, report button, save, share |
| Post property (`post.html`) | 4-step guided form with validation, auto-saved draft, document type/size checks, review screen |
| Saved (`saved.html`) | Shortlist kept on the device |
| How we verify, Safety & escrow | Badge meanings, scam warning signs, fraud report form, cyber-crime helpline |
| Privacy, Terms | Drafts for legal review (highlighted gaps to fill) |
| 404, Offline | Friendly fallbacks |

Hindi / English switch on every page, remembered on the device.

## Why it's robust

- **No dependencies at all.** No frameworks, CDNs or web fonts that can fail to load. Plain HTML, CSS and JavaScript modules.
- **Works without JavaScript.** Pages and every listing are pre-rendered at build time; JavaScript only adds filters, saving, dialogs and the posting flow.
- **Offline-ready.** A service worker caches the site; pages you've opened keep working without a connection.
- **Strict security.** Content-Security-Policy blocks inline scripts and third-party code; all data shown on a page is HTML-escaped; URL parameters are whitelisted and clamped.
- **Never crashes on bad input.** Storage access is wrapped (private browsing, full disk), every feature is isolated, and invalid listing data stops the build instead of breaking a page.
- **Accessible.** Labels on every field, keyboard focus styles, skip link, screen-reader error messages, 44 px touch targets, reduced-motion support.
- **Checked on every push.** CI builds the site, then `scripts/check.mjs` verifies every page (one H1, CSP present, no inline code, labelled controls, valid ARIA references, no broken links or anchors, icons and service worker complete), and 25 unit tests cover filters, validation, escaping and price formats.

## Run it locally

Needs Node 22 or newer. Database tests need PostgreSQL (`scripts/test-db.sh`).

```bash
npm start          # build into dist/ and serve at http://localhost:8080
npm run ci         # build + page checks + unit tests (what CI runs)
```

## Put it online (GitHub Pages)

1. Repo **Settings → Pages → Build and deployment → Source: GitHub Actions**.
2. Push to `main`. The *Deploy to GitHub Pages* workflow publishes it at `https://gokaran-shukla.github.io/verighar/`.
3. Custom domain (verighar.in): add a repository variable `CUSTOM_DOMAIN` = `verighar.in` (Settings → Secrets and variables → Actions → Variables), set the domain under Settings → Pages, and point the domain's DNS to GitHub Pages as GitHub's guide describes.

## Project layout

```
src/
  pages/        one file per page (meta comment on line 1: title, description, nav, script)
  templates/    listing page template
  partials/     shared head, header, footer, phone tab bar
  assets/css/   single stylesheet
  assets/js/    app.js (shared), lib/ (pure, tested logic), pages/ (per-page scripts)
  data/         listings.json (sample data, validated at build)
  sw.js, manifest.webmanifest
scripts/        build.mjs, check.mjs, serve.mjs
tests/          unit tests (node --test)
docs/           features, business model, roadmap
```

## Adding or editing listings

Edit `src/data/listings.json`. The build refuses listings with missing or inconsistent fields (for example a "Site Verified" badge without a visit date), so mistakes can't reach the live site.

## Backend (accounts, real listings, verification desk)

The `supabase/` folder holds the database: accounts, listings, private document storage, visit requests, fraud reports and an audit log, all protected by row-level security and tested on every push. Without backend settings the site runs in preview mode. Setup takes about 30 minutes — see [docs/BACKEND.md](docs/BACKEND.md).

## Next steps

See [docs/ROADMAP.md](docs/ROADMAP.md): backend API, real KYC (DigiLocker via a licensed partner), document checks, escrow, masked calling, and native app store releases.

---

© 2026 VeriGhar. All rights reserved.
