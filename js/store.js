const FAV_KEY = 'hk-food-map-favorites-v1';
const SETTINGS_KEY = 'hk-food-map-settings-v1';

const DEFAULT_SETTINGS = { detail: 'balanced', labels: true, engine: 'auto', theme: 'paper' };

function readJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

export function loadFavorites() {
  const list = readJson(FAV_KEY, []);
  return Array.isArray(list) ? list.filter((item) => item && typeof item.name === 'string') : [];
}

export function saveFavorites(list) {
  localStorage.setItem(FAV_KEY, JSON.stringify(list));
}

export function loadSettings() {
  const saved = readJson(SETTINGS_KEY, {});
  return { ...DEFAULT_SETTINGS, ...saved };
}

export function saveSettings(settings) {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
}

export function newId() {
  if (window.crypto?.randomUUID) return window.crypto.randomUUID();
  return `p-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function clamp(value, lo, hi) {
  return Math.min(hi, Math.max(lo, value));
}
