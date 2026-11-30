// App-wide constants. The 3D viewer settings mirror the working setup from the
// Teiji HK transit project (Cesium + Lands Department 3D Tiles, f2 tileset).
export const APP = {
  version: '2.8.2',

  // Cesium runtime. Loaded lazily so the first paint of the app is light.
  cesiumBaseUrl: 'https://cdn.jsdelivr.net/npm/cesium@1.128.0/Build/Cesium/',
  tilesetUrl: 'https://data.map.gov.hk/api/3d-data/3dtiles/f2/tileset.json',
  // Public demo key from the Lands Department docs. The project owner should
  // request a dedicated key (3dmap@landsd.gov.hk) before going public.
  demoTilesetKey: '3967f8f365694e0798af3e7678509421',
  apiKey: null,

  attribution: {
    tiles: '3D map data © Lands Department, HKSARG',
    osm: 'Address lookup © OpenStreetMap contributors (Photon)',
    lite: 'Map © OpenStreetMap contributors',
    engine: 'Rendered with CesiumJS',
  },

  // Used by the lightweight map. 3D Tiles are far too heavy for a lot of
  // phones, so lite mode keeps the same camera, pins and search but swaps the
  // heavy mesh for 2D raster tiles.
  liteImageryUrl: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
  liteImageryCredit: '© OpenStreetMap contributors',

  // Only Hong Kong is covered by the tileset.
  bounds: { west: 113.82, east: 114.46, south: 22.13, north: 22.57 },

  // Opening view: whole territory, slightly tilted "god view".
  home: { lat: 22.302, lng: 114.171, range: 4300, pitch: -45, heading: 0 },
  // Phones start closer to the harbour: showing all of Hong Kong at once
  // loads every regional 3D tile and is usually the slowest possible view.
  homeMobile: { lat: 22.302, lng: 114.171, range: 2200, pitch: -50, heading: 0 },

  // Kept narrow: only Hong Kong results are useful for this app.
  photonReverse: 'https://photon.komoot.io/reverse',
  photonSearch: 'https://photon.komoot.io/api',
  // Restaurants first; cafés and fast-food counters are food places too.
  searchOsmTags: ['amenity:restaurant', 'amenity:fast_food', 'amenity:cafe'],
  searchLimit: 50,
  searchSplitLimit: 50,
  // FEHD's daily licensed-restaurant list is the primary index. Keep the top
  // matches only so a two-character query cannot dump 10,000 rows.
  officialSearchLimit: 80,
  officialBrowseLimit: 2400,
  searchTotalLimit: 100,

  // Order used by the cuisine picker and filter chips.
  cuisines: ['cafe', 'chinese', 'japanese', 'western', 'street', 'dessert', 'other'],
  priceBands: ['$', '$$', '$$$'],

  // Marker colours per cuisine keep the dense 3D city readable.
  cuisineColors: {
    cafe: '#c98a5b',
    chinese: '#d8624c',
    japanese: '#5f8fb0',
    western: '#8e7cc3',
    street: '#d9a13b',
    dessert: '#c96a95',
    other: '#7f8a99',
  },
};

// Quality presets: tile screen-space error + render pixel density.
// pixelRatio is the number of render pixels per CSS pixel (before the
// renderer's devicePixelRatio is applied), so a DPR-3 phone no longer
// renders at 2.7x CSS resolution on the balanced setting.
export const QUALITY = {
  // Mobile values are deliberately much coarser than the desktop values.
  // The Hong Kong mesh has very heavy top-level regional tiles; 46 was still
  // asking for far too much geometry on a phone.
  performance: { mobileSse: [110, 170], desktopSse: [40, 55], pixelRatio: [0.8, 0.9] },
  balanced: { mobileSse: [64, 96], desktopSse: [30, 42], pixelRatio: [0.9, 1.0] },
  high: { mobileSse: [38, 54], desktopSse: [18, 28], pixelRatio: [1.2, 1.35] },
};
