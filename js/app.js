import { APP } from './config.js';
import {
  applyTranslations,
  cuisineLabel,
  getLanguage,
  guessLanguage,
  priceLabel,
  setLanguage,
  t,
} from './i18n.js';
import { loadFavorites, loadSettings, newId, saveFavorites, saveSettings } from './store.js';
import { FoodMap3D } from './map3d.js';

const $ = (sel) => document.querySelector(sel);

const state = {
  favorites: loadFavorites(),
  settings: loadSettings(),
  filters: { q: '', cuisine: '', rating: 0, price: '' },
  editingId: null,
  pendingPick: null,
  pickMode: false,
  pickKind: null,
  selectedId: null,
  confirm: null,
  ratingDraft: 0,
  map: null,
  search: {
    query: '',
    items: [],
    hidden: 0, // results found but outside Hong Kong
    status: 'idle', // idle | loading | done | error
  },
  installPrompt: null,
  preview: null, // search result currently shown in the place sheet
  previewDockExpanded: false,
};

let previewToken = 0;

// The place sheet can be pulled down to a 96 px name bar and swiped back up.
const SHEET_PEEK_PX = 96;
let sheetPeeked = false;

function sheetMaxShift() {
  const sheet = $('#placeSheet');
  return Math.max(0, sheet.offsetHeight - SHEET_PEEK_PX);
}

function applySheetShift(y) {
  $('#placeSheet').style.setProperty('--sheet-y', `${Math.max(0, Math.round(y))}px`);
}

function openSheet() {
  sheetPeeked = false;
  $('#placeSheet').classList.remove('is-peek');
  applySheetShift(0);
}

function peekSheet() {
  sheetPeeked = true;
  $('#placeSheet').classList.add('is-peek');
  applySheetShift(sheetMaxShift());
}

function resetSheet() {
  sheetPeeked = false;
  const sheet = $('#placeSheet');
  sheet.classList.remove('is-peek', 'is-dragging');
  applySheetShift(0);
}

function setupSheetDrag() {
  const sheet = $('#placeSheet');
  const handle = $('#sheetGrab');
  const head = sheet.querySelector('.sheet-head');
  let drag = null;

  const onDown = (event) => {
    if (event.button != null && event.button !== 0) return;
    if (event.target.closest('button, a, input, select, textarea')) return;
    drag = { startY: event.clientY, base: sheetPeeked ? sheetMaxShift() : 0 };
    sheet.classList.add('is-dragging');
    try { sheet.setPointerCapture(event.pointerId); } catch { /* ignore */ }
  };

  const onMove = (event) => {
    if (!drag) return;
    if (event.cancelable) event.preventDefault();
    const y = drag.base + event.clientY - drag.startY;
    applySheetShift(Math.min(sheetMaxShift() + 28, Math.max(0, y)));
  };

  const onUp = (event) => {
    if (!drag) return;
    const dy = event.clientY - drag.startY;
    sheet.classList.remove('is-dragging');
    const startedPeeked = sheetPeeked;
    if (startedPeeked) {
      if (dy < -36) openSheet();
      else if (dy > 56) { drag = null; exitPreview(); return; }
      else applySheetShift(sheetMaxShift());
    } else if (dy > 160) {
      drag = null;
      exitPreview();
      return;
    } else if (dy > 72) {
      peekSheet();
    } else {
      applySheetShift(0);
    }
    drag = null;
  };

  [handle, head].forEach((el) => {
    el.addEventListener('pointerdown', onDown);
  });
  sheet.addEventListener('pointermove', onMove);
  sheet.addEventListener('pointerup', onUp);
  sheet.addEventListener('pointercancel', onUp);
}


const SEARCH_DEBOUNCE_MS = 380;
let searchTimer = 0;
let searchAbort = null;
let searchToken = 0;

/* ------------------------------------------------------------------ */
/* Small helpers                                                       */
/* ------------------------------------------------------------------ */

function escapeHtml(text) {
  return String(text ?? '').replace(/[&<>"']/g, (ch) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]
  ));
}

function stars(rating) {
  return '★'.repeat(rating) + '☆'.repeat(5 - rating);
}

function showToast(message, duration = 2400) {
  const toast = $('#toast');
  toast.textContent = message;
  toast.hidden = false;
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => { toast.hidden = true; }, duration);
}

function renderModeButton() {
  const button = $('#modeBtn');
  if (!button) return;
  const on = !!state.map?.topView;
  button.textContent = t(on ? 'map.mode2d' : 'map.mode3d');
  button.classList.toggle('is-on', on);
  button.setAttribute('aria-pressed', String(on));
}

function isStandalone() {
  return matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
}

async function installApp() {
  if (isStandalone()) {
    showToast(t('settings.installed'));
    return;
  }
  const prompt = state.installPrompt;
  if (prompt) {
    prompt.prompt();
    const choice = await prompt.userChoice.catch(() => ({ outcome: 'dismissed' }));
    state.installPrompt = null;
    if (choice.outcome === 'accepted') showToast(t('settings.installed'));
    return;
  }
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  showToast(t(ios ? 'settings.installIos' : 'settings.installManual'), 7000);
}

function openModal(id) {
  const modal = document.getElementById(id);
  modal.classList.remove('hidden');
  modal.setAttribute('aria-hidden', 'false');
  document.body.classList.add('modal-open');
}

