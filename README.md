# HK Food Map

A small, offline-first web app for keeping a personal list of Hong Kong food
places, pinned on the real 3D map of Hong Kong (Cesium + Lands Department 3D
Tiles). Traditional Chinese (Hong Kong) is the default language; English is
available from Settings.

## Run it

The app uses ES modules and loads Cesium from a CDN, so it has to be served over
HTTP — opening `index.html` directly from disk will not work.

```bash
cd hk-food-map-app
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

The search field at the bottom is an online search over the whole territory,
not just your saved list. Type two characters or more (a name, a dish, or a
district) and the app queries Photon (OpenStreetMap) with the Hong Kong
bounding box and the `restaurant` / `fast_food` / `cafe` tags, then lists the
matches:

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

Results come from OpenStreetMap, so coverage is good but not exhaustive; a
restaurant that is not in OSM will not appear. Photon does not expose price, rating or contact details, so those rows read
“not provided”; the sheet links out to OpenRice and Google Maps for the current
numbers. Each keystroke is debounced (380 ms) and
queries are cancelled when superseded; nothing about the search is stored.

## Language and settings

The gear icon opens Settings:

- **Language** — 繁體中文 / English. Traditional Chinese is the default and the
  choice is remembered.
- **3D detail** — Performance / Balanced / High. Controls the tile screen-space
  error and render resolution; use Performance on older phones.
- **Clear all saved places** — wipes the local list after a confirmation.
- Credits and app version.

## Where the data lives

Everything is stored in this browser's `localStorage`; there is no backend.

| Key | Contents |
| --- | --- |
| `hk-food-map-favorites-v1` | Saved places (array of objects, see below) |
| `hk-food-map-settings-v1` | `{ detail: 'performance' \| 'balanced' \| 'high' }` |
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
  createdAt, updatedAt
}
```

When you pick a point, the app asks Photon (OpenStreetMap) for a nearby address
and pre-fills it if it finds one. That request only happens at pick time; nothing
else leaves the device.

## About the 3D map

- CesiumJS 1.128, loaded lazily from jsDelivr on first use.
- Tiles: Lands Department 3D Tiles (`data.map.gov.hk/api/3d-data/3dtiles/f2`).
- The viewer runs with no basemap and no globe — only the photogrammetry tiles,
  so the city floats on the page background.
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
