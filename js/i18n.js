// Minimal two-language layer: Traditional Chinese (Hong Kong) and English.
// Strings are flat keys so look-ups stay cheap and greppable.

const STRINGS = {
  en: {
    'app.title': 'HK Food Map',
    'app.subtitle': 'Your favourite food spots, in 3D',

    'nav.settings': 'Settings',
    'nav.language': 'Language',

    'search.placeholder': 'Search Hong Kong restaurants, dishes or districts…',
    'search.filters': 'Filter',
    'search.results': 'Search results',
    'search.loading': 'Searching Hong Kong…',
    'search.empty': 'No restaurant found for “{q}”',
    'search.emptyLocal': 'Nothing in Hong Kong matches “{q}” ({n} results outside HK were hidden)',
    'search.error': 'Search failed — check your connection.',
    'search.count': '{n} restaurants',
    'search.save': 'Save',
    'search.saved': 'Saved',
    'search.source': 'Restaurant data © OpenStreetMap contributors (Photon)',
    'search.cat.restaurant': 'Restaurant',
    'search.cat.fast_food': 'Fast food',
    'search.cat.cafe': 'Café',

    'sheet.kicker': 'Online details · OpenStreetMap',
    'sheet.close': 'Close',
    'sheet.category': 'Category',
    'sheet.area': 'District',
    'sheet.price': 'Price',
    'sheet.rating': 'Rating',
    'sheet.address': 'Address',
    'sheet.coords': 'Coordinates',
    'sheet.phone': 'Phone',
    'sheet.hours': 'Opening hours',
    'sheet.website': 'Website',
    'sheet.maps': 'Google Maps',
    'sheet.unknown': 'Not provided',
    'sheet.noAddress': 'No address',
    'sheet.note': 'Price and rating are rarely recorded in OpenStreetMap. The links below open OpenRice and Google Maps for current details.',
    'sheet.exit': 'Back to free view',
    'sheet.save': 'Save this place',
    'search.clear': 'Clear filters',

    'dock.add': 'Add a place',
    'dock.listTitle': 'Saved places',
    'dock.count': '{n} saved',
    'dock.emptyTitle': 'Nothing saved yet',
    'dock.emptyBody': 'Long-press the map for 1.5 seconds, or tap “Add a place” to pin your first restaurant.',
    'dock.noResults': 'No saved place matches these filters.',

    'list.view': 'Details',
    'list.noAddress': 'No address yet',
    'list.noRating': 'Unrated',
    'list.uncategorised': 'Uncategorised',
    'list.priceUnset': 'Price not set',
    'list.noReview': 'No note yet',

    'filter.cuisine': 'Cuisine',
    'filter.cuisineAll': 'All cuisines',
    'filter.rating': 'Rating',
    'filter.ratingAny': 'Any rating',
    'filter.rating5': '5 stars',
    'filter.rating4': '4 stars and up',
    'filter.rating3': '3 stars and up',
    'filter.price': 'Price',
    'filter.priceAny': 'Any price',

    'cuisine.cafe': 'Café',
    'cuisine.chinese': 'Chinese',
    'cuisine.japanese': 'Japanese',
    'cuisine.western': 'Western',
    'cuisine.street': 'Street food',
    'cuisine.dessert': 'Dessert',
    'cuisine.other': 'Other',

    'price.$': 'Budget',
    'price.$$': 'Mid-range',
    'price.$$$': 'Premium',
    'price.unset': 'Price not set',

    'form.addTitle': 'Add a food spot',
    'form.editTitle': 'Edit this place',
    'form.name': 'Restaurant name',
    'form.namePlaceholder': 'e.g. Lin Heung Tea House',
    'form.address': 'Address / district',
    'form.addressPlaceholder': 'Street, building, neighbourhood',
    'form.pick': 'Pick on the 3D map',
    'form.notPicked': 'No point picked yet',
    'form.picked': 'Pinned at {lat}, {lng}',
    'form.cuisine': 'Cuisine',
    'form.cuisineChoose': 'Choose a cuisine',
    'form.price': 'Price range',
    'form.priceChoose': 'Choose a price range',
    'form.rating': 'Your rating',
    'form.review': 'Note, optional',
    'form.reviewPlaceholder': 'What did you eat? Worth going back?',
    'form.links': 'External link, optional',
    'form.linksPlaceholder': 'OpenRice / Google Maps / website',
    'form.save': 'Save place',
    'form.cancel': 'Cancel',

    'detail.title': 'Place details',
    'detail.name': 'Name',
    'detail.address': 'Address',
    'detail.cuisine': 'Cuisine',
    'detail.price': 'Price',
    'detail.rating': 'Rating',
    'detail.review': 'Note',
    'detail.coords': 'Coordinates',
    'detail.openLink': 'Open link',
    'detail.flyTo': 'Show on map',
    'detail.edit': 'Edit',
    'detail.delete': 'Delete',
    'detail.deleteConfirm': 'Delete “{name}”? This cannot be undone.',

    'pick.banner': 'Pick mode · long-press the map for 1.5 seconds to drop a pin',
    'pick.cancel': 'Cancel',
    'pick.toast': 'Pin dropped at {lat}, {lng}',

    'map.hint': 'Left-drag or one finger orbits · right-drag or two fingers pans · long-press to pin',
    'map.loading': 'Loading the 3D map…',
    'map.streaming': 'Streaming 3D tiles {percent}%',
    'map.error': 'The 3D map could not load. Check your connection and try again.',
    'map.retry': 'Retry',
    'map.mode2d': '2D',
    'map.mode3d': '3D',
    'map.modeToggle': 'Toggle 2D / 3D view',
    'map.mode2dOn': '2D top view on',
    'map.mode3dOn': 'Back to 3D view',

    'map.zoomIn': 'Zoom in',
    'map.zoomOut': 'Zoom out',
    'map.reset': 'Back to the whole territory',
    'map.north': 'Reset the compass to north',

    'settings.title': 'Settings',
    'settings.language': 'Language',
    'settings.languageHint': 'The interface switches instantly. Your saved places are not affected.',
    'settings.langEnglish': 'English',
    'settings.langChinese': '繁體中文',
    'settings.mapDetail': '3D map detail',
    'settings.mapDetailHint': 'Higher detail loads more tiles. Use Performance on mobile data.',
    'settings.detail.performance': 'Performance',
    'settings.detail.balanced': 'Balanced',
    'settings.detail.high': 'High detail',
    'settings.data': 'Your data',
    'settings.dataHint': 'All places are stored on this device only — nothing is uploaded.',
    'settings.clear': 'Delete all saved places',
    'settings.clearConfirm': 'This removes every saved place on this device. Continue?',
    'settings.install': 'Install app',
    'settings.installHint': 'Add it to your home screen for a full-screen map.',
    'settings.installBtn': 'Install app',
    'settings.installed': 'Installed',
    'settings.installIos': 'On iPhone or iPad: tap Share, then “Add to Home Screen”.',
    'settings.installManual': 'Open the browser menu and choose “Install app” or “Add to Home Screen”.',

    'settings.about': 'Credits',
    'settings.aboutText': '3D map data © Lands Department, HKSARG. Address lookup uses OpenStreetMap data © contributors. Rendered with CesiumJS.',
    'settings.version': 'Version',
    'settings.close': 'Done',

    'toast.saved': 'Saved to this device.',
    'toast.deleted': 'Deleted “{name}”.',
    'toast.cleared': 'All saved places were removed.',
    'toast.pickHint': 'Long-press the map for 1.5 seconds to drop a pin.',
    'toast.addressLookupFailed': 'Could not look up the address, but the pin was saved.',
    'toast.nothingToShow': 'No saved place to show on the map.'
  },

  'zh-HK': {
    'app.title': '香港搵食地圖',
    'app.subtitle': '記低心水餐廳，用三維地圖慢慢睇',

    'nav.settings': '設定',
    'nav.language': '語言',

    'search.placeholder': '搜尋香港餐廳、菜式或地區…',
    'search.filters': '篩選',
    'search.results': '搜尋結果',
    'search.loading': '搜尋香港餐廳中…',
    'search.empty': '搵唔到「{q}」相關餐廳',
    'search.emptyLocal': '香港境內搵唔到「{q}」（已略去 {n} 個香港以外結果）',
    'search.error': '搜尋失敗，請檢查網絡。',
    'search.count': '{n} 間餐廳',
    'search.save': '收藏',
    'search.saved': '已收藏',
    'search.source': '餐廳資料 © OpenStreetMap 貢獻者（Photon）',
    'search.cat.restaurant': '餐廳',
    'search.cat.fast_food': '快餐',
    'search.cat.cafe': '咖啡店',

    'sheet.kicker': '網上資料 · OpenStreetMap',
    'sheet.close': '關閉',
    'sheet.category': '類別',
    'sheet.area': '地區',
    'sheet.price': '價位',
    'sheet.rating': '評分',
    'sheet.address': '地址',
    'sheet.coords': '座標',
    'sheet.phone': '電話',
    'sheet.hours': '營業時間',
    'sheet.website': '網站',
    'sheet.maps': 'Google 地圖',
    'sheet.unknown': '未提供',
    'sheet.noAddress': '暫無地址',
    'sheet.note': 'OpenStreetMap 多數餐廳冇記錄價位同評分，下面嘅連結可以去 OpenRice 同 Google 地圖睇最新資料。',
    'sheet.exit': '返回自由視角',
    'sheet.save': '收藏這個地點',
    'search.clear': '清除篩選',

    'dock.add': '加地點',
    'dock.listTitle': '已收藏地點',
    'dock.count': '已收藏 {n} 個',
    'dock.emptyTitle': '仲未有心水地點',
    'dock.emptyBody': '在地圖上長按 1.5 秒，或者按「加地點」，就釘低第一間餐廳。',
    'dock.noResults': '冇地點符合而家嘅篩選條件。',

    'list.view': '詳情',
    'list.noAddress': '未填地址',
    'list.noRating': '未評分',
    'list.uncategorised': '未分類',
    'list.priceUnset': '未設價位',
    'list.noReview': '未有食記',

    'filter.cuisine': '菜式',
    'filter.cuisineAll': '全部菜式',
    'filter.rating': '評分',
    'filter.ratingAny': '任何評分',
    'filter.rating5': '5 星',
    'filter.rating4': '4 星或以上',
    'filter.rating3': '3 星或以上',
    'filter.price': '價位',
    'filter.priceAny': '任何價位',

    'cuisine.cafe': '咖啡店',
    'cuisine.chinese': '中菜',
    'cuisine.japanese': '日本菜',
    'cuisine.western': '西餐',
    'cuisine.street': '街頭小食',
    'cuisine.dessert': '甜品',
    'cuisine.other': '其他',

    'price.$': '平價',
    'price.$$': '中等',
    'price.$$$': '高檔',
    'price.unset': '未設價位',

    'form.addTitle': '新增美食地點',
    'form.editTitle': '編輯這個地點',
    'form.name': '餐廳名稱',
    'form.namePlaceholder': '例如：蓮香樓',
    'form.address': '地址 / 地區',
    'form.addressPlaceholder': '街道、大廈、地區',
    'form.pick': '在三維地圖選點',
    'form.notPicked': '尚未選點',
    'form.picked': '已釘在 {lat}, {lng}',
    'form.cuisine': '菜式',
    'form.cuisineChoose': '選擇菜式',
    'form.price': '價位',
    'form.priceChoose': '選擇價位',
    'form.rating': '你嘅評分',
    'form.review': '食記（選填）',
    'form.reviewPlaceholder': '食咗咩？值唔值得返去？',
    'form.links': '外部連結（選填）',
    'form.linksPlaceholder': 'OpenRice／Google 地圖／網站',
    'form.save': '儲存地點',
    'form.cancel': '取消',

    'detail.title': '地點詳情',
    'detail.name': '名稱',
    'detail.address': '地址',
    'detail.cuisine': '菜式',
    'detail.price': '價位',
    'detail.rating': '評分',
    'detail.review': '食記',
    'detail.coords': '座標',
    'detail.openLink': '開啟連結',
    'detail.flyTo': '在地圖顯示',
    'detail.edit': '編輯',
    'detail.delete': '刪除',
    'detail.deleteConfirm': '確定刪除「{name}」？刪除後無法復原。',

    'pick.banner': '選點模式 · 在地圖上長按 1.5 秒放低標記',
    'pick.cancel': '取消',
    'pick.toast': '標記已放低：{lat}, {lng}',

    'map.hint': '左鍵或單指旋轉 · 右鍵或雙指平移 · 長按選點',
    'map.loading': '三維地圖載入中…',
    'map.streaming': '下載三維圖磚 {percent}%',
    'map.error': '三維地圖載入失敗，請檢查網絡再試。',
    'map.retry': '重試',
    'map.mode2d': '2D',
    'map.mode3d': '3D',
    'map.modeToggle': '切換 2D / 3D 視角',
    'map.mode2dOn': '已切換到 2D 俯視',
    'map.mode3dOn': '已返回 3D 視角',

    'map.zoomIn': '放大',
    'map.zoomOut': '縮小',
    'map.reset': '返回全港視角',
    'map.north': '指南針回正北',

    'settings.title': '設定',
    'settings.language': '語言',
    'settings.languageHint': '介面會即時切換，唔會影響已儲存嘅地點。',
    'settings.langEnglish': 'English',
    'settings.langChinese': '繁體中文',
    'settings.mapDetail': '三維地圖細節',
    'settings.mapDetailHint': '細節越高，下載嘅圖磚越多。用流動數據時建議揀「流暢」。',
    'settings.detail.performance': '流暢',
    'settings.detail.balanced': '平衡',
    'settings.detail.high': '高清',
    'settings.data': '你嘅資料',
    'settings.dataHint': '所有地點只存喺呢部裝置，唔會上傳。',
    'settings.clear': '清除所有已儲存地點',
    'settings.clearConfirm': '會刪除呢部裝置上所有已儲存地點，繼續？',
    'settings.install': '安裝應用程式',
    'settings.installHint': '加入主畫面，用全螢幕睇地圖。',
    'settings.installBtn': '安裝應用程式',
    'settings.installed': '已安裝',
    'settings.installIos': 'iPhone 或 iPad：撳「分享」，再揀「加入主畫面」。',
    'settings.installManual': '開瀏覽器選單，揀「安裝應用程式」或「加入主畫面」。',

    'settings.about': '資料來源',
    'settings.aboutText': '三維地圖 © 地政總署。地址查詢使用 OpenStreetMap 資料 © 貢獻者。以 CesiumJS 繪製。',
    'settings.version': '版本',
    'settings.close': '完成',

    'toast.saved': '已儲存到呢部裝置。',
    'toast.deleted': '已刪除「{name}」。',
    'toast.cleared': '所有已儲存地點已清除。',
    'toast.pickHint': '在地圖上長按 1.5 秒就放低標記。',
    'toast.addressLookupFailed': '搵唔到地址，但標記位置已儲存。',
    'toast.nothingToShow': '冇已儲存地點可以顯示在地圖。'
  }
};