function closeModal(id) {
  const modal = document.getElementById(id);
  modal.classList.add('hidden');
  modal.setAttribute('aria-hidden', 'true');
  if (!document.querySelector('.modal:not(.hidden)')) document.body.classList.remove('modal-open');
}

function isHttpUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

/* ------------------------------------------------------------------ */
/* Dock, filters and list                                              */
/* ------------------------------------------------------------------ */

function setDockExpanded(expanded) {
  const dock = $('#dock');
  dock.classList.toggle('expanded', expanded);
  $('#dockHandle').setAttribute('aria-expanded', String(expanded));
}

function buildChips() {
  const cuisineRow = $('#cuisineChips');
  const ratingRow = $('#ratingChips');
  const priceRow = $('#priceChips');

  const chip = (label, value, active, kind) =>
    `<button type="button" class="chip ${active ? 'is-active' : ''}" data-kind="${kind}" data-value="${value}">${escapeHtml(label)}</button>`;

  cuisineRow.innerHTML = [
    chip(t('filter.cuisineAll'), '', !state.filters.cuisine, 'cuisine'),
    ...APP.cuisines.map((c) => chip(cuisineLabel(c), c, state.filters.cuisine === c, 'cuisine')),
  ].join('');

  const ratings = [
    { value: 0, label: t('filter.ratingAny') },
    { value: 5, label: t('filter.rating5') },
    { value: 4, label: t('filter.rating4') },
    { value: 3, label: t('filter.rating3') },
  ];
  ratingRow.innerHTML = ratings
    .map((r) => chip(r.label, r.value, Number(state.filters.rating) === r.value, 'rating'))
    .join('');

  priceRow.innerHTML = [
    chip(t('filter.priceAny'), '', !state.filters.price, 'price'),
    ...APP.priceBands.map((p) => chip(t(`price.${p}`), p, state.filters.price === p, 'price')),
  ].join('');
}

function filteredFavorites() {
  const { q, cuisine, rating, price } = state.filters;
  const needle = q.trim().toLowerCase();
  return state.favorites.filter((fav) => {
    const meta = [fav.name, fav.address, fav.review, cuisineLabel(fav.cuisine), priceLabel(fav.priceBand)]
      .join(' ')
      .toLowerCase();
    if (needle && !meta.includes(needle)) return false;
    if (cuisine && fav.cuisine !== cuisine) return false;
    if (Number(rating) > 0 && (Number(fav.rating) || 0) < Number(rating)) return false;
    if (price && fav.priceBand !== price) return false;
    return true;
  });
}

function renderList() {
  const searching = state.search.query.trim().length >= 2;
  $('#listTitle').textContent = searching ? t('search.results') : t('dock.listTitle');
  if (searching) {
    renderSearchResults();
    return;
  }
  renderSavedList();
}

function renderSavedList() {
  const list = $('#placeList');
  const emptyState = $('#emptyState');
  const count = $('#countLabel');

  count.textContent = t('dock.count', { n: state.favorites.length });

  if (!state.favorites.length) {
    list.innerHTML = '';
    emptyState.hidden = false;
    return;
  }
  emptyState.hidden = true;

  const items = filteredFavorites();
  if (!items.length) {
    list.innerHTML = `<li class="no-results">${escapeHtml(t('dock.noResults'))}</li>`;
    return;
  }

  list.innerHTML = items.map((fav) => {
    const color = APP.cuisineColors[fav.cuisine] || APP.cuisineColors.other;
    const ratingLine = fav.rating ? `<span class="card-stars" aria-hidden="true">${stars(fav.rating)}</span>` : '';
    return `
      <li class="place-card" data-id="${escapeHtml(fav.id)}" tabindex="0" role="button">
        <i class="card-dot" style="background:${color}"></i>
        <div class="card-main">
          <h3>${escapeHtml(fav.name)}</h3>
          <p class="card-meta">${escapeHtml(cuisineLabel(fav.cuisine))} · ${escapeHtml(priceLabel(fav.priceBand))}</p>
          <p class="card-addr">${escapeHtml(fav.address || t('list.noAddress'))}</p>
        </div>
        ${ratingLine}
      </li>
    `;
  }).join('');

  list.querySelectorAll('.place-card').forEach((card) => {
    card.addEventListener('click', () => openDetail(card.dataset.id));
    card.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        openDetail(card.dataset.id);
      }
    });
  });
}

/* ------------------------------------------------------------------ */
/* Online restaurant search (Photon / OpenStreetMap)                  */
/* ------------------------------------------------------------------ */

function searchActive() {
  return state.search.query.trim().length >= 2;
}

function updateSearch(value) {
  state.search.query = value;
  clearTimeout(searchTimer);
  const q = value.trim();

  $('#filterBtn').hidden = q.length >= 2;
  if (q.length < 2) {
    searchToken += 1;
    searchAbort?.abort();
    state.search.items = [];
    state.search.status = 'idle';
    renderList();
    return;
  }

  $('#filterPanel').hidden = true;
  $('#filterBtn').setAttribute('aria-expanded', 'false');
  $('#filterBtn').classList.remove('is-on');
  setDockExpanded(true);
  // Show "searching" straight away; the list keeps the previous results until
  // the new ones land, so typing does not make the panel flicker empty.
  if (!state.search.items.length) state.search.status = 'loading';
  renderList();

  searchTimer = setTimeout(() => runSearch(q), SEARCH_DEBOUNCE_MS);
}

