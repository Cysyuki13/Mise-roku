# Mise-roku / 美食錄

A small, offline-first web app for keeping a personal list of Hong Kong food
places, pinned on the real 3D map of Hong Kong (Cesium + Lands Department 3D
Tiles). Traditional Chinese (Hong Kong) is the default language; English is
available from Settings.

## Interface, 2.8.2

The UI is built like a working food notebook: warm paper, ink, a red name seal,
numbered ledger rows, dashed rules and a paper receipt dock on phones. There
is no frosted glass, no rounded pill chrome, and no orange accent borrowed
from a generic map template. The interface copy is standard written Chinese
(書面語), not Cantonese colloquial text. Settings offers three paper stocks:
Paper (宣紙), Celadon (青瓷) and Porcelain (青花).

## Run it

The app uses ES modules and loads Cesium from a CDN, so it has to be served over
HTTP — opening `index.html` directly from disk will not work.

```bash
cd Mise-roku
python3 -m http.server 8092
# then open http://localhost:8092/
```

Any static server is fine (`npx serve`, nginx, etc.). It needs outbound access to
`cdn.jsdelivr.net` (Cesium) and `data.map.gov.hk` (3D tiles).

## Using the map

- One finger drag — orbit: horizontal spins the heading, vertical tilts the
  pitch (same as left-button drag on desktop).
- Two fingers — pinch to zoom, drag both fingers together to pan: left moves
  the camera right, down moves it forward, right moves it left, up moves it back.
- Mouse: left-drag orbits (heading and pitch); right-drag pans 1:1 with the
  cursor — left moves the camera right, down moves it forward, right moves it
  left, up moves it back — at the same metres-per-pixel on both axes; the wheel
  zooms.
- Keyboard: arrow keys pan, `+` / `-` zoom.
- Hold the **left** button (or a finger) for 1.5 seconds — drop a pin at that spot
  (a ring shows progress). Right-button drag never drops a pin.
- Tap a pin — open the details sheet.
- The house button resets the camera; **N** snaps back to north-up.
- **2D** locks the camera to a top-down view (pitch −89.4°). It keeps the same
  pan and rotate model — one finger / left button still rotates the heading,
  two fingers / right button still pan, and forward is still the direction the
  camera faces. **3D** returns to the previous tilt.
- **Map labels** in the bottom menu shows or hides the name labels for every
  saved place, at any zoom level.

You can also press **Add a place** in the dock, which enters the same pick mode
and asks you to long-press the map.

## Install on a phone

The folder is a PWA: `manifest.webmanifest` plus `sw.js` (app-shell cache) and
the icons under `icons/`. Serve it over HTTPS (or `localhost`) and open it in
Mobile Chrome or Mobile Safari.

- **Android / Chrome** — a small “Install” prompt may appear; otherwise open
  the menu and choose “Install app”.
- **iPhone / iPad** — Share → “Add to Home Screen”.
- **In the app** — Settings → “Install app” fires the browser prompt when one
  is available, and shows the manual steps when it is not. Once installed the
  page opens full-screen, without browser chrome.

The service worker uses network-first fetching, so editing files still shows
up immediately; the cached shell is only used when the network is gone.

## Searching restaurants

The search field at the bottom searches the whole territory, not just your
saved list. Type two characters or more and it looks through every record in
the Food and Environmental Hygiene Department’s daily licensed-restaurant
list — about **17,000 premises**, each with its English shop sign, Traditional
Chinese shop sign, both addresses, district and licence type. English and
Chinese queries hit the same record, so `KFC`, `肯德基`, `McDonald's` and
`麥當勞` all work, as do street and district names.

- **Tap a row** — the camera flies there, a temporary pin marks the spot, and
  a sheet opens with the online record: category, district, address and
  coordinates, plus links to the OSM object, OpenRice and Google Maps.
- **One-finger swipe** — pull the sheet down a little and it collapses to a
  name bar; swipe up on that bar to open it again. A long swipe down (or × /
  Back to free view) closes it for good and clears the pin. The camera stays
  over the restaurant.
- **Tap ＋** — opens the add form with name, address and coordinates already
  filled in, so saving is one tap.
- **Esc / ×** — clears the search and returns to your saved places.

Names and addresses come back in the local form (`皇后大道東 Queen's Road East,
灣仔區 Wan Chai District`) and are shown Chinese-first; in English mode the
Latin part leads instead. Only places inside Hong Kong are listed — the bbox
rectangle also covers Shenzhen, so out-of-territory hits are filtered out and
counted in the “nothing in Hong Kong matches” message instead of sending the
camera off the 3D tiles.

The official list is bundled in `js/fehd-data.js`, so it works instantly and
offline. Photon (OpenStreetMap) is kept as a fallback for venues that are not
on the licence list; because Photon caps one query at 50, a fallback search
splits the territory into a 3×3 grid and merges the results.

