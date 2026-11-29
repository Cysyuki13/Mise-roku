// App-wide constants. The 3D viewer settings mirror the working setup from the
// Teiji HK transit project (Cesium + Lands Department 3D Tiles, f2 tileset).
export const APP = {
  version: '2.6.9',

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
    engine: 'Rendered with CesiumJS',
  },

  // Only Hong Kong is covered by the tileset.
  bounds: { west: 113.82, east: 114.46, south: 22.13, north: 22.57 },

  // Opening view: whole territory, slightly tilted "god view".
  home: { lat: 22.302, lng: 114.171, range: 4300, pitch: -45, heading: 0 },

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
  performance: { mobileSse: [46, 60], desktopSse: [34, 48], pixelRatio: [1.0, 1.1] },
  balanced: { mobileSse: [34, 46], desktopSse: [26, 38], pixelRatio: [1.35, 1.5] },
  high: { mobileSse: [20, 28], desktopSse: [16, 24], pixelRatio: [1.8, 2.0] },
};
