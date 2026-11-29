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
| 1 pointer drag (left button / one finger) | horizontal → heading, vertical → pitch (clamped) |
| 2 pointers | pinch → range, mid-point drag → pan target |
| wheel | range only, exponential |
| right-button drag (mouse) | pan 1:1 in the camera's own frame — drag left moves the camera right, drag down moves it forward, drag right moves it left, drag up moves it back; never drops a pin |
| mode button (`#modeBtn`) | toggles 2D top view: pitch locked at −89.4°, same pan/rotate model; leaving restores the previous pitch |
| arrow keys / `+` `-` | `nudge()` pans in screen space, `zoomBy()` scales |
| hold 1.5 s (left button or finger), no move | long-press → `scene.pickPosition` (fallback: `pickEllipsoid`), clamped to the HK bounding box |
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

A right-button press sets `_orbitOnly`: it skips `_startLongPress` and only the
right button runs the 1:1 pan. Left button (and one finger) orbit exactly as
before. Two-finger drags use the same pan formula as the right button, with
`mpp` recomputed from the live pinch range, so both gestures cover the same
ground distance for the same drag.

Pixels become metres with the current range/FOV — the same scale on both axes,
so 200 px sideways and 200 px vertically cover the same ground distance. The
offset is expressed in the camera's heading frame, not world axes: with heading
`h`, the target moves by `east = (−dx cos h + dy sin h) * mpp` and
`north = (dx sin h + dy cos h) * mpp`. Forward is therefore always the direction
the camera points: drag left moves the camera right, drag down moves it forward,
drag right moves it left and drag up moves it back, at every heading.

`mpp = 2 * range * tan(fov/2) / canvasHeight`; there is no `sin(pitch)`
magnification, so panning speed does not change when the camera tilts. The same
formula is used by the right button, the two-finger drag and keyboard `nudge`.

## 2D mode

`setTopView(true)` stores the current pitch and eases to −89.4° (the pitch clamp
allows it), leaving `heading` untouched. One finger / left button still rotates
the heading and vertical drag no longer changes pitch; two fingers / right
button pan with the same heading-relative formula; pin/poi previews use the
top-down pitch for their upward offset. `setTopView(false)` restores the stored
pitch, so switching back does not lose the user's preferred tilt. `resetView()`
and `focusOn()` respect the current mode. The toolbar button shows the current
mode (`3D` normally, `2D` highlighted when active).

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
- `limit` 15,
- `lang=default`, which yields the local name and the bilingual street/district
  (Photon's `en` strips HK names down to Latin only).

The bbox is a rectangle and overlaps Shenzhen, so `isHongKongPlace()` keeps only
features whose state/city/district mentions Hong Kong or one of the 18
districts, rejecting Guangdong/Shenzhen/Macau text; address-less POIs fall back
to a latitude check. Out-of-HK hits are counted and reported, not shown.

Results are deduplicated by OSM id and shaped into `{ name, address, lat, lng,
category, cuisine }`. Input is debounced 380 ms; an `AbortController` cancels the
previous request, and a monotonically increasing token guards against an older
response landing after a newer one. Errors (offline, timeout, rate limit) show a
single message instead of an empty list.

Tapping a result flies the camera and drops the temporary pick pin; the round
＋ button opens the add form pre-filled with name, address and coordinates.

## Place sheet

`previewSearchResult()` opens `#placeSheet`, a bottom sheet (fixed panel on
wide screens) with the online record of the selected place. It is rendered from
the Photon feature: name, category, district, address and coordinates, plus any
`price_range`/`stars` tag if a future data source supplies one. Photon does not
carry website, phone or opening hours, and the public OSM API has no CORS
header, so those are not fetched. Price and rating read “not provided” instead
of inventing a number; the sheet links to OpenRice and Google Maps for the
current details.

The camera is offset upward by half the sheet height (`focusOn(..., offsetYPx)`)
so the pin stays in the uncovered part of the map.

The sheet has two states. A vertical drag on the grab bar or header is tracked
with pointer capture: a short pull down (72–160 px) collapses it to a 96 px
name bar (`is-peek`, `--sheet-y` = height − 96), a pull up on the bar reopens it,
and a long pull down (> 160 px) or a second pull down from the bar exits the
preview. **Back to free view**, × and Esc exit as well: the sheet hides, the pick
pin is cleared, the camera stays where it is, and the dock returns in its
previous expanded state.

## Installability (PWA)

`manifest.webmanifest` declares `display: standalone`, `start_url: ./index.html`,
`scope: ./`, theme `#0b0e12` and 192/512 px icons. `sw.js` caches the local app
shell; every same-origin GET is network-first and only falls back to the cache
when offline, so a stale build never masks an edit. Cross-origin requests
(Cesium, 3D tiles, Photon) bypass the worker. `beforeinstallprompt` is captured
in `app.js`; Settings exposes one button that either fires the saved prompt or
explains the browser/Share menu route.

## Reverse geocoding

On pick, `app.js` calls Photon (`photon.komoot.io/reverse`) without a bbox
parameter (the service rejects it) and builds a query from house number, street,
district and locality. It only fills the address field when the user has not
typed anything, and truncates to 120 characters. Failure is silent — coordinates
are always kept.

## Language

`i18n.js` keeps two flat tables (`en`, `zh-HK`) with the same keys. `zh-HK` is
the default (and what `guessLanguage()` returns unless a choice is stored). `t()` does
`{placeholder}` interpolation. `applyTranslations(root)` walks `data-i18n`,
`data-i18n-placeholder`, `data-i18n-title` and `data-i18n-aria` attributes, so
markup stays static and no template strings are duplicated in JS. The chosen
language lives in `localStorage` (`hk-food-map-lang`) and also sets
`<html lang>`. With nothing stored the app starts in `zh-HK` regardless of the
browser language, since Traditional Chinese is the primary audience.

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