async function runSearch(q) {
  const token = ++searchToken;
  searchAbort?.abort();
  const controller = new AbortController();
  searchAbort = controller;
  const timer = setTimeout(() => controller.abort(), 6000);

  state.search.status = 'loading';
  renderList();

  try {
    const result = await searchPlacesOnline(q, controller.signal);
    if (token !== searchToken) return;
    state.search.items = result.items;
    state.search.hidden = result.hidden;
    state.search.status = 'done';
  } catch {
    // A superseded request is already replaced by the next token; anything
    // else (timeout, offline, rate limit) is a real failure worth showing.
    if (token !== searchToken) return;
    state.search.status = 'error';
    state.search.items = [];
  } finally {
    clearTimeout(timer);
  }
  renderList();
}

const HK_DISTRICTS = [
  '中西區', '灣仔', '東區', '南區', '油尖旺', '深水埗', '九龍城', '黃大仙', '觀塘',
  '葵青', '荃灣', '屯門', '元朗', '北區', '大埔', '沙田', '西貢', '離島',
  'central and western', 'wan chai', 'eastern district', 'southern district',
  'yau tsim mong', 'sham shui po', 'kowloon city', 'wong tai sin', 'kwun tong',
  'kwai tsing', 'tsuen wan', 'tuen mun', 'yuen long', 'north district',
  'tai po', 'sha tin', 'sai kung', 'islands district',
];

// The bbox is a rectangle, and Hong Kong's rectangle overlaps Shenzhen. Photon
// happily returns those, so keep only places that are actually in HK.
function isHongKongPlace(p, lat, lng) {
  const text = [p.state, p.city, p.district, p.county, p.locality]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  // Sparse POIs carry no address at all; keep the ones south of the border.
  if (!text) return Number.isFinite(lat) && lat < 22.5 && lng > 113.82 && lng < 114.46;
  if (text.includes('hong kong') || text.includes('香港')) return true;
  if (/shenzhen|guangdong|macau|深圳|廣東|澳門/.test(text)) return false;
  return HK_DISTRICTS.some((name) => text.includes(name.toLowerCase()));
}

// OSM names in HK are usually "中文 English"; lead with the Chinese part and
// drop the trailing Latin name, which is what a Chinese-first reader expects.
function displayName(name) {
  const match = String(name).match(/^([\u3400-\u9fff][^A-Za-z]*?)\s+[A-Za-z]/);
  const zh = match?.[1]?.trim();
  return zh && zh.length >= 2 ? zh : String(name).trim();
}

