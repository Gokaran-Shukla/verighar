// localStorage that never throws (private mode, full disk, blocked storage). Falls back to memory for the visit.

const memory = new Map();

function store() {
  try {
    const s = globalThis.localStorage;
    const k = '__vg_probe__';
    s.setItem(k, '1');
    s.removeItem(k);
    return s;
  } catch {
    return null;
  }
}

const backend = store();

export function readJSON(key, fallback) {
  try {
    const raw = backend ? backend.getItem(key) : memory.get(key);
    if (raw == null) return fallback;
    const value = JSON.parse(raw);
    return value ?? fallback;
  } catch {
    return fallback;
  }
}

export function writeJSON(key, value) {
  const raw = JSON.stringify(value);
  try {
    if (backend) backend.setItem(key, raw);
    else memory.set(key, raw);
    return true;
  } catch {
    memory.set(key, raw);
    return false;
  }
}

export function remove(key) {
  try {
    if (backend) backend.removeItem(key);
  } catch { /* ignore */ }
  memory.delete(key);
}

// ----- Saved homes -----
const SAVED_KEY = 'vg.saved.v1';

export function getSaved() {
  const list = readJSON(SAVED_KEY, []);
  return Array.isArray(list) ? list.filter((id) => typeof id === 'string' && /^[a-z0-9-]{1,40}$/.test(id)).slice(0, 200) : [];
}

export function isSaved(id) {
  return getSaved().includes(id);
}

/** Returns the new saved state for this id. */
export function toggleSaved(id) {
  const list = getSaved();
  const i = list.indexOf(id);
  if (i >= 0) list.splice(i, 1);
  else list.unshift(id);
  writeJSON(SAVED_KEY, list);
  return i < 0;
}