The licence list has no price, rating, phone or opening hours — those rows read
“not provided”; the sheet links out to OpenRice and Google Maps for the current
numbers. Coordinates come from the Government Address Lookup Service (ALS) and
are building-level, not the exact shop door. Each keystroke is debounced
(380 ms); nothing about the search is stored.

The dataset is a dated snapshot (29 Nov 2026). The official XML is updated
daily at <https://www.fehd.gov.hk/english/licensing/licence-foodPremises-rest.html>;
re-run the build script when you want a fresher copy.

Street and district names come back bilingual. The saved detail, edit form and
list show the Traditional Chinese name (e.g. `茶果嶺道, 觀塘區, 油塘`), and old
English-only saved addresses are quietly re-geocoded once when the app opens.

## Saved places list

The dock sorts and groups saved places:

- **Recent** — most recently edited first.
- **District** — grouped by district / neighbourhood, unknown areas last.
- **A–Z** — alphabetical by name.
- **Cuisine** — grouped by cuisine type.
- **Price** — budget → mid-range → premium, unset last.

Each place can carry a **map-label emoji** (🍜, 🥟, ☕ …) and an optional
**photo**. Photos are picked in the add/edit form, scaled to at most 900 px and
stored as a compressed JPEG data URL in `localStorage`; they appear as
thumbnails in the list and in the detail sheet. Everything stays on-device, so
very large photo collections are limited by the browser's storage quota.

## Language and settings

The gear icon opens Settings:

- **Language** — 繁體中文 / English. Traditional Chinese is the default and the
  choice is remembered.
- **Map mode** — Auto / 3D tiles / Lite 2D. Auto uses Lite 2D on phones and
  full 3D on desktop; 3D tiles forces the photogrammetry mesh, Lite 2D uses
  OpenStreetMap raster tiles and never downloads the 3D tileset.
- **3D detail** — Performance / Balanced / High. Controls the tile screen-space
  error and render resolution; use Performance on older phones.
- **Clear all saved places** — wipes the local list after a confirmation.
- Credits and app version.

## Where the data lives

Everything is stored in this browser's `localStorage`; there is no backend.

| Key | Contents |
| --- | --- |
| `hk-food-map-favorites-v1` | Saved places (array of objects, see below) |
| `hk-food-map-settings-v1` | `{ detail: 'performance' \| 'balanced' \| 'high', engine: 'auto' \| '3d' \| 'lite', labels: true \| false }` |
| `hk-food-map-lang` | `'en'` or `'zh-HK'` |

A saved place looks like:

```js
{
  id, name, address, lat, lon,
  cuisine,        // cafe | chinese | japanese | western | street | dessert | other
  priceBand,      // '$' | '$$' | '$$$'
  rating,         // 0–5
  review,         // free text, may be empty
  links,          // { website, openrice, googleMaps } — any may be empty
  emoji,          // optional map-label emoji
  image,          // optional data:image/jpeg;base64 thumbnail
  district,       // derived Chinese district for grouping
  createdAt, updatedAt
}
```

When you pick a point, the app asks Photon (OpenStreetMap) for a nearby address
and pre-fills it if it finds one. Saved records whose address is still English
only are rechecked once at startup, so the Chinese location shows without asking
you to edit each place.

## About the 3D map

- CesiumJS 1.128, loaded lazily from jsDelivr on first use.
- Tiles: Lands Department 3D Tiles (`data.map.gov.hk/api/3d-data/3dtiles/f2`).
- The 3D viewer runs with no basemap and no globe — only the photogrammetry
  tiles, so the city floats on the page background.
- Lite 2D is the mobile default: a normal Cesium globe with OpenStreetMap raster
  imagery, no 3D Tiles, lower render resolution and continuous rendering. It
  keeps the same camera, pins, labels and search, but removes the geometry cost
  that makes phones drop to single-digit FPS.
- The tileset URL currently uses a **demo key** from the Lands Department
  documentation (`3967f8f365694e0798af3e7678509421`). It works for development but
  is shared and capped at 100 concurrent requests. For real traffic, request your
  own key from `3dmap@landsd.gov.hk` and set `APP.apiKey` in `js/config.js` — it is
  used instead of the demo key when present.

## Files

```
index.html          Markup and all static strings (data-i18n attributes)
css/styles.css      Dark warm theme, dock, sheets, map chrome
js/config.js        App constants, tile URL, camera home, cuisine colours, quality presets
js/i18n.js          en / zh-HK string tables, t(), applyTranslations(), language persistence
js/store.js         localStorage read/write for favourites and settings
js/map3d.js         FoodMap3D: Cesium viewer, tileset, pins, gestures, long-press picker
js/app.js           App state, list/filters, form, details, settings, wiring
docs/architecture.md  Notes on the modules and the camera/gesture model
```

See `docs/architecture.md` for how the map and gestures are implemented.
