import { pageData, syncSaveButtons } from '../app.js';
import { getSaved } from '../lib/storage.js';
import { listingCardHTML } from '../lib/render.js';

const all = pageData();
const byId = new Map(all.map((l) => [l.id, l]));
const listEl = document.querySelector('[data-saved-list]');
const emptyEl = document.querySelector('[data-saved-empty]');

function render() {
  const items = getSaved().map((id) => byId.get(id)).filter(Boolean);
  listEl.innerHTML = items.map((l) => listingCardHTML(l, { saved: true })).join('');
  emptyEl.hidden = items.length > 0;
  syncSaveButtons(listEl);
}

document.addEventListener('vg:saved-change', render);
render();