let current = 'en';

export function guessLanguage() {
  const saved = localStorage.getItem('hk-food-map-lang');
  if (saved && STRINGS[saved]) return saved;
  // Traditional Chinese is the default for this app, whatever the browser says.
  return 'zh-HK';
}

export function setLanguage(lang) {
  current = STRINGS[lang] ? lang : 'en';
  localStorage.setItem('hk-food-map-lang', current);
  document.documentElement.lang = current === 'zh-HK' ? 'zh-Hant-HK' : 'en';
  document.documentElement.dataset.lang = current;
  return current;
}

export function getLanguage() {
  return current;
}

export function t(key, vars = {}) {
  const table = STRINGS[current] || STRINGS.en;
  const raw = table[key] ?? STRINGS.en[key] ?? key;
  return raw.replace(/\{(\w+)\}/g, (_, name) => (vars[name] ?? `{${name}}`));
}

export function cuisineLabel(value) {
  return value ? t(`cuisine.${value}`) : t('list.uncategorised');
}

export function priceLabel(value) {
  return value ? t(`price.${value}`) : t('list.priceUnset');
}

/**
 * Translate static markup: any element carrying data-i18n gets its text replaced.
 * Supports placeholders, titles and aria-labels.
 */
export function applyTranslations(root = document) {
  document.title = t('app.title');
  root.querySelectorAll('[data-i18n]').forEach((el) => {
    el.textContent = t(el.dataset.i18n);
  });
  root.querySelectorAll('[data-i18n-placeholder]').forEach((el) => {
    el.placeholder = t(el.dataset.i18nPlaceholder);
  });
  root.querySelectorAll('[data-i18n-title]').forEach((el) => {
    el.title = t(el.dataset.i18nTitle);
  });
  root.querySelectorAll('[data-i18n-aria]').forEach((el) => {
    el.setAttribute('aria-label', t(el.dataset.i18nAria));
  });
}