function placeName(item) {
  const raw = item.rawName || '';
  if (getLanguage() !== 'en') return displayName(raw);
  const latin = raw.match(/[A-Za-z][A-Za-z0-9&'.,()\- ]*$/);
  if (latin && /[\u3400-\u9fff]/.test(raw) && latin[0].trim().length > 1) return latin[0].trim();
  return raw;
}

function placeAddress(item) {
  const raw = item.rawAddress || '';
  if (getLanguage() !== 'en') return raw;
  return raw
    .split(', ')
    .map((part) => part.replace(/^[\u3400-\u9fff][^A-Za-z]*\s+/, '').trim() || part)
    .join(', ');
}

async function searchPlacesOnline(q, signal) {
  const { west, south, east, north } = APP.bounds;
  const params = new URLSearchParams({
    q,
    limit: String(APP.searchLimit),
    bbox: `${west},${south},${east},${north}`,
    // "default" gives the local (usually bilingual, Chinese-first) names,
    // unlike "en" which strips them down to the Latin transliteration.
    lang: 'default',
  });
  APP.searchOsmTags.forEach((tag) => params.append('osm_tag', tag));

  const res = await fetch(`${APP.photonSearch}/?${params.toString()}`, { signal });
  if (!res.ok) throw new Error(`search ${res.status}`);
  const json = await res.json();

  const seen = new Set();
  const items = [];
  let hidden = 0;
  for (const feature of json?.features || []) {
    const p = feature.properties || {};
    if (!p.name) continue;

    const coords = feature.geometry?.coordinates || [];
    if (!Number.isFinite(coords[0]) || !Number.isFinite(coords[1])) continue;
    if (!isHongKongPlace(p, coords[1], coords[0])) {
      hidden += 1;
      continue;
    }

    const key = `${p.osm_type || 'n'}${p.osm_id || p.name}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const street = [p.housenumber, p.street || (p.name === p.street ? '' : '')].filter(Boolean).join(' ');
    const area = p.district || p.city || p.locality || '';
    const address = [street || p.street, area].filter(Boolean).join(', ').slice(0, 120);

    items.push({
      key,
      rawName: p.name,
      rawAddress: address,
      street: p.street || '',
      district: p.district || p.city || p.locality || '',
      lat: coords[1],
      lng: coords[0],
      category: p.osm_value || '',
      cuisine: p.osm_value === 'cafe' ? 'cafe' : p.osm_value === 'fast_food' ? 'street' : '',
      osmType: (p.osm_type || 'N').toUpperCase(),
      osmId: p.osm_id || '',
      tags: null,
    });
  }
  return { items, hidden };
}

function categoryLabel(item) {
  const key = `search.cat.${item.category}`;
  const label = t(key);
  return label === key ? t('search.cat.restaurant') : label;
}

function renderSearchResults() {
  const list = $('#placeList');
  const count = $('#countLabel');
  const { items, status, query } = state.search;

  $('#emptyState').hidden = true;

  if (status === 'loading' && !items.length) {
    count.textContent = t('search.loading');
    list.innerHTML = `<li class="no-results">${escapeHtml(t('search.loading'))}</li>`;
    return;
  }
  if (status === 'error') {
    count.textContent = '';
    list.innerHTML = `<li class="no-results">${escapeHtml(t('search.error'))}</li>`;
    return;
  }
  if (!items.length) {
    count.textContent = '';
    const message = state.search.hidden
      ? t('search.emptyLocal', { q: query.trim(), n: state.search.hidden })
      : t('search.empty', { q: query.trim() });
    list.innerHTML = `<li class="no-results">${escapeHtml(message)}</li>`;
    return;
  }

  count.textContent =
    status === 'loading' ? t('search.loading') : t('search.count', { n: items.length });

  list.innerHTML = items.map((item, index) => {
    const color = APP.cuisineColors[item.cuisine] || APP.cuisineColors.other;
    const saved = state.favorites.some(
      (fav) => Math.abs(Number(fav.lat) - item.lat) < 1e-5 && Math.abs(Number(fav.lon) - item.lng) < 1e-5
    );
    return `
      <li class="place-card search-card" data-index="${index}" tabindex="0" role="button">
        <i class="card-dot" style="background:${color}"></i>
        <div class="card-main">
          <h3>${escapeHtml(placeName(item))}</h3>
          <p class="card-meta">${escapeHtml(categoryLabel(item))}${placeAddress(item) ? ` · ${escapeHtml(placeAddress(item))}` : ''}</p>
        </div>
        <button class="card-add ${saved ? 'is-saved' : ''}" type="button" data-index="${index}" aria-label="${escapeHtml(t('search.save'))}" title="${escapeHtml(t('search.save'))}">${saved ? '✓' : '+'}</button>
      </li>
    `;
  }).join('') + `<li class="search-source">${escapeHtml(t('search.source'))}</li>`;

  list.querySelectorAll('.search-card').forEach((card) => {
    const index = Number(card.dataset.index);
    card.addEventListener('click', (event) => {
      if (event.target.closest('.card-add')) return;
      previewSearchResult(items[index]);
    });
    card.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        previewSearchResult(items[index]);
      }
    });
  });

  list.querySelectorAll('.card-add').forEach((button) => {
    button.addEventListener('click', (event) => {
      event.stopPropagation();
      saveSearchResult(items[Number(button.dataset.index)]);
    });
  });
}

function previewSearchResult(item) {
  if (!item) return;
  if (!state.preview) {
    state.previewDockExpanded = $('#dock').classList.contains('expanded');
  }
  state.preview = item;
  state.map?.showPickMarker(item.lat, item.lng);
  setDockExpanded(false);
  document.body.classList.add('previewing');
  $('#placeSheet').hidden = false;
  openSheet();
  renderPlaceSheet();
  // Leave the pin in the part of the map the sheet does not cover.
  const sheetHeight = $('#placeSheet').getBoundingClientRect().height;
  state.map?.focusOn(item.lat, item.lng, {
    range: 760,
    pitch: -62,
    offsetYPx: Math.round(sheetHeight / 2),
  });

}

function exitPreview() {
  if (!state.preview) return;
  previewToken += 1;
  // Closing the sheet leaves the camera where it is: the user keeps the
  // restaurant in view and simply gets the map controls back.
  state.map?.clearPickMarker();
  state.preview = null;
  $('#placeSheet').hidden = true;
  resetSheet();
  document.body.classList.remove('previewing');
  setDockExpanded(state.previewDockExpanded);
}

function osmObjectUrl(item) {
  if (!item?.osmId) return null;
  const kind = { N: 'node', W: 'way', R: 'relation' }[item.osmType];
  return kind ? `https://www.openstreetmap.org/${kind}/${item.osmId}` : null;
}

function placeLinks(item) {
  const links = [];
  const osm = osmObjectUrl(item);
  if (osm) links.push({ href: osm, label: 'OpenStreetMap' });
  const name = placeName(item);
  links.push({
    href: `https://www.openrice.com/zh/hongkong/restaurants?what=${encodeURIComponent(name)}`,
    label: 'OpenRice',
  });
  links.push({
    href: `https://www.google.com/maps/search/?api=1&query=${item.lat},${item.lng}`,
    label: t('sheet.maps'),
  });
  return links;
}

function renderPlaceSheet() {
  const item = state.preview;
  if (!item) return;
  $('#sheetKicker').textContent = t('sheet.kicker');
  $('#sheetName').textContent = placeName(item);
  const meta = [categoryLabel(item), placeAddress(item)].filter(Boolean).join(' · ');
  $('#sheetMeta').textContent = meta;

  const tags = item.tags || {};
  const price =
    tags.price_range || tags.price || tags['price:range'] || '';
  const rating = tags.stars || tags.rating || '';
  const phone = tags.phone || tags['contact:phone'] || '';
  const hours = tags.opening_hours || '';
  const website = tags.website || tags['contact:website'] || '';
  const empty = (text) => `<dd class="is-empty">${escapeHtml(text)}</dd>`;

  const value = (text) => (text ? escapeHtml(String(text)) : null);
  const facts = [
    { key: 'sheet.category', html: value(categoryLabel(item)) },
    { key: 'sheet.area', html: value(item.district) },
    { key: 'sheet.price', html: value(price) },
    { key: 'sheet.rating', html: value(rating) },
    { key: 'sheet.address', html: value(placeAddress(item)), wide: true },
    { key: 'sheet.coords', html: `${item.lat.toFixed(5)}, ${item.lng.toFixed(5)}` },
  ];
  if (phone) facts.push({ key: 'sheet.phone', html: value(phone) });
  if (hours) facts.push({ key: 'sheet.hours', html: value(hours), wide: true });

  $('#sheetFacts').innerHTML = facts
    .map((fact) => {
      const empty = fact.html === null;
      const cls = `sheet-fact${fact.wide ? ' is-wide' : ''}`;
      const body = empty
        ? `<dd class="is-empty">${escapeHtml(t('sheet.unknown'))}</dd>`
        : `<dd>${fact.html}</dd>`;
      return `<div class="${cls}"><dt>${escapeHtml(t(fact.key))}</dt>${body}</div>`;
    })
    .join('');

  const links = placeLinks(item);
  if (website && isHttpUrl(website)) links.unshift({ href: website, label: t('sheet.website') });
  $('#sheetLinks').innerHTML = links
    .map(
      (link) =>
        `<a class="sheet-link" href="${escapeHtml(link.href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(link.label)} ↗</a>`
    )
    .join('');

  $('#sheetNote').textContent = t('sheet.note');
}

function savePreviewedPlace() {
  const item = state.preview;
  if (!item) return;
  saveSearchResult(item);
}

function saveSearchResult(item) {
  if (!item) return;
  openForm({ point: { lat: item.lat, lng: item.lng } });
  $('#nameInput').value = placeName(item);
  $('#addressInput').value = placeAddress(item);
  if (item.cuisine) $('#cuisineInput').value = item.cuisine;
}

/* ------------------------------------------------------------------ */
/* Form                                                               */
/* ------------------------------------------------------------------ */

function fillSelectOptions() {
  const cuisineSelect = $('#cuisineInput');
  const priceSelect = $('#priceInput');
  const cuisineValue = cuisineSelect.value;
  const priceValue = priceSelect.value;

  cuisineSelect.innerHTML = [
    `<option value="">${escapeHtml(t('form.cuisineChoose'))}</option>`,
    ...APP.cuisines.map((c) => `<option value="${c}">${escapeHtml(cuisineLabel(c))}</option>`),
  ].join('');

  priceSelect.innerHTML = [
    `<option value="">${escapeHtml(t('form.priceChoose'))}</option>`,
    ...APP.priceBands.map((p) => `<option value="${p}">${escapeHtml(t(`price.${p}`))}</option>`),
  ].join('');

  if (cuisineValue) cuisineSelect.value = cuisineValue;
  if (priceValue) priceSelect.value = priceValue;
}

function buildStars() {
  const picker = $('#starPicker');
  picker.innerHTML = Array.from({ length: 5 }, (_, i) =>
    `<button type="button" data-value="${i + 1}" aria-label="${i + 1} ★">★</button>`
  ).join('');

  picker.querySelectorAll('button').forEach((button) => {
    button.addEventListener('click', () => setDraftRating(Number(button.dataset.value)));
  });
  setDraftRating(state.ratingDraft);
}

function setDraftRating(value) {
  state.ratingDraft = value;
  $('#starPicker').querySelectorAll('button').forEach((button) => {
    button.classList.toggle('is-on', Number(button.dataset.value) <= value);
  });
}

function renderPickedLabel() {
  const el = $('#pickedLocation');
  if (state.pendingPick) {
    el.textContent = t('form.picked', {
      lat: state.pendingPick.lat.toFixed(5),
      lng: state.pendingPick.lng.toFixed(5),
    });
    el.classList.add('has-point');
  } else {
    el.textContent = t('form.notPicked');
    el.classList.remove('has-point');
  }
}

function renderFormTitle() {
  $('#formTitle').textContent = state.editingId ? t('form.editTitle') : t('form.addTitle');
}

function resetForm() {
  $('#favoriteForm').reset();
  $('#recordId').value = '';
  state.editingId = null;
  state.pendingPick = null;
  state.ratingDraft = 0;
  setDraftRating(0);
  renderPickedLabel();
  renderFormTitle();
}

function openForm({ editId = null, point = null } = {}) {
  resetForm();
  state.editingId = editId;
  state.pendingPick = point;

  if (editId) {
    const fav = state.favorites.find((item) => item.id === editId);
    if (fav) {
      $('#recordId').value = fav.id;
      $('#nameInput').value = fav.name;
      $('#addressInput').value = fav.address || '';
      $('#cuisineInput').value = fav.cuisine || APP.cuisines[0];
      $('#priceInput').value = fav.priceBand || '';
      $('#reviewInput').value = fav.review || '';
      $('#linksInput').value = fav.links || '';
      state.ratingDraft = Number(fav.rating) || 0;
      setDraftRating(state.ratingDraft);
      if (Number.isFinite(Number(fav.lat)) && Number.isFinite(Number(fav.lon))) {
        state.pendingPick = { lat: Number(fav.lat), lng: Number(fav.lon) };
      }
    }
  }

  renderFormTitle();
  renderPickedLabel();
  openModal('formModal');
  setTimeout(() => $('#nameInput').focus(), 260);
}

function collectFormPayload() {
  return {
    name: $('#nameInput').value.trim(),
    address: $('#addressInput').value.trim(),
    cuisine: $('#cuisineInput').value,
    priceBand: $('#priceInput').value,
    rating: state.ratingDraft,
    review: $('#reviewInput').value.trim(),
    links: $('#linksInput').value.trim(),
  };
}

function handleSubmit(event) {
  event.preventDefault();
  const payload = collectFormPayload();
  if (!payload.name) {
    $('#nameInput').focus();
    return;
  }

  const id = state.editingId || newId();
  const existing = state.favorites.find((item) => item.id === id);
  const record = {
    id,
    ...payload,
    lat: state.pendingPick ? state.pendingPick.lat : existing?.lat ?? null,
    lon: state.pendingPick ? state.pendingPick.lng : existing?.lon ?? null,
    createdAt: existing?.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  const index = state.favorites.findIndex((item) => item.id === id);
  if (index >= 0) state.favorites[index] = record;
  else state.favorites.unshift(record);

  persistFavorites();
  closeModal('formModal');
  state.pendingPick = null;
  showToast(t('toast.saved'));

  if (state.preview) exitPreview();

  syncMap();
  if (Number.isFinite(Number(record.lat))) {
    state.map?.focusOn(Number(record.lat), Number(record.lon), { range: 520, pitch: -70 });
    state.map?.setActive(id);
    state.selectedId = id;
  }
  setDockExpanded(false);
}

function persistFavorites() {
  saveFavorites(state.favorites);
  renderList();
}

/* ------------------------------------------------------------------ */
/* Detail                                                             */
/* ------------------------------------------------------------------ */

function openDetail(id) {
  const fav = state.favorites.find((item) => item.id === id);
  if (!fav) return;
  state.selectedId = id;

  const color = APP.cuisineColors[fav.cuisine] || APP.cuisineColors.other;
  const hasCoords = Number.isFinite(Number(fav.lat)) && Number.isFinite(Number(fav.lon));

  const rows = [
    [t('detail.cuisine'), cuisineLabel(fav.cuisine)],
    [t('detail.price'), priceLabel(fav.priceBand)],
    [t('detail.rating'), fav.rating ? `${stars(fav.rating)}` : t('list.noRating')],
    [t('detail.review'), fav.review || t('list.noReview')],
    [t('detail.coords'), hasCoords ? `${Number(fav.lat).toFixed(5)}, ${Number(fav.lon).toFixed(5)}` : '—'],
  ];

  $('#detailContent').innerHTML = `
    <div class="detail-hero">
      <i class="detail-dot" style="background:${color}"></i>
      <div>
        <h3>${escapeHtml(fav.name)}</h3>
        <p>${escapeHtml(fav.address || t('list.noAddress'))}</p>
      </div>
    </div>
    <dl class="detail-rows">
      ${rows.map(([label, value]) => `
        <div class="detail-row">
          <dt>${escapeHtml(label)}</dt>
          <dd>${escapeHtml(value)}</dd>
        </div>`).join('')}
    </dl>
    ${fav.links && isHttpUrl(fav.links) ? `<a class="detail-link" href="${escapeHtml(fav.links)}" target="_blank" rel="noopener noreferrer">${escapeHtml(t('detail.openLink'))} ↗</a>` : ''}
  `;

  $('#flyToBtn').disabled = !hasCoords;
  $('#detailModal').dataset.id = id;
  openModal('detailModal');
  state.map?.setActive(id);
}

function editSelected() {
  const id = $('#detailModal').dataset.id;
  closeModal('detailModal');
  openForm({ editId: id });
}

function deleteSelected() {
  const id = $('#detailModal').dataset.id;
  const fav = state.favorites.find((item) => item.id === id);
  if (!fav) return;

  state.confirm = {
    title: t('detail.delete'),
    body: () => t('detail.deleteConfirm', { name: fav.name }),
    onOk: () => {
      state.favorites = state.favorites.filter((item) => item.id !== id);
      persistFavorites();
      syncMap();
      closeModal('detailModal');
      showToast(t('toast.deleted', { name: fav.name }));
    },
  };
  renderConfirm();
  openModal('confirmModal');
}

function renderConfirm() {
  if (!state.confirm) return;
  $('#confirmTitle').textContent = state.confirm.title;
  $('#confirmBody').textContent = state.confirm.body();
}

/* ------------------------------------------------------------------ */
/* Map bridge                                                         */
/* ------------------------------------------------------------------ */

function syncMap() {
  state.map?.setFavorites(state.favorites);
}

async function reverseGeocode(lat, lng) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3500);
  try {
    const url = `${APP.photonReverse}?lat=${lat}&lon=${lng}&limit=1`;
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) return null;
    const json = await res.json();
    const p = json?.features?.[0]?.properties;
    if (!p) return null;
    // Prefer a street-level line, then the district; locality is only used when
    // it adds something the district name does not already say.
    const street = [p.housenumber, p.street || p.name].filter(Boolean).join(' ');
    const area = p.district || p.city || p.county || p.locality || '';
    const parts = [street];
    if (area && area !== street) parts.push(area);
    if (p.locality && p.locality !== area && p.locality !== street) parts.push(p.locality);
    const address = parts.filter(Boolean).join(', ').slice(0, 120);
    return { address, name: p.name || '' };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function enterPickMode(kind) {
  state.pickMode = true;
  state.pickKind = kind;
  $('#pickBanner').hidden = false;
  state.map?.setPickMode(true);
  // The banner already explains the gesture; a toast on top of it is noise.
  setDockExpanded(false);
}

function exitPickMode() {
  state.pickMode = false;
  state.pickKind = null;
  $('#pickBanner').hidden = true;
  state.map?.setPickMode(false);
}

async function handleMapPick(point) {
  // Always drop the pin first — the user's gesture should never feel ignored.
  state.map?.showPickMarker(point.lat, point.lng);

  const fromForm = state.pickMode && state.pickKind === 'form';
  exitPickMode();

  if (fromForm) {
    state.pendingPick = point;
    renderPickedLabel();
    openModal('formModal');
  } else {
    openForm({ point });
  }

  showToast(t('pick.toast', { lat: point.lat.toFixed(5), lng: point.lng.toFixed(5) }));

  const found = await reverseGeocode(point.lat, point.lng);
  if (found?.address && !$('#addressInput').value.trim()) {
    $('#addressInput').value = found.address;
  }
}

/* ------------------------------------------------------------------ */
/* Settings                                                           */
/* ------------------------------------------------------------------ */

function renderSettings() {
  $('#langSegmented').querySelectorAll('button').forEach((button) => {
    button.classList.toggle('is-active', button.dataset.lang === getLanguage());
  });
  $('#detailSegmented').querySelectorAll('button').forEach((button) => {
    button.classList.toggle('is-active', button.dataset.detail === state.settings.detail);
  });
  $('#versionLabel').textContent = APP.version;
  const installBtn = $('#installAppBtn');
  if (installBtn) {
    installBtn.disabled = isStandalone();
    installBtn.textContent = t(isStandalone() ? 'settings.installed' : 'settings.installBtn');
  }
}

function changeLanguage(lang) {
  setLanguage(lang);
  applyTranslations(document);
  fillSelectOptions();
  buildChips();
  buildStars();
  renderFormTitle();
  renderPickedLabel();
  renderList();
  renderSettings();
  renderModeButton();
  if (!$('#detailModal').classList.contains('hidden')) openDetail($('#detailModal').dataset.id);
  if (!$('#confirmModal').classList.contains('hidden')) renderConfirm();
  if (state.preview) {
    renderPlaceSheet();
    if (sheetPeeked) applySheetShift(sheetMaxShift());
  }
}

/* ------------------------------------------------------------------ */
/* Wiring                                                             */
/* ------------------------------------------------------------------ */

function setupUi() {
  // Dock
  $('#dockHandle').addEventListener('click', () => setDockExpanded(!$('#dock').classList.contains('expanded')));

  // Filters
  $('#filterBtn').addEventListener('click', () => {
    const panel = $('#filterPanel');
    const willOpen = panel.hidden;
    panel.hidden = !willOpen;
    $('#filterBtn').setAttribute('aria-expanded', String(willOpen));
    $('#filterBtn').classList.toggle('is-on', willOpen);
    if (willOpen) setDockExpanded(true);
  });

  ['cuisineChips', 'ratingChips', 'priceChips'].forEach((id) => {
    document.getElementById(id).addEventListener('click', (event) => {
      const chip = event.target.closest('.chip');
      if (!chip) return;
      const kind = chip.dataset.kind;
      const value = chip.dataset.value;
      state.filters[kind] = kind === 'rating' ? Number(value) : value;
      buildChips();
      renderList();
    });
  });

  // Search (online, across the whole territory)
  const search = $('#searchInput');
  search.addEventListener('input', () => {
    $('#clearSearchBtn').hidden = !search.value;
    updateSearch(search.value);
  });
  search.addEventListener('focus', () => setDockExpanded(true));
  search.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      search.value = '';
      $('#clearSearchBtn').hidden = true;
      updateSearch('');
      search.blur();
    }
  });
  $('#clearSearchBtn').addEventListener('click', () => {
    search.value = '';
    $('#clearSearchBtn').hidden = true;
    updateSearch('');
    search.focus();
  });

  // Keyboard panning (desktop): arrows move the view, +/- zoom.
  document.addEventListener('keydown', (event) => {
    if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
    if (document.querySelector('.modal:not(.hidden)') || !state.map) return;
    const el = event.target;
    if (el && (el.isContentEditable || el.closest?.('#dock, input, textarea, select'))) return;

    const step = 70;
    const moves = {
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
    };
    if (moves[event.key]) {
      event.preventDefault();
      state.map.nudge(...moves[event.key]);
      return;
    }
    if (event.key === '+' || event.key === '=') {
      event.preventDefault();
      state.map.zoomBy(0.8);
    } else if (event.key === '-' || event.key === '_') {
      event.preventDefault();
      state.map.zoomBy(1.25);
    }
  });

  // Place sheet (online details for a search result)
  setupSheetDrag();
  $('#sheetClose').addEventListener('click', () => exitPreview());
  $('#sheetExit').addEventListener('click', () => exitPreview());
  $('#sheetSave').addEventListener('click', savePreviewedPlace);

  // Add / form
  $('#addBtn').addEventListener('click', () => openForm());
  $('#favoriteForm').addEventListener('submit', handleSubmit);
  $('#pickOnMapBtn').addEventListener('click', () => {
    closeModal('formModal');
    enterPickMode('form');
  });
  $('#pickCancelBtn').addEventListener('click', () => {
    const fromForm = state.pickKind === 'form';
    exitPickMode();
    if (fromForm) openModal('formModal');
  });

  // Detail
  $('#editBtn').addEventListener('click', editSelected);
  $('#deleteBtn').addEventListener('click', deleteSelected);
  $('#flyToBtn').addEventListener('click', () => {
    const id = $('#detailModal').dataset.id;
    const fav = state.favorites.find((item) => item.id === id);
    if (!fav || !Number.isFinite(Number(fav.lat))) return;
    closeModal('detailModal');
    state.map?.focusOn(Number(fav.lat), Number(fav.lon), { range: 520, pitch: -70 });
    state.map?.setActive(id);
    setDockExpanded(false);
  });

  // Settings
  $('#installAppBtn').addEventListener('click', installApp);
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    state.installPrompt = event;
  });
  window.addEventListener('appinstalled', () => {
    state.installPrompt = null;
    renderSettings();
    showToast(t('settings.installed'));
  });

  $('#settingsBtn').addEventListener('click', () => {
    renderSettings();
    openModal('settingsModal');
  });
  $('#langSegmented').addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (button) changeLanguage(button.dataset.lang);
  });
  $('#detailSegmented').addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (!button) return;
    state.settings.detail = button.dataset.detail;
    saveSettings(state.settings);
    state.map?.setQuality(state.settings.detail);
    renderSettings();
  });
  $('#clearAllBtn').addEventListener('click', () => {
    state.confirm = {
      title: t('settings.clear'),
      body: () => t('settings.clearConfirm'),
      onOk: () => {
        state.favorites = [];
        persistFavorites();
        syncMap();
        state.map?.clearPickMarker();
        showToast(t('toast.cleared'));
      },
    };
    renderConfirm();
    openModal('confirmModal');
  });

  $('#confirmOkBtn').addEventListener('click', () => {
    const action = state.confirm?.onOk;
    closeModal('confirmModal');
    state.confirm = null;
    action?.();
  });

  // Map controls
  $('#zoomInBtn').addEventListener('click', () => state.map?.zoomBy(0.6));
  $('#zoomOutBtn').addEventListener('click', () => state.map?.zoomBy(1.65));
  $('#northBtn').addEventListener('click', () => state.map?.northUp());
  $('#modeBtn').addEventListener('click', () => {
    if (!state.map?.isReady) return;
    const on = state.map.toggleTopView();
    renderModeButton();
    showToast(t(on ? 'map.mode2dOn' : 'map.mode3dOn'));
  });

  $('#resetBtn').addEventListener('click', () => state.map?.resetView());

  $('#mapRetryBtn').addEventListener('click', () => location.reload());

  // Generic modal closers
  document.querySelectorAll('[data-close-modal]').forEach((el) => {
    el.addEventListener('click', () => {
      const id = el.dataset.closeModal;
      closeModal(id);
      if (id === 'formModal' && state.pickMode) exitPickMode();
    });
  });

  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    const open = [...document.querySelectorAll('.modal:not(.hidden)')].pop();
    if (open) {
      closeModal(open.id);
      if (open.id === 'formModal' && state.pickMode) exitPickMode();
      return;
    }
    if (state.preview) exitPreview();
  });

  // The hint fades on its own, or as soon as the map is touched. A tap on the
  // map also folds the dock so the city stays in view.
  const mapEl = $('#map');
  setTimeout(() => $('#mapHint').classList.add('is-hidden'), 9000);
  mapEl.addEventListener('pointerdown', () => {
    $('#mapHint').classList.add('is-hidden');
    if ($('#dock').classList.contains('expanded')) setDockExpanded(false);
  }, { capture: true });

  // Keep layout correct when the mobile address bar collapses.
  window.addEventListener('resize', () => {
    document.documentElement.style.setProperty('--vh', `${window.innerHeight * 0.01}px`);
    if (sheetPeeked) applySheetShift(sheetMaxShift());
  });
  window.dispatchEvent(new Event('resize'));
}

