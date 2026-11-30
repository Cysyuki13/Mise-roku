import { APP } from './config.js?v=2.8.2';
import {
  applyTranslations,
  cuisineLabel,
  getLanguage,
  guessLanguage,
  priceLabel,
  setLanguage,
  t,
} from './i18n.js?v=2.8.2';
import { loadFavorites, loadSettings, newId, saveFavorites, saveSettings } from './store.js?v=2.8.2';
import { FoodMap3D } from './map3d.js?v=2.8.2';

const $ = (sel) => document.querySelector(sel);

const state = {
  favorites: loadFavorites(),
  settings: loadSettings(),
  filters: { q: '', cuisine: '', rating: 0, price: '', sort: 'recent' },
  editingId: null,
  pendingPick: null,
  pickMode: false,
  pickKind: null,
  selectedId: null,
  confirm: null,
  ratingDraft: 0,
  imageDraft: null,
  map: null,
  search: {
    query: '',
    items: [],
    hidden: 0, // results found but outside Hong Kong
    total: 0, // total official matches before the display cap
    status: 'idle', // idle | loading | done | error
    district: '', // search filter: canonical district key
    type: '', // search filter: canonical licence/type key
    category: '', // search filter: cuisine/category key
    browse: false, // true when a district/type/category filter is the search
    facets: { districts: [], types: [], categories: [] }, // options for the active query
  },
  installPrompt: null,
  preview: null, // search result currently shown in the place sheet
  previewDockExpanded: false,
  pendingFocus: null,
  pendingMarker: null,
  formSearchItem: null,
};

let previewToken = 0;
let fehdRowsPromise = null;

// Some FEHD records only carry the Latin shop sign in the Chinese file (for
// example "McDonald's"). Add the established Chinese trading name for the
// common chains so both languages hit the same record.
const BRAND_ALIASES = [
  [/mcdonald/i, "McDonald's", '麥當勞'],
  [/\bkfc\b|肯德基/i, 'KFC', '肯德基'],
  [/pizza\s*hut|必勝客/i, 'Pizza Hut', '必勝客'],
  [/starbucks|星巴克/i, 'Starbucks', '星巴克'],
  [/burger\s*king|漢堡王/i, 'Burger King', '漢堡王'],
  [/\bsubway\b|賽百味/i, 'Subway', '賽百味'],
  [/caf[eé]\s*de\s*coral|大家樂/i, 'Café de Coral', '大家樂'],
  [/fairwood|大快活/i, 'Fairwood', '大快活'],
  [/maxim|美心/i, "Maxim's", '美心'],
  [/yoshinoya|吉野家/i, 'Yoshinoya', '吉野家'],
  [/genki\s*sushi|元氣壽司/i, 'Genki Sushi', '元氣壽司'],
  [/sushiro|壽司郎/i, 'Sushiro', '壽司郎'],
  [/tam\s*jai|譚仔/i, 'TamJai', '譚仔'],
  [/ajisen|味千/i, 'Ajisen Ramen', '味千拉麵'],
  [/pacific\s*coffee|太平洋咖啡/i, 'Pacific Coffee', '太平洋咖啡'],
  [/jollibee|快樂蜂/i, 'Jollibee', '快樂蜂'],
  [/\bphd\b|薄餅博士/i, 'PHD', '薄餅博士'],
  [/domino|達美樂/i, "Domino's", '達美樂'],
  [/tsui\s*wah|翠華/i, 'Tsui Wah', '翠華'],
];

function brandAlias(...names) {
  const text = names.filter(Boolean).join(' ');
  for (const [pattern, en, zh] of BRAND_ALIASES) {
    if (pattern.test(text)) return { en, zh };
  }
  return null;
}

// A handful of FEHD licences cover two brands in the same premises, e.g.
// "KFC / Pizza Hut". Search must still return one card per brand, so split
// those rows into separate virtual records instead of showing a combined name.
function splitJointBrands(nameEn, nameZh) {
  const text = normalizeSearch(`${nameEn} ${nameZh}`);
  const parts = [];
  if (/\bkfc\b/.test(text) || text.includes('肯德基')) {
    parts.push({ en: 'KFC', zh: '肯德基', key: 'kfc' });
  }
  if (/\bpizza\s*hut\b/.test(text) || text.includes('必勝客')) {
    parts.push({ en: 'Pizza Hut', zh: '必勝客', key: 'pizza-hut' });
  }
  if (/\bphd\b/.test(text) || text.includes('薄餅博士')) {
    parts.push({ en: 'PHD', zh: '薄餅博士', key: 'phd' });
  }
  return parts.length >= 2 ? parts : null;
}

function fehdRecord({ licNo, nameEn, nameZh, addressEn, addressZh, district, type, lat, lng, cuisine, keySuffix, joint }) {
  const alias = brandAlias(nameEn, nameZh);
  const displayZh = HAS_CJK.test(nameZh) ? nameZh : (alias?.zh || nameZh);
  const displayEn = nameEn || alias?.en || '';
  return {
    key: `fehd:${licNo}${keySuffix ? `:${keySuffix}` : ''}`,
    source: 'fehd',
    licNo,
    nameEn: displayEn,
    nameZh: displayZh,
    addressEn,
    addressZh,
    districtZh: district[0],
    districtEn: district[1],
    typeZh: type[0],
    typeEn: type[1],
    lat: Number.isFinite(lat) ? lat : null,
    lng: Number.isFinite(lng) ? lng : null,
    category: 'license',
    cuisine,
    joint: Boolean(joint),
    tags: null,
    hay: normalizeSearch([displayEn, displayZh, nameEn, nameZh, alias?.en, alias?.zh, addressEn, addressZh, district[0], district[1], type[0], type[1]].join(' ')),
    nameHay: normalizeSearch([displayEn, displayZh, nameEn, nameZh, alias?.en, alias?.zh].join(' ')),
  };
}

// The official FEHD list is bundled as a compact JS module so search works
// offline. It is loaded only when the user first searches, keeping startup
// light on phones.
async function loadFehdRows() {
  if (!fehdRowsPromise) {
    fehdRowsPromise = import('./fehd-data.js')
      .then(({ FEHD_DISTRICTS, FEHD_TYPES, FEHD_RESTAURANTS }) => FEHD_RESTAURANTS.flatMap((row) => {
        const [licNo, nameEn, nameZh, addressEn, addressZh, distCode, typeCode, lat, lng, cuisine] = row;
        const district = FEHD_DISTRICTS[distCode] || ['', ''];
        const type = FEHD_TYPES[typeCode] || ['', ''];
        const base = { licNo, addressEn, addressZh, district, type, lat, lng, cuisine };
        const brands = splitJointBrands(nameEn, nameZh);
        if (!brands) return [fehdRecord({ ...base, nameEn, nameZh })];
        return brands.map((brand) => fehdRecord({
          ...base,
          nameEn: brand.en,
          nameZh: brand.zh,
          keySuffix: brand.key,
          joint: true,
        }));
      }))
      .catch(() => []);
  }
  return fehdRowsPromise;
}

