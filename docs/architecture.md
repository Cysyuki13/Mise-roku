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

## Restaurant search

Search is primarily a local index of the Food and Environmental Hygiene
Department's licensed-restaurant list (17,286 premises at build time). Each
record carries both shop signs (`nameEn`, `nameZh`), both addresses (`addressEn`,
`addressZh`), district, licence type and licence number. The compact rows are
bundled in `js/fehd-data.js` and loaded with a dynamic `import()` on the first
query, so boot stays light and search still works offline.

`normalizeSearch()` applies NFKC, lower-casing and punctuation folding. Every row
builds one `hay` string from both names, both addresses, district and licence
type. A query is split into tokens and every token must occur in `hay`; ranking
puts exact name matches above prefix matches, then name substrings, then
address-only matches. Results are capped by `officialSearchLimit` (80) while
`total` keeps the full match count for the "showing the first N" line.

What the user types in English hits the Chinese name and vice versa; the
secondary name is shown under the primary name in the search card. Names and
addresses are rendered according to the language toggle.

The FEHD list is authoritative but has no coordinates. `js/fehd-data.js` stores
building-level coordinates from the Government Address Lookup Service (ALS)
where the address matched; any row still missing a point is geocoded on demand
with `lookupAlsCoordinates()` and then Photon. If neither returns a point, the
app asks the user to long-press the map instead. The sheet shows the licence number
and the ALS-derived coordinates.

Photon remains a fallback for places absent from the licence list. When the
official match set has fewer than eight rows, `searchPlacesOnline()` queries
Photon with the Hong Kong bbox and the `restaurant` / `fast_food` / `cafe` tags.
Because Photon caps one query at 50, a full response triggers a 3×3 split with
a small overlap, merged by `osm_type + osm_id`; `isHongKongPlace()` filters
Shenzhen and other out-of-territory hits. Online rows append to the official
rows up to `searchTotalLimit` (100) and are deduplicated by name + area.

The source line under the results credits both FEHD and OpenStreetMap. Input is
debounced 380 ms; an `AbortController` cancels the previous request, and a
monotonically increasing token guards against an older response landing after
a newer one. The official index exists offline, so a failed Photon request
keeps the official hits instead of showing an empty state.

## Saved places UI

The dock keeps an explicit sort mode (`recent`, `district`, `name`, `cuisine`,
`price`). District, cuisine and price modes render group headers and counts;
`districtOf()` matches the 18 district names plus a neighbourhood table (Causeway
Bay, Yau Tong, Tseung Kwan O …) so most addresses land in a meaningful group.
`name` and `recent` stay flat. The sort select lives beside the map-label toggle
in `#dockTools`, which is hidden while search results occupy the list.

Every saved record may have `emoji` and `image`. `favoriteCard()` renders a
44 px `card-photo` when an image exists, otherwise the cuisine dot. The form
compresses picked photos on a canvas (max 900 px, JPEG 0.72, then 0.55 if still
large) and stores the data URL; `localStorage` quota failures surface as a
toast and abort the save.

`setLabelsVisible()` on `FoodMap3D` is independent of pins: it toggles every
`label.show` and raises the label `distanceDisplayCondition` from 2.6 km (normal
density guard) to 20 km so names remain visible in the whole-territory view. The
label text is `emoji + name`.

## Address language

Photon returns bilingual streets/districts (`茶果嶺道 Cha Kwo Ling Road`,
`觀塘區 Kwun Tong District`). `localizeAddress()` keeps the Chinese half, drops
the duplicated Latin suffix, and has a fallback dictionary for the 18 districts,
common neighbourhoods and roads when a record was saved English-only. On boot,
`normalizeSavedAddresses()` re-geocodes up to 12 English-only records once with
`lang=default` and persists the result.

## Place sheet

`previewSearchResult()` opens `#placeSheet`, a bottom sheet (fixed panel on
wide screens) with the record of the selected place. An official row shows both
shop signs, licence type, district, bilingual address, licence number and the
ALS coordinates; an OSM row shows its Photon feature. Price, rating, phone and
opening hours are not in either source, so they read “not provided” instead of
inventing a number; the sheet links to OpenRice and Google Maps for the current
details.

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
- Optional 2D fallback map for devices that cannot handle the tiles.
