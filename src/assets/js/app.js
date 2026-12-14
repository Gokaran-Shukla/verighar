// Shared behaviour for every page. Each feature is isolated in try/catch so one failure can't take down the others.

import { getLang, applyLang, setLang } from './lib/i18n.js';
import { toggleSaved, isSaved } from './lib/storage.js';
import { configured, getSession } from './lib/api.js';

document.documentElement.classList.add('has-js');

function safely(label, fn) {
  try {
    fn();
  } catch (err) {
    console.error(`[VeriGhar] ${label} failed`, err);
  }
}

// ---------- Toast ----------
let toastTimer;
export function toast(message) {
  const el = document.querySelector('[data-toast]');
  if (!el) return;
  el.textContent = message;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 3200);
}

// ---------- Embedded data ----------
/** Reads the JSON the build embedded in the page. Never fetches, so it works offline and can't time out. */
export function pageData() {
  const el = document.getElementById('vg-data');
  if (!el) return [];
  try {
    const data = JSON.parse(el.textContent);
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}

// ---------- Saved homes ----------
export function syncSaveButtons(root = document) {
  root.querySelectorAll('[data-save]').forEach((btn) => {
    const on = isSaved(btn.getAttribute('data-save'));
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    if (!btn.classList.contains('icon-btn')) btn.textContent = on ? 'Saved ✓' : 'Save';
  });
}

// ---------- Dialogs ----------
let lastFocus = null;
export function openDialog(id) {
  const dlg = document.getElementById(id);
  if (!dlg) return;
  lastFocus = document.activeElement;
  if (typeof dlg.showModal === 'function') {
    if (!dlg.open) dlg.showModal();
  } else {
    dlg.setAttribute('open', '');
  }
  const first = dlg.querySelector('input, select, textarea, button');
  if (first) first.focus();
}

export function closeDialog(dlg) {
  if (!dlg) return;
  if (typeof dlg.close === 'function') dlg.close();
  else dlg.removeAttribute('open');
  if (lastFocus && typeof lastFocus.focus === 'function') lastFocus.focus();
}

// ---------- Forms ----------
/** Plain object of a form's values; checkboxes become booleans. */
export function formValues(form) {
  const out = {};
  for (const el of form.elements) {
    if (!el.name || el.disabled) continue;
    if (el.type === 'checkbox') out[el.name] = el.checked;
    else if (el.type === 'radio') { if (el.checked) out[el.name] = el.value; else if (!(el.name in out)) out[el.name] = ''; }
    else if (el.type === 'file') out[el.name] = el.files && el.files[0] ? el.files[0] : null;
    else out[el.name] = el.value;
  }
  return out;
}

/** Shows messages next to fields, marks them invalid for screen readers, focuses the first problem. Returns true if no errors. */
export function showErrors(form, errors, scope = form) {
  scope.querySelectorAll('[aria-invalid="true"]').forEach((el) => el.removeAttribute('aria-invalid'));
  scope.querySelectorAll('.error-text').forEach((el) => { el.textContent = ''; });
  let first = null;
  for (const [name, message] of Object.entries(errors)) {
    const field = form.querySelector(`[name="${CSS.escape(name)}"]`);
    const msg = form.querySelector(`#${CSS.escape(name)}-error`);
    if (field) {
      field.setAttribute('aria-invalid', 'true');
      if (msg) {
        const ids = new Set((field.getAttribute('aria-describedby') || '').split(' ').filter(Boolean));
        ids.add(msg.id);
        field.setAttribute('aria-describedby', [...ids].join(' '));
      }
      if (!first) first = field;
    }
    if (msg) msg.textContent = message;
  }
  if (first) first.focus();
  return !first && Object.keys(errors).length === 0;
}

export function referenceId(prefix) {
  const rand = (globalThis.crypto && crypto.getRandomValues)
    ? Array.from(crypto.getRandomValues(new Uint8Array(4)), (b) => b.toString(16).padStart(2, '0')).join('')
    : Math.random().toString(16).slice(2, 10);
  return `${prefix}-${rand.toUpperCase()}`;
}

// ---------- Wire up ----------
safely('language', () => {
  if (getLang() === 'hi') applyLang('hi');
  document.querySelectorAll('[data-lang-toggle]').forEach((btn) => {
    btn.addEventListener('click', () => setLang(getLang() === 'hi' ? 'en' : 'hi'));
  });
});

safely('saved buttons', () => syncSaveButtons());

safely('account link', () => {
  const link = document.querySelector('[data-account-link]');
  if (!link || !configured()) return;
  if (getSession()) { link.textContent = 'My account'; link.href = 'account.html'; }
  else { link.textContent = 'Log in'; link.href = `login.html?next=${encodeURIComponent(location.pathname.split('/').pop() || 'index.html')}`; }
  link.hidden = false;
});

document.addEventListener('click', (event) => {
  const target = event.target instanceof Element ? event.target : null;
  if (!target) return;

  const saveBtn = target.closest('[data-save]');
  if (saveBtn) {
    event.preventDefault();
    safely('save', () => {
      const on = toggleSaved(saveBtn.getAttribute('data-save'));
      syncSaveButtons();
      toast(on ? 'Saved to your list' : 'Removed from saved');
      document.dispatchEvent(new CustomEvent('vg:saved-change'));
    });
    return;
  }

  const opener = target.closest('[data-open]');
  if (opener) {
    event.preventDefault();
    safely('dialog', () => openDialog(opener.getAttribute('data-open')));
    return;
  }

  const closer = target.closest('[data-close]');
  if (closer) {
    event.preventDefault();
    closeDialog(closer.closest('dialog'));
    return;
  }

  if (target.closest('[data-share]')) {
    event.preventDefault();
    safely('share', async () => {
      const data = { title: document.title, url: location.href };
      try {
        if (navigator.share) await navigator.share(data);
        else if (navigator.clipboard) { await navigator.clipboard.writeText(location.href); toast('Link copied'); }
        else toast('Copy the link from your address bar');
      } catch { /* user cancelled share */ }
    });
  }
});

// Clicking the dimmed backdrop closes a dialog.
document.querySelectorAll('dialog').forEach((dlg) => {
  dlg.addEventListener('click', (e) => { if (e.target === dlg) closeDialog(dlg); });
});

safely('service worker', () => {
  const secure = location.protocol === 'https:' || ['localhost', '127.0.0.1'].includes(location.hostname);
  if ('serviceWorker' in navigator && secure) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('sw.js').catch(() => { /* site works without it */ });
    });
  }
});
