# Architecture notes

## Layers

`index.html` holds the markup and every piece of static copy as `data-i18n`
attributes. `js/app.js` owns screen state (filter chips, list, forms, sheets),
`js/map3d.js` owns the Cesium world, and `js/i18n.js` / `js/store.js` are
stateless helpers. Nothing talks to a server except for tiles and a one-off
reverse-geocode on pick.

```
app.js ─┬─ map3d.js ── Cesium (CDN) ── Lands Dept 3D Tiles
        ├─ i18n.js
        └─ store.js ── localStorage
```

## The 3D view

The viewer follows the setup from the earlier Teiji HK transit project:

- No base imagery (`baseLayer: false`, `globe.show = false`), sky, atmosphere,
  fog and sun are off so the photogrammetry is the only thing rendered.
- One fixed `DirectionalLight`, collision detection on, tile request concurrency
  capped per server.
- Tiles are streamed from `data.map.gov.hk` (`f2` tileset), 25 s hard timeout
  with a 4 s "first tiles" fallback so the overlay does not sit forever on slow
  connections.
- Cesium is loaded lazily the first time the map is needed, including its
  stylesheet. `ensureCesium()` resolves with the real `window.Cesium` namespace.

Camera is a single `camera.lookAt(target, HeadingPitchRange)`. Every gesture
mutates three numbers — `target` (lat/lng), `range` (metres), `pitch` and
`heading` — and `_tweenTo()` eases from the current values to the new ones,
which keeps movement smooth no matter how many pointer events arrive.

## Gestures

`FoodMap3D` deliberately does not use Cesium's camera controller; it drives the
camera from raw pointer events so touch, wheel and long-press all share one state
machine (`_pointers`, `_last`, `_pinch`).

| Input | Effect |
| --- | --- |
| 1 pointer drag | horizontal → heading, vertical → pitch (clamped) |
| 2 pointers | pinch → range, mid-point drag → pan target |
| wheel | range only, exponential |
| right-button drag (mouse) | same as 1 finger — the usual desktop gesture in 3D viewers |
| arrow keys / `+` `-` | `nudge()` pans in screen space, `zoomBy()` scales |
| hold 1.5 s, no move | long-press → `scene.pickPosition` (fallback: `pickEllipsoid`), clamped to the HK bounding box |
| left tap on pin | `scene.pick` → `entity.placeId` → app opens details |

The long press shows a `conic-gradient` ring while it counts down; moving more
than a few pixels cancels it. `LONG_PRESS_MS = 1500` — short enough to feel
deliberate, long enough that panning never triggers it. A release that never
moved counts as a tap — we intentionally do not cap hold time, because a slow
first frame on an older phone can stretch a normal tap past 400 ms. Right-button
releases never count as taps.

Keyboard panning goes through `nudge(dx, dy)`, which converts screen pixels to
metres using the current range and FOV, then rotates the offset by the heading
so "up" is always up on screen.

## Pins

Restaurants are `Entity` billboards using a small pin SVG data URL plus a
`Label`. Both use `HeightReference.CLAMP_TO_3D_TILE` so they sit on roofs
rather than at ellipsoid height, `disableDepthTestDistance: Infinity` so they
are never swallowed by a building, and `scaleByDistance` so they shrink as you
pull back. Labels are placed under the pin to stay clear of the top bar; the
selected place gets a larger, highlighted pin.

## Online restaurant search

`app.js` treats the search field as an online lookup rather than a local
filter. With two or more characters it queries Photon (`/api`) with

- `bbox` = the Hong Kong bounds from `config.js`,
- `osm_tag` repeated for `amenity:restaurant`, `amenity:fast_food`, `amenity:cafe`
  (Photon ORs repeated tags),
- `limit` 15.

Results are deduplicated by OSM id and shaped into `{ name, address, lat, lng,
category, cuisine }`. Input is debounced 380 ms; an `AbortController` cancels the
previous request, and a monotonically increasing token guards against an older
response landing after a newer one. Errors (offline, timeout, rate limit) show a
single message instead of an empty list.

Tapping a result flies the camera and drops the temporary pick pin; the round
＋ button opens the add form pre-filled with name, address and coordinates.

## Reverse geocoding

On pick, `app.js` calls Photon (`photon.komoot.io/reverse`) without a bbox
parameter (the service rejects it) and builds a query from house number, street,
district and locality. It only fills the address field when the user has not
typed anything, and truncates to 120 characters. Failure is silent — coordinates
are always kept.

## Language

`i18n.js` keeps two flat tables (`en`, `zh-HK`) with the same keys. `t()` does
`{placeholder}` interpolation. `applyTranslations(root)` walks `data-i18n`,
`data-i18n-placeholder`, `data-i18n-title` and `data-i18n-aria` attributes, so
markup stays static and no template strings are duplicated in JS. The chosen
language lives in `localStorage` (`hk-food-map-lang`) and also sets
`<html lang>`. First launch guesses from `navigator.languages` (`zh-*` →
`zh-HK`).

## Storage

`store.js` is a thin `localStorage` wrapper with `try/catch` so a corrupt entry
degrades to an empty list instead of a broken app. Favourites are a plain array;
settings are `{ detail: 'performance' | 'balanced' | 'high' }`. There is no
migration layer yet — the shapes are stable and small, and the previous
prototype's data was not user-facing.

## Things that would come next

- A real backend (accounts, sync, photos) instead of `localStorage`.
- Cache search results, or fall back to Overpass when Photon is unavailable.
- Import the FEHD licensed-restaurant list to pre-seed places.
- Optional 2D fallback map for devices that cannot handle the tiles.