function setupMap() {
  const map = new FoodMap3D($('#map'), {
    onSelect: (id) => openDetail(id),
    onPick: (point) => handleMapPick(point),
    onStatus: ({ phase, percent }) => {
      const overlay = $('#mapOverlay');
      const label = $('#mapOverlayText');
      const fill = $('#mapOverlayFill');
      const retry = $('#mapRetryBtn');

      if (phase === 'loading') {
        label.textContent = t('map.loading');
        fill.style.width = '8%';
        return;
      }
      if (phase === 'streaming') {
        label.textContent = t('map.streaming', { percent: percent ?? 0 });
        fill.style.width = `${Math.min(96, 8 + (percent || 0) * 0.9)}%`;
        return;
      }
      if (phase === 'ready') {
        overlay.classList.add('is-done');
        setTimeout(() => overlay.remove(), 700);
        return;
      }
      if (phase === 'error') {
        label.textContent = t('map.error');
        fill.style.width = '100%';
        overlay.classList.add('is-error');
        retry.hidden = false;
      }
    },
  });

  map.setQuality(state.settings.detail);
  map.setFavorites(state.favorites);
  state.map = map;
  renderModeButton();

  map.init().catch((err) => {
    console.warn(err);
    $('#mapOverlayText').textContent = t('map.error');
    $('#mapRetryBtn').hidden = false;
    $('#mapOverlay').classList.add('is-error');
  });
}

/* ------------------------------------------------------------------ */
/* Boot                                                               */
/* ------------------------------------------------------------------ */

setLanguage(guessLanguage());
applyTranslations(document);

// PWA: installable from the browser; network-first service worker so edits
// are visible immediately and the shell still opens offline.
if ('serviceWorker' in navigator) {
  const local = ['localhost', '127.0.0.1'].includes(location.hostname);
  if (location.protocol === 'https:' || local) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    });
  }
}
fillSelectOptions();
buildChips();
buildStars();
renderList();
renderSettings();
setupUi();
setupMap();

// Default dock state: open on wide screens, collapsed on phones.
setDockExpanded(window.innerWidth >= 760);