function normalizeSearch(value) {
  return String(value || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

function hasCoordinates(item) {
  return Number.isFinite(item?.lat) && Number.isFinite(item?.lng);
}

// The place sheet can be pulled down to a 96 px name bar and swiped back up.
const SHEET_PEEK_PX = 96;
let sheetPeeked = false;
let sheetFull = false;

function sheetMaxShift() {
  const sheet = $('#placeSheet');
  return Math.max(0, sheet.offsetHeight - SHEET_PEEK_PX);
}

function applySheetShift(y) {
  $('#placeSheet').style.setProperty('--sheet-y', `${Math.max(0, Math.round(y))}px`);
}

function openSheet() {
  sheetPeeked = false;
  sheetFull = false;
  $('#placeSheet').classList.remove('is-peek', 'is-full');
  applySheetShift(0);
}

function expandSheet() {
  sheetPeeked = false;
  sheetFull = true;
  const sheet = $('#placeSheet');
  sheet.classList.remove('is-peek');
  sheet.classList.add('is-full');
  applySheetShift(0);
}

function compactSheet() {
  sheetPeeked = false;
  sheetFull = false;
  const sheet = $('#placeSheet');
  sheet.classList.remove('is-peek', 'is-full');
  applySheetShift(0);
}

function peekSheet() {
  sheetPeeked = true;
  sheetFull = false;
  const sheet = $('#placeSheet');
  sheet.classList.remove('is-full');
  sheet.classList.add('is-peek');
  applySheetShift(sheetMaxShift());
}

function resetSheet() {
  sheetPeeked = false;
  sheetFull = false;
  const sheet = $('#placeSheet');
  sheet.classList.remove('is-peek', 'is-dragging', 'is-full');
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
      if (dy < -64) expandSheet();
      else if (dy < -20) compactSheet();
      else applySheetShift(sheetMaxShift());
    } else if (sheetFull) {
      if (dy > 260) peekSheet();
      else if (dy > 60) compactSheet();
      else applySheetShift(0);
    } else if (dy < -72) {
      expandSheet();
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

function renderLabelsButton() {
  const button = $('#labelsBtn');
  if (!button) return;
  const on = state.settings.labels !== false;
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

const SEARCH_CATEGORY_LABELS = {
  cafe: { zh: '咖啡店', en: 'Café' },
  chinese: { zh: '中菜', en: 'Chinese' },
  japanese: { zh: '日式', en: 'Japanese' },
  western: { zh: '西式', en: 'Western' },
  street: { zh: '街頭小食', en: 'Street food' },
  dessert: { zh: '甜品', en: 'Dessert' },
  other: { zh: '其他', en: 'Other' },
};

function searchFacetKey(item, kind) {
  if (kind === 'category') return String(item.cuisine || '').trim().toLowerCase();
  const raw = kind === 'district'
    ? (item.districtZh || item.districtEn || item.district || '')
    : (item.typeZh || item.typeEn || item.category || '');
  return String(raw).trim().toLowerCase();
}

function searchFacetLabel(facet) {
  if (!facet) return '';
  return getLanguage() === 'en'
    ? (facet.en || facet.zh || '')
    : (facet.zh || facet.en || '');
}

function addSearchFacet(map, item, kind) {
  const key = searchFacetKey(item, kind);
  if (!key) return;
  if (map.has(key)) return;
  if (kind === 'district') {
    map.set(key, {
      key,
      zh: item.districtZh || item.district || item.districtEn || '',
      en: item.districtEn || item.district || item.districtZh || '',
    });
    return;
  }
  if (kind === 'category') {
    const labels = SEARCH_CATEGORY_LABELS[key] || { zh: key, en: key };
    map.set(key, { key, zh: labels.zh, en: labels.en });
    return;
  }
  map.set(key, {
    key,
    zh: item.typeZh || categoryLabel(item),
    en: item.typeEn || categoryLabel(item),
  });
}

function facetsFromItems(items) {
  const districts = new Map();
  const types = new Map();
  const categories = new Map();
  for (const item of items) {
    addSearchFacet(districts, item, 'district');
    addSearchFacet(types, item, 'type');
    addSearchFacet(categories, item, 'category');
  }
  return mergeFacets({
    districts: [...districts.values()],
    types: [...types.values()],
    categories: [...categories.values()],
  }, {});
}

function mergeFacets(a, b) {
  const out = {};
  for (const kind of ['districts', 'types', 'categories']) {
    const map = new Map();
    for (const facet of [...(a?.[kind] || []), ...(b?.[kind] || [])]) {
      if (!map.has(facet.key)) map.set(facet.key, facet);
    }
    out[kind] = [...map.values()].sort((x, y) =>
      searchFacetLabel(x).localeCompare(searchFacetLabel(y), getLanguage() === 'en' ? 'en' : 'zh-Hant'));
  }
  return out;
}

function searchFiltersActive() {
  return Boolean(state.search.district || state.search.type || state.search.category);
}

function browseActive() {
  return Boolean(state.search.browse && searchFiltersActive());
}

function searchViewActive() {
  return searchActive() || browseActive();
}

function matchesSearchFilters(item) {
  if (state.search.district && searchFacetKey(item, 'district') !== state.search.district) return false;
  if (state.search.type && searchFacetKey(item, 'type') !== state.search.type) return false;
  if (state.search.category && searchFacetKey(item, 'category') !== state.search.category) return false;
  return true;
}

function buildSearchChips() {
  const districtRow = $('#districtChips');
  const typeRow = $('#typeChips');
  const categoryRow = $('#categoryChips');
  if (!districtRow || !typeRow || !categoryRow) return;
  const chip = (label, value, active, kind) =>
    `<button type="button" class="chip ${active ? 'is-active' : ''}" data-kind="${kind}" data-value="${escapeHtml(value)}">${escapeHtml(label)}</button>`;
  districtRow.innerHTML = [
    chip(t('filter.districtAll'), '', !state.search.district, 'searchDistrict'),
    ...(state.search.facets.districts || []).map((facet) =>
      chip(searchFacetLabel(facet), facet.key, state.search.district === facet.key, 'searchDistrict')),
  ].join('');
  typeRow.innerHTML = [
    chip(t('filter.typeAll'), '', !state.search.type, 'searchType'),
    ...(state.search.facets.types || []).map((facet) =>
      chip(searchFacetLabel(facet), facet.key, state.search.type === facet.key, 'searchType')),
  ].join('');
  categoryRow.innerHTML = [
    chip(t('filter.categoryAll'), '', !state.search.category, 'searchCategory'),
    ...(state.search.facets.categories || []).map((facet) =>
      chip(searchFacetLabel(facet), facet.key, state.search.category === facet.key, 'searchCategory')),
  ].join('');
}

async function loadBrowseFacets() {
  // With no text query there are no search results to derive chips from yet.
  // Load the official index once so the district/type/category chips offer
  // every Hong Kong district instead of only an "All" chip.
  const rows = await loadFehdRows();
  state.search.facets = facetsFromItems(rows);
  buildSearchChips();
}

function ensureSearchFilterDom() {
  let panel = $('#searchFilterPanel');
  if (!panel) panel = $('#filterPanel');
  if (!panel) {
    const bar = document.querySelector('.dock-bar');
    if (!bar?.parentNode) return;
    panel = document.createElement('div');
    panel.id = 'searchFilterPanel';
    panel.className = 'filter-panel';
    panel.hidden = true;
    bar.parentNode.insertBefore(panel, bar.nextSibling);
  }

  if (!document.getElementById('districtGroup')) {
    const group = document.createElement('div');
    group.id = 'districtGroup';
    group.className = 'chip-group';
    group.innerHTML = `<span class="chip-label" data-i18n="filter.district">${escapeHtml(t('filter.district'))}</span><div class="chip-row" id="districtChips"></div>`;
    panel.insertBefore(group, panel.firstChild);
  }
  if (!document.getElementById('typeGroup')) {
    const group = document.createElement('div');
    group.id = 'typeGroup';
    group.className = 'chip-group';
    group.innerHTML = `<span class="chip-label" data-i18n="filter.type">${escapeHtml(t('filter.type'))}</span><div class="chip-row" id="typeChips"></div>`;
    panel.insertBefore(group, panel.firstChild);
  }
  if (!document.getElementById('categoryGroup')) {
    const group = document.createElement('div');
    group.id = 'categoryGroup';
    group.className = 'chip-group';
    group.innerHTML = `<span class="chip-label" data-i18n="filter.category">${escapeHtml(t('filter.category'))}</span><div class="chip-row" id="categoryChips"></div>`;
    panel.appendChild(group);
  }
}

function buildFavoriteChips() {
  const cuisineRow = $('#cuisineChips');
  const ratingRow = $('#ratingChips');
  const priceRow = $('#priceChips');
  if (!cuisineRow || !ratingRow || !priceRow) return;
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

function buildChips() {
  ensureSearchFilterDom();
  buildSearchChips();
  buildFavoriteChips();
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
  const textSearching = searchActive();
  const browsing = browseActive();
  const searching = textSearching || browsing;
  $('#listTitle').textContent = textSearching
    ? t('search.results')
    : browsing
      ? t('search.browseTitle')
      : t('dock.listTitle');
  const dockTools = $('#dockTools');
  if (dockTools) dockTools.hidden = searching;
  if (searching) {
    const favPanel = $('#favFilterPanel');
    if (favPanel) favPanel.hidden = true;
    const favBtn = $('#favFilterBtn');
    if (favBtn) {
      favBtn.classList.remove('is-on');
      favBtn.setAttribute('aria-expanded', 'false');
    }
    renderSearchResults();
    return;
  }
  renderSavedList();
}

function isImageDataUrl(value) {
  return typeof value === 'string' && /^data:image\/(png|jpeg|webp|gif);base64,/i.test(value);
}

function priceRank(value) {
  const index = APP.priceBands.indexOf(value);
  return index < 0 ? APP.priceBands.length : index;
}

function sortFavorites(items) {
  const collator = new Intl.Collator(getLanguage() === 'en' ? 'en' : 'zh-Hant', {
    numeric: true,
    sensitivity: 'base',
  });
  const byName = (a, b) => collator.compare(a.name || '', b.name || '');
  const copy = items.slice();
  switch (state.filters.sort) {
    case 'district':
      return copy.sort((a, b) => {
        const da = districtOf(a) || '\uffff';
        const db = districtOf(b) || '\uffff';
        return collator.compare(da, db) || byName(a, b);
      });
    case 'name':
      return copy.sort(byName);
    case 'cuisine':
      return copy.sort((a, b) => {
        const ia = APP.cuisines.indexOf(a.cuisine);
        const ib = APP.cuisines.indexOf(b.cuisine);
        return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || byName(a, b);
      });
    case 'price':
      return copy.sort((a, b) => priceRank(a.priceBand) - priceRank(b.priceBand) || byName(a, b));
    default:
      return copy.sort((a, b) => String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || '')) || byName(a, b));
  }
}

function groupTitle(fav) {
  switch (state.filters.sort) {
    case 'district':
      return districtOf(fav) || t('sort.otherArea');
    case 'cuisine':
      return cuisineLabel(fav.cuisine);
    case 'price':
      return priceLabel(fav.priceBand);
    default:
      return '';
  }
}

function favoriteCard(fav) {
  const color = APP.cuisineColors[fav.cuisine] || APP.cuisineColors.other;
  const ratingLine = fav.rating ? `<span class="card-stars" aria-hidden="true">${stars(fav.rating)}</span>` : '';
  const media = isImageDataUrl(fav.image)
    ? `<img class="card-photo" src="${escapeHtml(fav.image)}" alt="" loading="lazy" />`
    : `<i class="card-dot" style="background:${color}"></i>`;
  const label = `${fav.emoji ? `${fav.emoji} ` : ''}${fav.name}`;
  return `
    <li class="place-card" data-id="${escapeHtml(fav.id)}" tabindex="0" role="button">
      ${media}
      <div class="card-main">
        <h3>${escapeHtml(label)}</h3>
        <p class="card-meta">${escapeHtml(cuisineLabel(fav.cuisine))} · ${escapeHtml(priceLabel(fav.priceBand))}</p>
        <p class="card-addr">${escapeHtml(localizeAddress(fav.address) || t('list.noAddress'))}</p>
      </div>
      ${ratingLine}
    </li>
  `;
}

function renderSavedList() {
  // Leaving browse/search mode also closes the search filter panel; the
  // favourite filter has its own panel and state.
  const searchPanel = $('#searchFilterPanel');
  if (searchPanel) searchPanel.hidden = true;
  const searchBtn = $('#filterBtn');
  if (searchBtn) {
    searchBtn.classList.remove('is-on');
    searchBtn.setAttribute('aria-expanded', 'false');
  }
  const list = $('#placeList');
  const emptyState = $('#emptyState');
  const count = $('#countLabel');
  const handleCaption = $('#handleCaption');

  count.textContent = t('dock.count', { n: state.favorites.length });
  if (handleCaption) {
    handleCaption.textContent = `${t('dock.listTitle')} · ${t('dock.count', { n: state.favorites.length })}`;
  }

  if (!state.favorites.length) {
    list.innerHTML = '';
    emptyState.hidden = false;
    return;
  }
  emptyState.hidden = true;

  const items = sortFavorites(filteredFavorites());
  if (!items.length) {
    list.innerHTML = `<li class="no-results">${escapeHtml(t('dock.noResults'))}</li>`;
    return;
  }

  const grouped = ['district', 'cuisine', 'price'].includes(state.filters.sort);
  let currentGroup = null;
  list.innerHTML = items.map((fav, index) => {
    let head = '';
    if (grouped) {
      const title = groupTitle(fav);
      if (title !== currentGroup) {
        currentGroup = title;
        const n = items.filter((item) => groupTitle(item) === title).length;
        head = `<li class="group-head"><span>${escapeHtml(title)}</span><span>${n}</span></li>`;
      }
    }
    return `${head}${favoriteCard(fav)}`;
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

  if (q.length < 2) {
    // A district/type/category chip is also a search mode: with no text it
    // browses every official restaurant in that district.
    if (searchFiltersActive()) {
      state.search.browse = true;
      state.search.status = 'loading';
      renderList();
      searchTimer = setTimeout(() => runSearch(''), SEARCH_DEBOUNCE_MS);
      return;
    }
    searchToken += 1;
    searchAbort?.abort();
    state.search.browse = false;
    state.search.items = [];
    state.search.total = 0;
    state.search.status = 'idle';
    renderList();
    return;
  }

  state.search.browse = false;
  setDockExpanded(true);
  if (!state.search.items.length) state.search.status = 'loading';
  renderList();
  searchTimer = setTimeout(() => runSearch(q), SEARCH_DEBOUNCE_MS);
}

async function runSearch(q) {
  const token = ++searchToken;
  searchAbort?.abort();
  const controller = new AbortController();
  searchAbort = controller;
  const timer = setTimeout(() => controller.abort(), 10000);

  state.search.status = 'loading';
  state.search.total = 0;
  renderList();

  try {
    // The FEHD index is local and instant. Show it before waiting on Photon
    // so a slow/offline public endpoint never leaves the list blank.
    const browseMode = !q.trim() && searchFiltersActive();
    const searchFilters = {
      district: state.search.district,
      type: state.search.type,
      category: state.search.category,
    };
    const official = await searchOfficialPlaces(q, searchFilters, browseMode);
    if (token !== searchToken) return;
    state.search.items = official.items;
    state.search.total = official.total;
    state.search.facets = official.facets;
    state.search.browse = browseMode;
    state.search.status = 'loading';
    renderList();

    if (browseMode) {
      state.search.hidden = 0;
      state.search.status = 'done';
      renderList();
      return;
    }

    try {
      // A good official match set is already complete; don't append the noisier
      // OSM results (and their duplicate chain branches). Fall back to Photon
      // only when the licence list has little or nothing for this query.
      if (official.items.length >= 8 || (searchFiltersActive() && official.total > 0)) {
        state.search.hidden = 0;
        state.search.status = 'done';
      } else {
        const result = await searchPlacesOnline(q, controller.signal);
        if (token !== searchToken) return;
        // Photon has no FEHD licence fields, so keep only the online results
        // that still match the district/type selected by the user.
        const onlineItems = result.items.filter(matchesSearchFilters);
        state.search.facets = mergeFacets(official.facets, facetsFromItems(result.items));
        state.search.items = mergeSearchItems(official.items, onlineItems);
        state.search.total = official.total + onlineItems.length;
        state.search.hidden = result.hidden;
        state.search.status = 'done';
      }
    } catch {
      if (token !== searchToken) return;
      // Keep the official results; only report an error when there is nothing
      // to show at all.
      state.search.status = official.items.length ? 'done' : 'error';
      if (!official.items.length) state.search.items = [];
    }
  } catch {
    if (token !== searchToken) return;
    state.search.status = 'error';
    state.search.items = [];
  } finally {
    clearTimeout(timer);
  }
  renderList();
}

async function searchOfficialPlaces(q, filters = {}, browseMode = false) {
  const rows = await loadFehdRows();
  const nq = normalizeSearch(q);
  const tokens = nq.split(' ').filter(Boolean);
  const browsing = browseMode || (!nq && searchFiltersActive());
  if (!rows.length) {
    return { items: [], total: 0, facets: { districts: [], types: [], categories: [] } };
  }
  if (!browsing && (!nq || !tokens.length)) {
    return { items: [], total: 0, facets: { districts: [], types: [], categories: [] } };
  }

  const matches = [];
  const districtMap = new Map();
  const typeMap = new Map();
  const categoryMap = new Map();
  for (const row of rows) {
    if (!browsing && !tokens.every((token) => row.hay.includes(token))) continue;
    // Facets describe the whole query, not just the currently filtered slice,
    // so the user can switch district/type/category without losing options.
    addSearchFacet(districtMap, row, 'district');
    addSearchFacet(typeMap, row, 'type');
    addSearchFacet(categoryMap, row, 'category');
    if (filters.district && searchFacetKey(row, 'district') !== filters.district) continue;
    if (filters.type && searchFacetKey(row, 'type') !== filters.type) continue;
    if (filters.category && searchFacetKey(row, 'category') !== filters.category) continue;
    let score = 0;
    if (!browsing) {
      score = 35;
      if (row.nameHay === nq) score = 150;
      else if (row.nameHay.startsWith(nq)) score = 120;
      else if (row.nameHay.includes(nq)) score = 100;
      else if (tokens.every((token) => row.nameHay.includes(token))) score = 75;
    }
    matches.push({ row, score });
  }

  const facets = mergeFacets({
    districts: [...districtMap.values()],
    types: [...typeMap.values()],
    categories: [...categoryMap.values()],
  }, {});
  if (browsing) {
    matches.sort((a, b) => a.row.nameHay.localeCompare(b.row.nameHay));
  } else {
    matches.sort((a, b) => b.score - a.score || a.row.nameHay.localeCompare(b.row.nameHay));
  }
  const limit = browsing ? APP.officialBrowseLimit : APP.officialSearchLimit;
  const items = matches.slice(0, limit).map((entry) => entry.row);
  return { items, total: matches.length, facets };
}

function searchSignature(item) {
  const name = item.nameHay || normalizeSearch(item.rawName || item.name || '');
  const area = normalizeSearch(
    item.districtEn || item.districtZh || item.district || item.rawAddress || item.addressEn || ''
  );
  return `${name}|${area}`;
}

function mergeSearchItems(official, online) {
  const out = [...official];
  const seen = new Set(out.map(searchSignature));
  for (const item of online) {
    if (out.length >= APP.searchTotalLimit) break;
    const key = searchSignature(item);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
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
  if (item.nameEn || item.nameZh) {
    return getLanguage() === 'en'
      ? (item.nameEn || item.nameZh)
      : (item.nameZh || item.nameEn);
  }
  const raw = item.rawName || '';
  if (getLanguage() !== 'en') return displayName(raw);
  const latin = raw.match(/[A-Za-z][A-Za-z0-9&'.,()\- ]*$/);
  if (latin && /[\u3400-\u9fff]/.test(raw) && latin[0].trim().length > 1) return latin[0].trim();
  return raw;
}

function placeAltName(item) {
  if (!item.nameEn || !item.nameZh) return '';
  if (normalizeSearch(item.nameEn) === normalizeSearch(item.nameZh)) return '';
  return getLanguage() === 'en' ? item.nameZh : item.nameEn;
}

const HAS_CJK = /[\u3400-\u9fff]/;

// Photon's street/area fields are usually bilingual ("茶果嶺道 Cha Kwo Ling
// Road"). Saved records from before the reverse-geocode fix are English-only,
// so keep a small fallback dictionary for districts, neighbourhoods and
// common roads to keep the location line Chinese-first.
const ZH_ADDRESS_TERMS = [
  ['Central and Western District', '中西區'], ['Wan Chai District', '灣仔區'],
  ['Eastern District', '東區'], ['Southern District', '南區'],
  ['Yau Tsim Mong District', '油尖旺區'], ['Sham Shui Po District', '深水埗區'],
  ['Kowloon City District', '九龍城區'], ['Wong Tai Sin District', '黃大仙區'],
  ['Kwun Tong District', '觀塘區'], ['Kwai Tsing District', '葵青區'],
  ['Tsuen Wan District', '荃灣區'], ['Tuen Mun District', '屯門區'],
  ['Yuen Long District', '元朗區'], ['North District', '北區'],
  ['Tai Po District', '大埔區'], ['Sha Tin District', '沙田區'],
  ['Sai Kung District', '西貢區'], ['Islands District', '離島區'],
  ['Cha Kwo Ling Road', '茶果嶺道'], ['Harcourt Road', '夏慤道'],
  ['Nathan Road', '彌敦道'], ['Hennessy Road', '軒尼詩道'],
  ["Queen's Road East", '皇后大道東'], ["Queen's Road Central", '皇后大道中'],
  ['Des Voeux Road', '德輔道'], ['Connaught Road', '干諾道'],
  ['Canton Road', '廣東道'], ['Salisbury Road', '梳士巴利道'],
  ['Austin Road', '柯士甸道'], ['Boundary Street', '界限街'],
  ['Prince Edward Road', '太子道'], ['Argyle Street', '亞皆老街'],
  ['Dundas Street', '登打士街'], ['Java Road', '渣華道'],
  ["King's Road", '英皇道'], ['Tsuen Wan Road', '荃灣路'],
  ['Yau Tong', '油塘'], ['Cha Kwo Ling', '茶果嶺'], ['Kwun Tong', '觀塘'],
  ['Tsim Sha Tsui', '尖沙咀'], ['Mong Kok', '旺角'], ['Causeway Bay', '銅鑼灣'],
  ['Central', '中環'], ['Admiralty', '金鐘'], ['Wan Chai', '灣仔'],
  ['Sheung Wan', '上環'], ['North Point', '北角'], ['Quarry Bay', '鰂魚涌'],
  ['Tai Koo', '太古'], ['Shau Kei Wan', '筲箕灣'], ['Chai Wan', '柴灣'],
  ['Aberdeen', '香港仔'], ['Stanley', '赤柱'], ['Repulse Bay', '淺水灣'],
  ['Kowloon Bay', '九龍灣'], ['Lam Tin', '藍田'], ['Sau Mau Ping', '秀茂坪'],
  ['Wong Tai Sin', '黃大仙'], ['Diamond Hill', '鑽石山'], ['San Po Kong', '新蒲崗'],
  ['Kowloon Tong', '九龍塘'], ['Ho Man Tin', '何文田'], ['Hung Hom', '紅磡'],
  ['To Kwa Wan', '土瓜灣'], ['Sham Shui Po', '深水埗'], ['Cheung Sha Wan', '長沙灣'],
  ['Lai Chi Kok', '荔枝角'], ['Mei Foo', '美孚'], ['Kwai Fong', '葵芳'],
  ['Tsuen Wan', '荃灣'], ['Sha Tin', '沙田'], ['Tai Wai', '大圍'],
  ['Ma On Shan', '馬鞍山'], ['Tseung Kwan O', '將軍澳'], ['Tuen Mun', '屯門'],
  ['Yuen Long', '元朗'], ['Tin Shui Wai', '天水圍'], ['Tai Po', '大埔'],
  ['Fanling', '粉嶺'], ['Sheung Shui', '上水'], ['Tung Chung', '東涌'],
  ['Cheung Chau', '長洲'], ['Mui Wo', '梅窩'], ['Hong Kong', '香港'],
].sort((a, b) => b[0].length - a[0].length);

function escapeRegex(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function localizeAddress(raw) {
  if (!raw) return '';
  const parts = String(raw).split(', ').map((part) => part.trim()).filter(Boolean);
  return parts
    .map((part) => {
      if (HAS_CJK.test(part)) {
        // "1 f 摩地道 Mody Road" / "茶果嶺道 Cha Kwo Ling Road": keep house
        // numbers and the Chinese name, drop the trailing Latin duplicate.
        const zh = part
          .replace(/\s+[A-Za-z][A-Za-z0-9&'.,()\- ]*$/, '')
          .replace(/^(\d+)\s*f\s+/i, '$1樓 ')
          .replace(/^g\/f\s+/i, '地下 ')
          .trim();
        return zh && HAS_CJK.test(zh) ? zh : part;
      }
      let out = part;
      for (const [en, zh] of ZH_ADDRESS_TERMS) {
        if (!out) break;
        out = out.replace(new RegExp(`\\b${escapeRegex(en)}\\b`, 'gi'), zh);
      }
      return out;
    })
    .join(', ');
}

const HK_DISTRICT_PAIRS = [
  ['中西區', 'central and western'], ['灣仔區', 'wan chai'], ['東區', 'eastern district'],
  ['南區', 'southern district'], ['油尖旺區', 'yau tsim mong'], ['深水埗區', 'sham shui po'],
  ['九龍城區', 'kowloon city'], ['黃大仙區', 'wong tai sin'], ['觀塘區', 'kwun tong'],
  ['葵青區', 'kwai tsing'], ['荃灣區', 'tsuen wan'], ['屯門區', 'tuen mun'],
  ['元朗區', 'yuen long'], ['北區', 'north district'], ['大埔區', 'tai po'],
  ['沙田區', 'sha tin'], ['西貢區', 'sai kung'], ['離島區', 'islands district'],
];

const AREA_DISTRICTS = [
  ['銅鑼灣', '灣仔區'], ['causeway bay', '灣仔區'], ['灣仔', '灣仔區'], ['wan chai', '灣仔區'],
  ['中環', '中西區'], ['central', '中西區'], ['上環', '中西區'], ['sheung wan', '中西區'], ['金鐘', '中西區'], ['admiralty', '中西區'],
  ['北角', '東區'], ['north point', '東區'], ['鰂魚涌', '東區'], ['quarry bay', '東區'], ['太古', '東區'], ['tai koo', '東區'],
  ['筲箕灣', '東區'], ['shau kei wan', '東區'], ['柴灣', '東區'], ['chai wan', '東區'],
  ['香港仔', '南區'], ['aberdeen', '南區'], ['赤柱', '南區'], ['stanley', '南區'], ['淺水灣', '南區'], ['repulse bay', '南區'],
  ['尖沙咀', '油尖旺區'], ['tsim sha tsui', '油尖旺區'], ['旺角', '油尖旺區'], ['mong kok', '油尖旺區'], ['油麻地', '油尖旺區'], ['yau ma tei', '油尖旺區'],
  ['深水埗', '深水埗區'], ['sham shui po', '深水埗區'], ['長沙灣', '深水埗區'], ['cheung sha wan', '深水埗區'], ['荔枝角', '深水埗區'], ['lai chi kok', '深水埗區'],
  ['九龍城', '九龍城區'], ['kowloon city', '九龍城區'], ['土瓜灣', '九龍城區'], ['to kwa wan', '九龍城區'], ['紅磡', '九龍城區'], ['hung hom', '九龍城區'], ['何文田', '九龍城區'], ['ho man tin', '九龍城區'],
  ['黃大仙', '黃大仙區'], ['wong tai sin', '黃大仙區'], ['鑽石山', '黃大仙區'], ['diamond hill', '黃大仙區'], ['新蒲崗', '黃大仙區'], ['san po kong', '黃大仙區'],
  ['觀塘', '觀塘區'], ['kwun tong', '觀塘區'], ['牛頭角', '觀塘區'], ['ngau tau kok', '觀塘區'], ['藍田', '觀塘區'], ['lam tin', '觀塘區'], ['油塘', '觀塘區'], ['yau tong', '觀塘區'], ['茶果嶺', '觀塘區'], ['cha kwo ling', '觀塘區'], ['九龍灣', '觀塘區'], ['kowloon bay', '觀塘區'],
  ['荃灣', '荃灣區'], ['tsuen wan', '荃灣區'], ['葵芳', '葵青區'], ['kwai fong', '葵青區'], ['葵涌', '葵青區'], ['kwai chung', '葵青區'],
  ['屯門', '屯門區'], ['tuen mun', '屯門區'], ['元朗', '元朗區'], ['yuen long', '元朗區'], ['天水圍', '元朗區'], ['tin shui wai', '元朗區'],
  ['大埔', '大埔區'], ['tai po', '大埔區'], ['粉嶺', '北區'], ['fanling', '北區'], ['上水', '北區'], ['sheung shui', '北區'],
  ['沙田', '沙田區'], ['sha tin', '沙田區'], ['大圍', '沙田區'], ['tai wai', '沙田區'], ['馬鞍山', '沙田區'], ['ma on shan', '沙田區'],
  ['將軍澳', '西貢區'], ['tseung kwan o', '西貢區'], ['西貢', '西貢區'], ['sai kung', '西貢區'],
  ['東涌', '離島區'], ['tung chung', '離島區'], ['長洲', '離島區'], ['cheung chau', '離島區'], ['梅窩', '離島區'], ['mui wo', '離島區'],
];

function districtOf(fav) {
  const text = `${fav?.district || ''} ${fav?.address || ''}`.toLowerCase();
  for (const [zh, en] of HK_DISTRICT_PAIRS) {
    if (text.includes(zh) || text.includes(en)) return zh;
  }
  for (const [area, zh] of AREA_DISTRICTS) {
    if (text.includes(area)) return zh;
  }
  return '';
}

function placeAddress(item) {
  if (item.addressEn || item.addressZh) {
    return getLanguage() === 'en'
      ? (item.addressEn || item.addressZh)
      : (item.addressZh || item.addressEn);
  }
  const raw = item.rawAddress || '';
  if (getLanguage() !== 'en') return localizeAddress(raw);
  return raw
    .split(', ')
    .map((part) => part.replace(/^[\u3400-\u9fff][^A-Za-z]*\s+/, '').trim() || part)
    .join(', ');
}

function placeDistrict(item) {
  if (item.districtEn || item.districtZh) {
    return getLanguage() === 'en'
      ? (item.districtEn || item.districtZh)
      : (item.districtZh || item.districtEn);
  }
  const raw = item.district || '';
  if (getLanguage() !== 'en') return localizeAddress(raw);
  return raw.replace(/^[\u3400-\u9fff][^A-Za-z]*\s+/, '').trim();
}


function photonUrl(q, bbox, limit) {
  const params = new URLSearchParams({
    q,
    limit: String(limit),
    bbox: `${bbox.west},${bbox.south},${bbox.east},${bbox.north}`,
    // "default" gives the local (usually bilingual, Chinese-first) names,
    // unlike "en" which strips them down to the Latin transliteration.
    lang: 'default',
  });
  APP.searchOsmTags.forEach((tag) => params.append('osm_tag', tag));
  return `${APP.photonSearch}/?${params.toString()}`;
}

function subBoxes(bbox) {
  const steps = 3;
  const dLng = (bbox.east - bbox.west) / steps;
  const dLat = (bbox.north - bbox.south) / steps;
  const pad = 0.008;
  const boxes = [];
  for (let i = 0; i < steps; i += 1) {
    for (let j = 0; j < steps; j += 1) {
      const west = bbox.west + i * dLng;
      const south = bbox.south + j * dLat;
      boxes.push({
        west: west - pad,
        east: west + dLng + pad,
        south: south - pad,
        north: south + dLat + pad,
      });
    }
  }
  return boxes;
}

async function searchPlacesOnline(q, signal) {
  const bbox = APP.bounds;
  const seen = new Set();
  const items = [];
  let hidden = 0;

  const ingest = (features) => {
    for (const feature of features || []) {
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
  };

  const first = await fetch(photonUrl(q, bbox, APP.searchLimit), { signal });
  if (!first.ok) throw new Error(`search ${first.status}`);
  const firstJson = await first.json();
  const firstFeatures = firstJson?.features || [];
  ingest(firstFeatures);

  // Photon caps a single query. If the bbox-wide query is full, split it into
  // four overlapping quadrants and merge, otherwise a generic query ("restaurant")
  // silently stops at the first page and looks like the map is missing places.
  if (firstFeatures.length >= APP.searchLimit - 5) {
    const results = await Promise.all(subBoxes(bbox).map(async (box) => {
      try {
        const res = await fetch(photonUrl(q, box, APP.searchSplitLimit), { signal });
        if (!res.ok) return [];
        const json = await res.json();
        return json?.features || [];
      } catch {
        return [];
      }
    }));
    results.forEach(ingest);
  }

  return { items, hidden };
}

function categoryLabel(item) {
  if (item.typeZh || item.typeEn) {
    return getLanguage() === 'en'
      ? (item.typeEn || item.typeZh)
      : (item.typeZh || item.typeEn);
  }
  const key = `search.cat.${item.category}`;
  const label = t(key);
  return label === key ? t('search.cat.restaurant') : label;
}

function renderSearchResults() {
  const list = $('#placeList');
  const count = $('#countLabel');
  const { items, status, query } = state.search;
  buildChips();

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
    const message = searchFiltersActive()
      ? t('search.emptyFilter', { q: query.trim() })
      : state.search.hidden
        ? t('search.emptyLocal', { q: query.trim(), n: state.search.hidden })
        : t('search.empty', { q: query.trim() });
    list.innerHTML = `<li class="no-results">${escapeHtml(message)}</li>`;
    return;
  }

  const total = state.search.total || items.length;
  if (status === 'loading') {
    count.textContent = t('search.loadingMore', { n: items.length });
  } else if (total > items.length) {
    count.textContent = t('search.countMore', { n: total, m: items.length });
  } else {
    count.textContent = t('search.count', { n: items.length });
  }

  list.innerHTML = items.map((item, index) => {
    const color = APP.cuisineColors[item.cuisine] || APP.cuisineColors.other;
    const saved = hasCoordinates(item) && state.favorites.some(
      (fav) => Math.abs(Number(fav.lat) - item.lat) < 1e-5 && Math.abs(Number(fav.lon) - item.lng) < 1e-5
    );
    const alt = placeAltName(item);
    return `
      <li class="place-card search-card" data-index="${index}" tabindex="0" role="button">
        <i class="card-dot" style="background:${color}"></i>
        <div class="card-main">
          <h3>${escapeHtml(placeName(item))}</h3>
          ${alt ? `<p class="card-alt">${escapeHtml(alt)}</p>` : ''}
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

async function lookupAlsCoordinates(query) {
  if (!query) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);
  try {
    const url = `https://www.als.gov.hk/lookup?${new URLSearchParams({ q: query, n: '1' })}`;
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return null;
    const data = await res.json();
    const best = data?.SuggestedAddress?.[0];
    const info = best?.Address?.PremisesAddress?.GeospatialInformation;
    const score = Number(best?.ValidationInformation?.Score) || 0;
    const lat = Number(info?.Latitude);
    const lng = Number(info?.Longitude);
    if (score >= 50 && Number.isFinite(lat) && Number.isFinite(lng)) return { lat, lng };
    return null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function lookupPhotonCoordinates(item) {
  const names = [item.nameEn, item.nameZh].filter(Boolean);
  for (const name of names) {
    const query = [name, item.districtEn].filter(Boolean).join(' ');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7000);
    try {
      const res = await fetch(photonUrl(query, APP.bounds, 5), { signal: controller.signal });
      if (!res.ok) continue;
      const data = await res.json();
      for (const feature of data?.features || []) {
        const coords = feature.geometry?.coordinates || [];
        const p = feature.properties || {};
        if (!isHongKongPlace(p, coords[1], coords[0])) continue;
        if (!Number.isFinite(coords[0]) || !Number.isFinite(coords[1])) continue;
        return { lat: coords[1], lng: coords[0] };
      }
    } catch {
      // Try the other language name / next source.
    } finally {
      clearTimeout(timer);
    }
  }
  return null;
}

async function ensureCoordinates(item) {
  if (!item) return null;
  if (hasCoordinates(item)) return item;
  if (item.geoPromise) return item.geoPromise;
  item.geoPromise = (async () => {
    for (const address of [item.addressEn, item.addressZh].filter(Boolean)) {
      const coords = await lookupAlsCoordinates(address);
      if (coords) {
        item.lat = coords.lat;
        item.lng = coords.lng;
        return item;
      }
    }
    const fallback = await lookupPhotonCoordinates(item);
    if (fallback) {
      item.lat = fallback.lat;
      item.lng = fallback.lng;
      return item;
    }
    return null;
  })();
  return item.geoPromise;
}

async function previewSearchResult(item) {
  if (!item) return;
  if (!hasCoordinates(item)) {
    showToast(t('search.locating'), 1400);
    const located = await ensureCoordinates(item);
    if (!located) {
      showToast(t('search.noPin'));
      return;
    }
  }
  if (!state.preview) {
    state.previewDockExpanded = $('#dock').classList.contains('expanded');
  }
  state.preview = item;
  const markerLabel = t('preview.viewing', { name: placeName(item) });
  state.map?.showPickMarker(item.lat, item.lng, markerLabel);
  if (!state.map?.isReady) state.pendingMarker = { lat: item.lat, lng: item.lng, label: markerLabel };
  setDockExpanded(false);
  document.body.classList.add('previewing');
  $('#placeSheet').hidden = false;
  openSheet();
  renderPlaceSheet();
  // Leave the pin in the part of the map the sheet does not cover.
  const sheetHeight = $('#placeSheet').getBoundingClientRect().height;
  const focus = {
    lat: item.lat,
    lng: item.lng,
    range: 380,
    pitch: -52,
    offsetYPx: Math.round(sheetHeight / 2),
  };
  state.map?.focusOn(focus.lat, focus.lng, focus);
  // If the user searches while the 3D tiles are still booting, remember the
  // target and apply it as soon as the map becomes ready.
  if (!state.map?.isReady) state.pendingFocus = focus;

}

function exitPreview() {
  if (!state.preview) return;
  previewToken += 1;
  // Closing the sheet leaves the camera where it is: the user keeps the
  // restaurant in view and simply gets the map controls back.
  state.map?.clearPickMarker();
  state.pendingFocus = null;
  state.pendingMarker = null;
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
  const mapsQuery = hasCoordinates(item)
    ? `${item.lat},${item.lng}`
    : [name, placeAddress(item)].filter(Boolean).join(' ');
  links.push({
    href: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(mapsQuery)}`,
    label: t('sheet.maps'),
  });
  return links;
}

function renderPlaceSheet() {
  const item = state.preview;
  if (!item) return;
  $('#sheetKicker').textContent = t(item.source === 'fehd' ? 'sheet.kickerOfficial' : 'sheet.kickerOsm');
  const sheetName = placeName(item);
  const sheetAlt = placeAltName(item);
  $('#sheetName').textContent = sheetAlt ? `${sheetName} · ${sheetAlt}` : sheetName;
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
    { key: 'sheet.area', html: value(placeDistrict(item)) },
    { key: 'sheet.price', html: value(price) },
    { key: 'sheet.rating', html: value(rating) },
    { key: 'sheet.address', html: value(placeAddress(item)), wide: true },
    { key: 'sheet.coords', html: hasCoordinates(item) ? `${item.lat.toFixed(5)}, ${item.lng.toFixed(5)}` : null },
  ];
  if (item.licNo) facts.push({ key: 'sheet.license', html: value(item.licNo) });
  if (phone) facts.push({ key: 'sheet.phone', html: value(phone) });
  if (hours) facts.push({ key: 'sheet.hours', html: value(hours), wide: true });

  // Unknown fields are omitted rather than filling a compact sheet with
  // repeated "Not provided" rows. The source note explains what is missing.
  $('#sheetFacts').innerHTML = facts
    .filter((fact) => fact.html !== null)
    .map((fact) => {
      const cls = `sheet-fact${fact.wide ? ' is-wide' : ''}`;
      return `<div class="${cls}"><dt>${escapeHtml(t(fact.key))}</dt><dd>${fact.html}</dd></div>`;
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

  $('#sheetNote').textContent = t(item.source === 'fehd' ? 'sheet.noteOfficial' : 'sheet.note');
}

function savePreviewedPlace() {
  const item = state.preview;
  if (!item) return;
  saveSearchResult(item);
}

async function saveSearchResult(item) {
  if (!item) return;
  let point = null;
  if (hasCoordinates(item)) {
    point = { lat: item.lat, lng: item.lng };
  } else {
    showToast(t('search.locating'), 1400);
    const located = await ensureCoordinates(item);
    if (located) point = { lat: item.lat, lng: item.lng };
    else showToast(t('search.noPin'));
  }
  openForm({ point });
  state.formSearchItem = item;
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

function renderPhotoDraft() {
  const img = $('#photoPreview');
  const remove = $('#photoRemove');
  if (!img || !remove) return;
  const has = isImageDataUrl(state.imageDraft);
  img.hidden = !has;
  remove.hidden = !has;
  if (has) img.src = state.imageDraft;
  else img.removeAttribute('src');
}

function compressPhoto(file) {
  return new Promise((resolve, reject) => {
    if (!file || !file.type.startsWith('image/')) {
      reject(new Error('not an image'));
      return;
    }
    const objectUrl = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      try {
        const max = 900;
        const scale = Math.min(1, max / Math.max(image.naturalWidth, image.naturalHeight));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#10141a';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
        let data = canvas.toDataURL('image/jpeg', 0.72);
        if (data.length > 320000) data = canvas.toDataURL('image/jpeg', 0.55);
        resolve(data);
      } catch (error) {
        reject(error);
      } finally {
        URL.revokeObjectURL(objectUrl);
      }
    };
    image.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('decode failed'));
    };
    image.src = objectUrl;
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
  state.formSearchItem = null;
  state.ratingDraft = 0;
  state.imageDraft = null;
  setDraftRating(0);
  const photoInput = $('#photoInput');
  if (photoInput) photoInput.value = '';
  renderPhotoDraft();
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
      $('#addressInput').value = placeAddress({ rawAddress: fav.address || '' });
      $('#cuisineInput').value = fav.cuisine || APP.cuisines[0];
      $('#priceInput').value = fav.priceBand || '';
      $('#reviewInput').value = fav.review || '';
      $('#linksInput').value = fav.links || '';
      const emojiInput = $('#emojiInput');
      if (emojiInput) emojiInput.value = fav.emoji || '';
      state.imageDraft = isImageDataUrl(fav.image) ? fav.image : null;
      renderPhotoDraft();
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
    emoji: $('#emojiInput')?.value.trim() || '',
    image: state.imageDraft,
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
  const meta = state.formSearchItem || existing || {};
  const record = {
    id,
    ...payload,
    source: meta.source || '',
    nameEn: meta.nameEn || '',
    nameZh: meta.nameZh || '',
    addressEn: meta.addressEn || '',
    addressZh: meta.addressZh || '',
    districtEn: meta.districtEn || '',
    districtZh: meta.districtZh || '',
    typeEn: meta.typeEn || '',
    typeZh: meta.typeZh || '',
    licNo: meta.licNo || '',
    osmId: meta.osmId || '',
    osmType: meta.osmType || '',
    category: meta.category || '',
    tags: meta.tags || null,
    district: districtOf({ district: existing?.district, address: payload.address }) || existing?.district || placeDistrict(meta) || '',
    lat: state.pendingPick ? state.pendingPick.lat : existing?.lat ?? null,
    lon: state.pendingPick ? state.pendingPick.lng : existing?.lon ?? null,
    createdAt: existing?.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  const index = state.favorites.findIndex((item) => item.id === id);
  if (index >= 0) state.favorites[index] = record;
  else state.favorites.unshift(record);

  if (!persistFavorites()) return;
  closeModal('formModal');
  state.pendingPick = null;
  state.formSearchItem = null;
  showToast(t('toast.saved'));

  syncMap();
  if (Number.isFinite(Number(record.lat))) {
    state.map?.focusOn(Number(record.lat), Number(record.lon), { range: 520, pitch: -70 });
    state.map?.setActive(id);
    state.selectedId = id;
  }
  setDockExpanded(false);
}

async function normalizeSavedAddresses() {
  const candidates = state.favorites.filter((fav) => (
    fav.address
    && !HAS_CJK.test(fav.address)
    && Number.isFinite(Number(fav.lat))
    && Number.isFinite(Number(fav.lon))
  )).slice(0, 12);
  let changed = false;
  for (const fav of candidates) {
    const found = await reverseGeocode(Number(fav.lat), Number(fav.lon));
    if (found?.address && HAS_CJK.test(found.address)) {
      fav.address = found.address;
      fav.district = districtOf({ address: found.address }) || fav.district || '';
      changed = true;
    }
  }
  if (!changed) return;
  persistFavorites();
  syncMap();
  if (!$('#detailModal').classList.contains('hidden')) openDetail($('#detailModal').dataset.id);
}

function persistFavorites() {
  try {
    saveFavorites(state.favorites);
  } catch {
    showToast(t('toast.storageFull'));
    return false;
  }
  renderList();
  return true;
}

/* ------------------------------------------------------------------ */
/* Detail                                                             */
/* ------------------------------------------------------------------ */

function favoriteSourceLabel(fav) {
  if (fav.source === 'fehd') return t('detail.sourceFehd');
  if (fav.source === 'osm') return t('detail.sourceOsm');
  return t('detail.sourceManual');
}

function openDetail(id) {
  const fav = state.favorites.find((item) => item.id === id);
  if (!fav) return;
  state.selectedId = id;

  const color = APP.cuisineColors[fav.cuisine] || APP.cuisineColors.other;
  const hasCoords = Number.isFinite(Number(fav.lat)) && Number.isFinite(Number(fav.lon));
  const officialName = [fav.nameZh, fav.nameEn].filter(Boolean).join(' · ');
  const rows = [
    [t('detail.district'), placeDistrict(fav) || districtOf(fav) || '—'],
    [t('detail.source'), favoriteSourceLabel(fav)],
    ...(officialName ? [[t('detail.officialName'), officialName]] : []),
    [t('detail.category'), categoryLabel(fav) || '—'],
    [t('detail.cuisine'), cuisineLabel(fav.cuisine)],
    [t('detail.price'), priceLabel(fav.priceBand)],
    [t('detail.rating'), fav.rating ? `${stars(fav.rating)}` : t('list.noRating')],
    [t('detail.review'), fav.review || t('list.noReview')],
    ...(fav.licNo ? [[t('detail.license'), fav.licNo]] : []),
    [t('detail.coords'), hasCoords ? `${Number(fav.lat).toFixed(5)}, ${Number(fav.lon).toFixed(5)}` : '—'],
  ];

  const media = isImageDataUrl(fav.image)
    ? `<img class="detail-photo" src="${escapeHtml(fav.image)}" alt="" />`
    : `<i class="detail-dot" style="background:${color}"></i>`;
  const title = `${fav.emoji ? `${fav.emoji} ` : ''}${fav.name}`;
  const linkItem = { ...fav, rawName: fav.name, rawAddress: fav.address || '', lng: fav.lon };
  const links = [];
  if (fav.links && isHttpUrl(fav.links)) {
    links.push({ href: fav.links, label: t('detail.openLink') });
  }
  for (const link of placeLinks(linkItem)) {
    if (!links.some((existing) => existing.href === link.href)) links.push(link);
  }

  $('#detailContent').innerHTML = `
    <div class="detail-hero">
      ${media}
      <div>
        <h3>${escapeHtml(title)}</h3>
        <p>${escapeHtml(localizeAddress(fav.address) || t('list.noAddress'))}</p>
      </div>
    </div>
    <dl class="detail-rows">
      ${rows.map(([label, value]) => `
        <div class="detail-row">
          <dt>${escapeHtml(label)}</dt>
          <dd>${escapeHtml(value)}</dd>
        </div>`).join('')}
    </dl>
    <div class="detail-links">
      ${links.map((link) => `<a class="detail-link" href="${escapeHtml(link.href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(link.label)} ↗</a>`).join('')}
    </div>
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
    const url = `${APP.photonReverse}?lat=${lat}&lon=${lng}&limit=1&lang=default`;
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
    return { address, name: p.name || '', district: p.district || p.city || p.locality || '' };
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
    $('#addressInput').value = placeAddress({ rawAddress: found.address });
  }
}

/* ------------------------------------------------------------------ */
/* Settings                                                           */
/* ------------------------------------------------------------------ */

const THEMES = ['paper', 'celadon', 'porcelain'];

function applyTheme(theme) {
  const next = THEMES.includes(theme) ? theme : 'paper';
  document.documentElement.dataset.theme = next;
  return next;
}

function renderSettings() {
  $('#langSegmented').querySelectorAll('button').forEach((button) => {
    button.classList.toggle('is-active', button.dataset.lang === getLanguage());
  });
  $('#themeSegmented').querySelectorAll('button').forEach((button) => {
    const active = button.dataset.theme === (state.settings.theme || 'paper');
    button.setAttribute('aria-pressed', String(active));
  });
  $('#detailSegmented').querySelectorAll('button').forEach((button) => {
    button.classList.toggle('is-active', button.dataset.detail === state.settings.detail);
  });
  $('#engineSegmented')?.querySelectorAll('button').forEach((button) => {
    button.classList.toggle('is-active', button.dataset.engine === (state.settings.engine || 'auto'));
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
  renderLabelsButton();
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

  // Search filters (district / licence type / category) are independent from
  // the favourite-list filters.
  const searchFilterPanel = $('#searchFilterPanel') || $('#filterPanel');
  const favFilterPanel = $('#favFilterPanel');

  $('#filterBtn').addEventListener('click', () => {
    if (!searchFilterPanel) return;
    const willOpen = searchFilterPanel.hidden;
    searchFilterPanel.hidden = !willOpen;
    if (willOpen && favFilterPanel) favFilterPanel.hidden = true;
    if (willOpen && $('#favFilterBtn')) {
      $('#favFilterBtn').classList.remove('is-on');
      $('#favFilterBtn').setAttribute('aria-expanded', 'false');
    }
    $('#filterBtn').setAttribute('aria-expanded', String(willOpen));
    $('#filterBtn').classList.toggle('is-on', willOpen);
    if (willOpen) {
      buildSearchChips();
      if (!searchActive()) loadBrowseFacets();
      setDockExpanded(true);
    }
  });

  $('#favFilterBtn')?.addEventListener('click', () => {
    if (!favFilterPanel) return;
    const willOpen = favFilterPanel.hidden;
    favFilterPanel.hidden = !willOpen;
    if (willOpen && searchFilterPanel) {
      searchFilterPanel.hidden = true;
      $('#filterBtn').classList.remove('is-on');
      $('#filterBtn').setAttribute('aria-expanded', 'false');
    }
    $('#favFilterBtn').setAttribute('aria-expanded', String(willOpen));
    $('#favFilterBtn').classList.toggle('is-on', willOpen);
    if (willOpen) {
      buildFavoriteChips();
      setDockExpanded(true);
    }
  });

  const searchKindMap = {
    searchDistrict: 'district',
    searchType: 'type',
    searchCategory: 'category',
  };
  ['districtChips', 'typeChips', 'categoryChips'].forEach((id) => {
    const row = document.getElementById(id);
    if (!row) return;
    row.addEventListener('click', (event) => {
      const chip = event.target.closest('.chip');
      if (!chip) return;
      const field = searchKindMap[chip.dataset.kind];
      if (!field) return;
      clearTimeout(searchTimer);
      state.search[field] = chip.dataset.value;
      state.search.browse = !searchActive() && searchFiltersActive();
      buildSearchChips();
      if (searchActive()) {
        runSearch(state.search.query.trim());
      } else if (searchFiltersActive()) {
        runSearch('');
      } else {
        state.search.items = [];
        state.search.total = 0;
        state.search.status = 'idle';
        renderList();
      }
    });
  });

  ['cuisineChips', 'ratingChips', 'priceChips'].forEach((id) => {
    const row = document.getElementById(id);
    if (!row) return;
    row.addEventListener('click', (event) => {
      const chip = event.target.closest('.chip');
      if (!chip) return;
      const kind = chip.dataset.kind;
      const value = chip.dataset.value;
      state.filters[kind] = kind === 'rating' ? Number(value) : value;
      buildFavoriteChips();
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
  $('#previewBackBtn').addEventListener('click', () => exitPreview());
  $('#sheetClose').addEventListener('click', () => peekSheet());
  $('#sheetExit').addEventListener('click', () => peekSheet());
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
  $('#themeSegmented').addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (!button) return;
    state.settings.theme = applyTheme(button.dataset.theme);
    saveSettings(state.settings);
    renderSettings();
  });
  $('#detailSegmented').addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (!button) return;
    state.settings.detail = button.dataset.detail;
    saveSettings(state.settings);
    state.map?.setQuality(state.settings.detail);
    renderSettings();
  });
  $('#engineSegmented')?.addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (!button) return;
    state.settings.engine = button.dataset.engine;
    saveSettings(state.settings);
    state.map?.setEngine(state.settings.engine);
    if (state.settings.engine === '3d') showToast(t('map.liteOff'));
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

  const sortSelect = $('#sortSelect');
  if (sortSelect) {
    sortSelect.addEventListener('change', (event) => {
      state.filters.sort = event.target.value;
      renderList();
    });
  }

  const labelsBtn = $('#labelsBtn');
  if (labelsBtn) {
    labelsBtn.addEventListener('click', () => {
      if (!state.favorites.length) {
        showToast(t('toast.nothingToShow'));
        return;
      }
      state.settings.labels = state.settings.labels === false;
      saveSettings(state.settings);
      state.map?.setLabelsVisible(state.settings.labels);
      renderLabelsButton();
      showToast(t(state.settings.labels ? 'toast.labelsOn' : 'toast.labelsOff'));
    });
  }

  const photoInput = $('#photoInput');
  if (photoInput) photoInput.addEventListener('change', async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      state.imageDraft = await compressPhoto(file);
      renderPhotoDraft();
    } catch {
      state.imageDraft = null;
      renderPhotoDraft();
      showToast(t('form.photoError'));
    }
  });

  const photoRemove = $('#photoRemove');
  if (photoRemove) photoRemove.addEventListener('click', () => {
    state.imageDraft = null;
    const input = $('#photoInput');
    if (input) input.value = '';
    renderPhotoDraft();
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
  state.settings.engine = state.settings.engine || 'auto';
  const map = new FoodMap3D($('#map'), {
    onSelect: (id) => openDetail(id),
    onPick: (point) => handleMapPick(point),
    onStatus: ({ phase, percent }) => {
      if (phase === 'lite') {
        renderSettings();
        return;
      }
      if (phase === 'liteOff') return;
      const overlay = $('#mapOverlay');
      const label = $('#mapOverlayText');
      const fill = $('#mapOverlayFill');
      const retry = $('#mapRetryBtn');
      if (!overlay || !label || !fill) return;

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
        if (state.pendingFocus) {
          const focus = state.pendingFocus;
          state.pendingFocus = null;
          map.focusOn(focus.lat, focus.lng, focus);
        }
        if (state.pendingMarker) {
          const marker = state.pendingMarker;
          state.pendingMarker = null;
          map.showPickMarker(marker.lat, marker.lng, marker.label);
        }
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

  map.setEngine(state.settings.engine || 'auto');
  map.setQuality(state.settings.detail);
  map.setLabelsVisible(state.settings.labels !== false);
  renderLabelsButton();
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
state.settings.theme = applyTheme(state.settings.theme);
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
setTimeout(normalizeSavedAddresses, 1400);

// Default dock state: open on wide screens, collapsed on phones.
setDockExpanded(window.innerWidth >= 760);
