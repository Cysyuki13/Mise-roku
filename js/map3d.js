import { APP, QUALITY } from './config.js?v=2.8.2';

const CESIUM_BASE = APP.cesiumBaseUrl;

let cesiumPromise = null;

function loadScript(src, timeoutMs = 45000) {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = src;
    script.async = true;
    script.onload = resolve;
    script.onerror = () => reject(new Error(`Failed to load ${src}`));
    document.head.appendChild(script);
    setTimeout(() => { if (!window.Cesium) reject(new Error('Cesium load timed out')); }, timeoutMs);
  });
}

async function ensureCesium() {
  if (window.Cesium) return window.Cesium;
  if (cesiumPromise) return cesiumPromise;

  window.CESIUM_BASE_URL = CESIUM_BASE;

  if (!document.querySelector('link[data-cesium-widgets]')) {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = `${CESIUM_BASE}Widgets/widgets.css`;
    link.dataset.cesiumWidgets = '1';
    document.head.appendChild(link);
  }

  // loadScript resolves with the load event, not with Cesium, so the global
  // must be read afterwards — awaiting the promise is not enough.
  cesiumPromise = loadScript(`${CESIUM_BASE}Cesium.js`)
    .catch(() => loadScript(`${CESIUM_BASE}Cesium.js`))
    .then(() => {
      if (!window.Cesium) throw new Error('Cesium failed to initialise');
      return window.Cesium;
    });

  cesiumPromise.catch(() => { cesiumPromise = null; });
  return cesiumPromise;
}

const ease = (x) => (x < 0.5 ? 2 * x * x : 1 - (-2 * x + 2) ** 2 / 2);

// How long a finger rests before the pin drops: short enough to feel
// deliberate, long enough that a normal pan never triggers it.
const LONG_PRESS_MS = 1500;
const clampNum = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

function pinSvg(color, active = false) {
  const ring = active
    ? `<circle cx="22" cy="23" r="13.5" fill="none" stroke="${color}" stroke-width="2.5" opacity=".55"/>`
    : '';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="46" height="60" viewBox="0 0 46 60">
    ${ring}
    <path d="M23 57.5c-1.6 0-3.1-.7-4.2-1.9L8.4 41.4C4.4 36.6 2.2 31.4 2.2 25.6 2.2 13.6 11.6 3.6 23 3.6s20.8 10 20.8 22c0 5.8-2.2 11-6.2 15.8l-10.4 14.2c-1.1 1.2-2.6 1.9-4.2 1.9Z" fill="${color}" stroke="rgba(6,8,11,.55)" stroke-width="2"/>
    <circle cx="23" cy="24.5" r="7.2" fill="#101318"/>
  </svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

const PICK_PIN = pinSvg('#f4f1e8', true);

export class FoodMap3D {
  constructor(root, { onSelect, onPick, onStatus } = {}) {
    this.root = root;
    this.onSelect = onSelect || (() => {});
    this.onPick = onPick || (() => {});
    this.onStatus = onStatus || (() => {});

    this._viewer = null;
    this._Cesium = null;
    this._tileset = null;
    this._entities = new Map();
    this._pickEntity = null;
    this._ready = false;
    this._labelsVisible = true;
    this._engine = 'auto';
    this._liteMode = false;
    this._globeLayer = null;

    // Camera state, all relative to a ground target point.
    this._home = { ...APP.home };
    this._target = { lat: APP.home.lat, lng: APP.home.lng };
    this._range = APP.home.range;
    this._pitch = APP.home.pitch;
    this._heading = APP.home.heading;
    this._tween = null;
    this._topDown = false;
    this._pitchBeforeTop = null;

    this._pointers = new Map();
    this._dragging = false;
    this._moved = false;
    this._lastButton = 0;
    this._orbitOnly = false;
    this._downAt = 0;
    this._last = { x: 0, y: 0 };
    this._pinch = null;

    this._longPressTimer = null;
    this._longPressRing = null;
    this._longPressFired = false;
    this._idleTimer = null;
    this._quality = 'balanced';

    this._onPointerDown = this._onPointerDown.bind(this);
    this._onPointerMove = this._onPointerMove.bind(this);
    this._onPointerUp = this._onPointerUp.bind(this);
    this._onWheel = this._onWheel.bind(this);
  }

  get isReady() {
    return this._ready;
  }

  /* ---------------------------------------------------------------- */
  /* Boot                                                              */
  /* ---------------------------------------------------------------- */

  async init() {
    this.onStatus({ phase: 'loading' });
    const Cesium = await ensureCesium();
    this._Cesium = Cesium;

    const credit = document.createElement('div');
    credit.className = 'map-credit';
    credit.textContent = APP.attribution.tiles;
    this.root.appendChild(credit);
    this._creditEl = credit;

    const isMobile = matchMedia('(pointer: coarse)').matches;
    this._isMobile = isMobile;
    this._home = isMobile
      ? { ...APP.home, ...(APP.homeMobile || {}) }
      : { ...APP.home };
    this._target = { lat: this._home.lat, lng: this._home.lng };
    this._range = this._home.range;
    this._pitch = this._home.pitch;
    this._heading = this._home.heading;

    this._viewer = new Cesium.Viewer(this.root, {
      baseLayer: false,
      terrain: undefined,
      geocoder: false,
      homeButton: false,
      sceneModePicker: false,
      baseLayerPicker: false,
      navigationHelpButton: false,
      animation: false,
      timeline: false,
      fullscreenButton: false,
      vrButton: false,
      infoBox: false,
      selectionIndicator: false,
      shouldAnimate: false,
      creditContainer: credit,
      // On-demand rendering: the scene is redrawn when the camera moves or
      // tiles/markers change, not 60 times a second while the user is idle.
      requestRenderMode: true,
      maximumRenderTimeChange: Number.POSITIVE_INFINITY,
      useBrowserRecommendedResolution: false,
      contextOptions: {
        webgl: { alpha: false, antialias: !isMobile, powerPreference: 'high-performance' },
      },
    });

    const scene = this._viewer.scene;
    // Only the 3D tiles are drawn: no globe, no sky, no atmosphere. This keeps
    // the frame cost low on phones and matches the transit app's setup.
    scene.globe.show = false;
    scene.globe.depthTestAgainstTerrain = true;
    scene.skyAtmosphere.show = false;
    scene.skyBox.show = false;
    // Deep harbour colour: while tiles stream in, the gaps read as water
    // instead of black holes in the city.
    scene.backgroundColor = Cesium.Color.fromCssColorString('#0e2328');
    scene.fog.enabled = false;
    scene.postProcessStages.fxaa.enabled = false;
    scene.screenSpaceCameraController.enableRotate = false;
    scene.screenSpaceCameraController.enableTilt = false;
    scene.screenSpaceCameraController.enableTranslate = false;
    scene.screenSpaceCameraController.enableZoom = false;
    scene.screenSpaceCameraController.enableLook = false;
    // Custom camera gestures do their own bounds; Cesium's per-frame collision
    // pass is not needed on a phone and costs CPU while panning.
    if (isMobile) scene.screenSpaceCameraController.enableCollisionDetection = false;

    // Fixed light direction so the city is never pitch-black at night.
    scene.light = new Cesium.DirectionalLight({
      direction: new Cesium.Cartesian3(-0.42, -0.5, -0.76),
      intensity: isMobile ? 2.1 : 2.3,
    });

    Cesium.RequestScheduler.maximumRequestsPerServer = isMobile ? 4 : 8;
    Cesium.RequestScheduler.maximumRequests = isMobile ? 8 : 16;

    this._canvas = scene.canvas;
    this._canvas.style.touchAction = 'none';
    // Even with requestRenderMode, imagery needs a request when a new raster
    // tile arrives; without it the lite map can look frozen while it streams.
    scene.globe.tileLoadProgressEvent.addEventListener(() => this._requestRender());

    this._applyQuality(this._quality, { silent: true });
    this._cameraTo(this._target, this._range, this._pitch, this._heading);

    this._attachGestures();

    try {
      const useLite = this._engine === 'lite' || (this._engine === 'auto' && this._isMobile);
      if (useLite) {
        await this._enableLite({ notify: false });
      } else {
        await this._loadTileset();
      }
      this._ready = true;
      this.onStatus({ phase: 'ready' });
      this._syncEntities();
      if (!this._liteMode) this._refreshHeightsSoon();
    } catch (err) {
      console.warn('[3D map] map failed', err);
      this.onStatus({ phase: 'error' });
    }

    this.root.classList.add('is-ready');
  }

  async _loadTileset() {
    if (this._tileset) {
      this._tileset.show = !this._liteMode;
      this._requestRender();
      return;
    }
    const Cesium = this._Cesium;
    const key = APP.apiKey || APP.demoTilesetKey;
    const url = `${APP.tilesetUrl}?key=${encodeURIComponent(key)}`;

    const tileset = await Promise.race([
      Cesium.Cesium3DTileset.fromUrl(url, {
        maximumScreenSpaceError: this._sse().idle,
        // Mobile GPUs and memory bandwidth are the bottleneck; a smaller
        // cache/overflow pair avoids thrashing and long GC pauses.
        cacheBytes: this._isMobile ? 134217728 : 268435456,
        maximumCacheOverflowBytes: this._isMobile ? 33554432 : 67108864,
        maximumMemoryUsage: this._isMobile ? 256 : 512,
        skipLevelOfDetail: true,
        dynamicScreenSpaceError: true,
        foveatedScreenSpaceError: true,
        preloadWhenHidden: false,
        showOutline: false,
      }),
      new Promise((_, reject) => setTimeout(() => reject(new Error('tileset request timed out')), 25000)),
    ]);

    // Collision against a dense city tileset is expensive on mobile GPUs;
    // desktop keeps it so the camera cannot enter a building.
    tileset.enableCollision = !this._isMobile;
    tileset.tileFailed.addEventListener((e) => console.warn('[3D map] tile failed', e?.url));
    this._viewer.scene.primitives.add(tileset);
    this._tileset = tileset;
    tileset.show = !this._liteMode;
    this._requestRender();
    tileset.tileLoad.addEventListener(() => this._requestRender());

    const progress = setInterval(() => {
      const raw = Number(tileset.loadProgress);
      if (Number.isFinite(raw) && raw > 1) {
        this.onStatus({ phase: 'streaming', percent: Math.round(raw) });
      }
      this._requestRender();
    }, 350);

    // Ready means "the first tiles are on screen", not "the whole territory
    // has streamed in". On slow links waiting for every tile is a bad first
    // impression, so we hand over after 4 s and let the city fill in.
    this.onStatus({ phase: 'streaming', percent: 0 });
    try {
      let fallbackTimer = 0;
      await new Promise((resolve) => {
        const done = () => {
          clearTimeout(fallbackTimer);
          tileset.initialTilesLoaded.removeEventListener(done);
          resolve();
        };
        fallbackTimer = setTimeout(done, 4000);
        tileset.initialTilesLoaded.addEventListener(done);
      });
    } finally {
      clearInterval(progress);
    }

    tileset.allTilesLoaded.addEventListener(() => this._refreshHeightsSoon());
    this._viewer.camera.moveEnd.addEventListener(() => this._refreshHeightsSoon());
  }

  /* ---------------------------------------------------------------- */
  /* Camera                                                            */
  /* ---------------------------------------------------------------- */

  _clampTarget(lat, lng) {
    return {
      lat: clampNum(lat, APP.bounds.south + 0.004, APP.bounds.north - 0.004),
      lng: clampNum(lng, APP.bounds.west + 0.004, APP.bounds.east - 0.004),
    };
  }

  _requestRender() {
    if (this._viewer && !this._viewer.isDestroyed?.()) this._viewer.scene.requestRender();
  }

  _cameraTo(target, range, pitch, heading) {
    if (!this._viewer) return;
    const Cesium = this._Cesium;
    this._target = this._clampTarget(target.lat, target.lng);
    this._range = clampNum(range, 35, 9000);
    this._pitch = clampNum(pitch, -89.4, -6);
    this._heading = ((heading % 360) + 360) % 360;

    const point = Cesium.Cartesian3.fromDegrees(this._target.lng, this._target.lat, 0);
    this._viewer.camera.lookAt(
      point,
      new Cesium.HeadingPitchRange(
        Cesium.Math.toRadians(this._heading),
        Cesium.Math.toRadians(this._pitch),
        this._range
      )
    );
    this._requestRender();
  }

  _tweenTo(target, range, pitch, heading, ms = 600) {
    cancelAnimationFrame(this._tween);
    const from = {
      lat: this._target.lat,
      lng: this._target.lng,
      range: this._range,
      pitch: this._pitch,
      heading: this._heading,
    };
    const to = {
      lat: target.lat,
      lng: target.lng,
      range: clampNum(range, 35, 9000),
      pitch: clampNum(pitch, -89.4, -6),
      heading: ((heading % 360) + 360) % 360,
    };
    // Shortest way around for heading.
    let dHeading = to.heading - from.heading;
    if (dHeading > 180) dHeading -= 360;
    if (dHeading < -180) dHeading += 360;

    const started = performance.now();
    const step = (now) => {
      const p = ease(Math.min(1, (now - started) / ms));
      this._cameraTo(
        { lat: from.lat + (to.lat - from.lat) * p, lng: from.lng + (to.lng - from.lng) * p },
        from.range + (to.range - from.range) * p,
        from.pitch + (to.pitch - from.pitch) * p,
        from.heading + dHeading * p
      );
      if (p < 1) this._tween = requestAnimationFrame(step);
      else this._tween = null;
    };
    this._tween = requestAnimationFrame(step);
  }

  zoomBy(factor) {
    this._tweenTo(this._target, this._range * factor, this._pitch, this._heading, 380);
  }

  resetView() {
    const pitch = this._topDown ? -89.4 : this._home.pitch;
    this._tweenTo(this._home, this._home.range, pitch, 0, 700);
  }

  // 2D mode: a north-up style top view, still pannable and rotatable around
  // the target; leaving it restores the previous tilt.
  setTopView(on) {
    const next = !!on;
    if (next === this._topDown) return this._topDown;
    if (next) {
      this._pitchBeforeTop = this._pitch;
      this._topDown = true;
      this._tweenTo(this._target, this._range, -89.4, this._heading, 520);
    } else {
      this._topDown = false;
      this._tweenTo(this._target, this._range, this._pitchBeforeTop ?? this._home.pitch, this._heading, 520);
    }
    return this._topDown;
  }

  toggleTopView() {
    return this.setTopView(!this._topDown);
  }

  get topView() {
    return this._topDown;
  }

  // Keyboard panning: move the target by a screen-space offset, rotated by the
  // current heading so "arrow up" always means up on screen.
  nudge(dxPx, dyPx) {
    if (!this._viewer || !this._canvas) return;
    const mpp =
      (2 * this._range * Math.tan((this._fov() / 2) * Math.PI / 180)) / this._canvas.clientHeight;
    const h = (this._heading * Math.PI) / 180;
    const east = (dxPx * Math.cos(h) - dyPx * Math.sin(h)) * mpp;
    const north = (-dxPx * Math.sin(h) - dyPx * Math.cos(h)) * mpp;
    const dLat = north / 111320;
    const dLng = east / (111320 * Math.cos((this._target.lat * Math.PI) / 180));
    this._tweenTo(
      { lat: this._target.lat + dLat, lng: this._target.lng + dLng },
      this._range,
      this._pitch,
      this._heading,
      240
    );
  }

  northUp() {
    this._tweenTo(this._target, this._range, this._pitch, 0, 380);
  }

  // offsetYPx lifts the target above the screen centre so a marker stays
  // visible when a bottom sheet covers part of the map.
  focusOn(lat, lng, { range = 520, pitch = -70, offsetYPx = 0 } = {}) {
    const usePitch = this._topDown ? -89.4 : pitch;
    let target = { lat, lng };
    if (offsetYPx && this._canvas) {
      const mpp = (2 * range * Math.tan((this._fov() / 2) * Math.PI / 180)) / this._canvas.clientHeight;
      const ground = (mpp * Math.abs(offsetYPx)) / Math.max(0.4, Math.sin((Math.abs(usePitch) * Math.PI) / 180));
      const h = (this._heading * Math.PI) / 180;
      const cosLat = Math.cos((lat * Math.PI) / 180) || 0.9;
      // Positive offsetY means "make room at the bottom": move the camera
      // target down-screen, which pushes the point up the screen.
      target = {
        lat: lat - (ground * Math.cos(h)) / 111320,
        lng: lng - (ground * Math.sin(h)) / (111320 * cosLat),
      };
    }
    this._tweenTo(target, range, usePitch, this._heading, 700);
  }

  setPickMode(active) {
    this.root.classList.toggle('is-pick-mode', !!active);
  }

  /* ---------------------------------------------------------------- */
  /* Markers                                                          */
  /* ---------------------------------------------------------------- */

  setFavorites(list) {
    this._favorites = list;
    if (this._ready) this._syncEntities();
  }

  setLabelsVisible(visible) {
    this._labelsVisible = !!visible;
    if (!this._viewer) return;
    const Cesium = this._Cesium;
    const maxDistance = this._labelsVisible ? 20000 : 2600;
    for (const [, entity] of this._entities) {
      if (!entity.label) continue;
      entity.label.show = this._labelsVisible;
      entity.label.distanceDisplayCondition = new Cesium.DistanceDisplayCondition(0, maxDistance);
    }
    this._requestRender();
  }

  _favLabel(fav) {
    return `${fav.emoji ? `${fav.emoji} ` : ''}${fav.name}`;
  }

  _heightReference() {
    const hr = this._Cesium.HeightReference;
    if (this._liteMode) return hr.CLAMP_TO_GROUND ?? hr.NONE;
    return hr.CLAMP_TO_3D_TILE ?? hr.CLAMP_TO_GROUND ?? hr.NONE;
  }

  _syncEntities() {
    if (!this._viewer) return;
    const Cesium = this._Cesium;
    const clampRef = this._heightReference();
    const wanted = new Set((this._favorites || []).map((f) => f.id));

    for (const [id, entity] of this._entities) {
      if (!wanted.has(id) || !Number.isFinite(Number(this._findFav(id)?.lat))) {
        this._viewer.entities.remove(entity);
        this._entities.delete(id);
      }
    }

    for (const fav of this._favorites || []) {
      const lat = Number(fav.lat);
      const lng = Number(fav.lon);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;

      const color = APP.cuisineColors[fav.cuisine] || APP.cuisineColors.other;
      const active = fav.id === this._activeId;
      const existing = this._entities.get(fav.id);

      if (existing) {
        existing.position = Cesium.Cartesian3.fromDegrees(lng, lat, 0);
        existing.billboard.heightReference = clampRef;
        existing.billboard.image = pinSvg(color, active);
        existing.billboard.scale = active ? 1 : 0.74;
        if (existing.label) existing.label.heightReference = clampRef;
        existing.label.text = this._favLabel(fav);
        existing.label.font = active
          ? '700 14px "Noto Sans HK", "Noto Sans CJK HK", sans-serif'
          : '600 12px "Noto Sans HK", "Noto Sans CJK HK", sans-serif';
        existing.label.show = this._labelsVisible;
        existing.label.distanceDisplayCondition = new Cesium.DistanceDisplayCondition(0, this._labelsVisible ? 20000 : 2600);
        continue;
      }

      const entity = this._viewer.entities.add({
        position: Cesium.Cartesian3.fromDegrees(lng, lat, 0),
        billboard: {
          image: pinSvg(color, active),
          heightReference: clampRef,
          verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
          scale: active ? 1 : 0.74,
          // Pins stay a sane size whether the camera is 200 m or 6 km away.
          scaleByDistance: new Cesium.NearFarScalar(300, 1, 6000, 0.4),
          translucencyByDistance: new Cesium.NearFarScalar(5000, 1, 9000, 0.55),
          disableDepthTestDistance: Number.POSITIVE_INFINITY,
        },
        label: {
          text: this._favLabel(fav),
          font: '600 12px "Noto Sans HK", "Noto Sans CJK HK", sans-serif',
          fillColor: Cesium.Color.fromCssColorString('#211f1a'),
          showBackground: true,
          backgroundColor: Cesium.Color.fromCssColorString('#efe7d6').withAlpha(0.96),
          backgroundPadding: new Cesium.Cartesian2(8, 5),
          // Labels sit under the pin so they never fight with the top bar.
          pixelOffset: new Cesium.Cartesian2(0, 6),
          verticalOrigin: Cesium.VerticalOrigin.TOP,
          heightReference: clampRef,
          disableDepthTestDistance: Number.POSITIVE_INFINITY,
          distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, this._labelsVisible ? 20000 : 2600),
        },
      });

      entity.placeId = fav.id;
      entity.label.show = this._labelsVisible;
      this._entities.set(fav.id, entity);
    }
    this._requestRender();
  }

  _findFav(id) {
    return (this._favorites || []).find((f) => f.id === id);
  }

  setActive(id) {
    this._activeId = id;
    if (this._ready) this._syncEntities();
  }

  showPickMarker(lat, lng, labelText = '') {
    if (!this._viewer) return;
    const Cesium = this._Cesium;
    if (this._pickEntity) this._viewer.entities.remove(this._pickEntity);
    const options = {
      position: Cesium.Cartesian3.fromDegrees(lng, lat, 0),
      billboard: {
        image: PICK_PIN,
        heightReference: this._heightReference(),
        verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
        scale: 0.9,
        disableDepthTestDistance: Number.POSITIVE_INFINITY,
      },
    };
    if (labelText) {
      options.label = {
        text: labelText,
        font: '700 12px "Noto Sans HK", sans-serif',
        fillColor: Cesium.Color.fromCssColorString('#fff4e3'),
        showBackground: true,
        backgroundColor: Cesium.Color.fromCssColorString('#b8402a').withAlpha(0.96),
        backgroundPadding: new Cesium.Cartesian2(8, 5),
        pixelOffset: new Cesium.Cartesian2(0, 6),
        verticalOrigin: Cesium.VerticalOrigin.TOP,
        heightReference: this._heightReference(),
        disableDepthTestDistance: Number.POSITIVE_INFINITY,
        distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 6000),
      };
    }
    this._pickEntity = this._viewer.entities.add(options);
    this._requestRender();
  }

  clearPickMarker() {
    if (this._pickEntity && this._viewer) this._viewer.entities.remove(this._pickEntity);
    this._pickEntity = null;
    this._requestRender();
  }

  /**
   * Some tilesets report heights slowly; CLAMP_TO_3D_TILE handles it per frame,
   * but when that enum is unavailable we drop markers onto sampled ground.
   * Sampling is cheap on the camera's move-end event.
   */
  _refreshHeightsSoon() {
    if (this._liteMode) return;
    clearTimeout(this._heightTimer);
    this._heightTimer = setTimeout(() => {
      if (!this._viewer || !this._tileset || !this._Cesium.HeightReference?.CLAMP_TO_3D_TILE) return;
      const scene = this._viewer.scene;
      if (typeof scene.getHeight !== 'function') return;
      const Cesium = this._Cesium;
      for (const [, entity] of this._entities) {
        const carto = Cesium.Cartographic.fromCartesian(entity.position.getValue(this._viewer.clock.currentTime));
        if (!carto) continue;
        const h = scene.getHeight(carto, Cesium.HeightReference.CLAMP_TO_3D_TILE);
        if (Number.isFinite(h)) entity.position = Cesium.Cartesian3.fromDegrees(Cesium.Math.toDegrees(carto.longitude), Cesium.Math.toDegrees(carto.latitude), h + 0.6);
      }
      this._requestRender();
    }, 600);
  }

  /* ---------------------------------------------------------------- */
  /* Lite map / engine                                                */
  /* ---------------------------------------------------------------- */

  setEngine(mode) {
    const next = mode === 'lite' || mode === '3d' ? mode : 'auto';
    this._engine = next;
    if (!this._ready) return Promise.resolve();
    const wantLite = next === 'lite' || (next === 'auto' && this._isMobile);
    if (wantLite && !this._liteMode) return this._enableLite({ notify: false });
    if (!wantLite && this._liteMode) return this._disableLite({ notify: false });
    return Promise.resolve();
  }

  _liteScale() {
    if (!this._viewer) return;
    const dpr = Math.max(1, Math.min(window.devicePixelRatio || 1, 4));
    // Raster tiles are cheap; a little above CSS resolution keeps street
    // labels readable without ever going back to DPR-3 fill rate.
    this._viewer.resolutionScale = Math.max(0.3, Math.min(1, 1.15 / dpr));
  }

  async _enableLite({ notify = true } = {}) {
    if (!this._viewer) return;
    const Cesium = this._Cesium;
    const scene = this._viewer.scene;
    if (!this._globeLayer) {
      scene.globe.show = true;
      scene.globe.depthTestAgainstTerrain = false;
      scene.globe.maximumScreenSpaceError = 4;
      const provider = new Cesium.UrlTemplateImageryProvider({
        url: APP.liteImageryUrl,
        credit: APP.liteImageryCredit,
        maximumLevel: 19,
        minimumLevel: 0,
      });
      this._globeLayer = scene.imageryLayers.addImageryProvider(provider);
      // OSM is a light basemap; dim it so it belongs to the dark app instead
      // of flashing a white rectangle at night.
      this._globeLayer.brightness = 0.4;
      this._globeLayer.contrast = 1.25;
      this._globeLayer.saturation = 0.35;
    }
    scene.globe.show = true;
    // With requestRenderMode the globe can finish loading imagery without a
    // render request, leaving a black canvas. A globe is cheap; render it
    // continuously while lite mode is active.
    scene.requestRenderMode = false;
    if (this._tileset) this._tileset.show = false;
    this._liteMode = true;
    this._liteScale();
    if (this._creditEl) this._creditEl.textContent = APP.attribution.lite;
    this._syncEntities();
    this._requestRender();
    if (notify) this.onStatus({ phase: 'lite' });
  }

  async _disableLite({ notify = true } = {}) {
    if (!this._viewer) return;
    this._liteMode = false;
    this._viewer.scene.globe.show = false;
    this._viewer.scene.requestRenderMode = true;
    if (this._creditEl) this._creditEl.textContent = APP.attribution.tiles;
    this._applyQuality(this._quality, { silent: true });
    if (this._tileset) {
      this._tileset.show = true;
      this._requestRender();
    } else {
      await this._loadTileset();
    }
    this._syncEntities();
    this._refreshHeightsSoon();
    if (notify) this.onStatus({ phase: 'liteOff' });
  }

  get liteMode() {
    return this._liteMode;
  }

  /* ---------------------------------------------------------------- */
  /* Quality                                                          */
  /* ---------------------------------------------------------------- */

  _sse() {
    const q = QUALITY[this._quality] || QUALITY.balanced;
    return this._isMobile ? { idle: q.mobileSse[0], moving: q.mobileSse[1] } : { idle: q.desktopSse[0], moving: q.desktopSse[1] };
  }

  _applyQuality(level, { silent = false } = {}) {
    this._quality = QUALITY[level] ? level : 'balanced';
    const q = QUALITY[this._quality];
    if (this._viewer) {
      // Cesium multiplies resolutionScale by the browser's DPR. Cap the
      // render target to a sensible number of pixels per CSS pixel so a
      // DPR-3 phone does not render almost 3x full resolution.
      const dpr = Math.max(1, Math.min(window.devicePixelRatio || 1, 4));
      const target = this._isMobile ? q.pixelRatio[0] : q.pixelRatio[1];
      this._viewer.resolutionScale = Math.max(0.3, Math.min(1, target / dpr));
    }
    if (this._tileset) this._tileset.maximumScreenSpaceError = this._sse().idle;
    this._requestRender();
    if (!silent) this._refreshHeightsSoon();
  }

  setQuality(level) {
    this._applyQuality(level);
  }

  _setMoving(moving) {
    if (moving) {
      clearTimeout(this._idleTimer);
      this._idleTimer = 0;
      if (this._tileset && !this._liteMode) {
        this._tileset.maximumScreenSpaceError = this._sse().moving;
      }
      this._requestRender();
      return;
    }
    if (this._idleTimer) return;
    this._idleTimer = setTimeout(() => {
      this._idleTimer = 0;
      if (this._tileset && !this._liteMode) this._tileset.maximumScreenSpaceError = this._sse().idle;
      this._requestRender();
    }, 700);
  }

  /* ---------------------------------------------------------------- */
  /* Gestures                                                         */
  /* ---------------------------------------------------------------- */

  _attachGestures() {
    const canvas = this._canvas;
    canvas.addEventListener('pointerdown', this._onPointerDown);
    canvas.addEventListener('pointermove', this._onPointerMove);
    canvas.addEventListener('pointerup', this._onPointerUp);
    canvas.addEventListener('pointercancel', this._onPointerUp);
    canvas.addEventListener('wheel', this._onWheel, { passive: false });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    this._longPressRing = document.createElement('div');
    this._longPressRing.className = 'lp-ring';
    this._longPressRing.hidden = true;
    this.root.appendChild(this._longPressRing);
  }

  _localPoint(e) {
    const rect = this._canvas.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top, cx: e.clientX, cy: e.clientY };
  }

  _onPointerDown(e) {
    // Mouse: left orbits/tilts, right pans the map; middle is ignored. Touch:
    // one finger orbits, two fingers pan and pinch. Only a left-button release
    // counts as a tap on a pin.
    if (e.pointerType === 'mouse' && e.button === 1) return; // middle: nothing
    this._lastButton = e.pointerType === 'mouse' ? e.button : 0;
    this._orbitOnly = this._lastButton === 2; // right button: pan only
    this._pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try { this._canvas.setPointerCapture(e.pointerId); } catch { /* ignore */ }

    if (this._pointers.size === 1) {
      this._dragging = true;
      this._moved = false;
      this._downAt = performance.now();
      const p = this._localPoint(e);
      this._last = { x: e.clientX, y: e.clientY };
      // Long-press to drop a pin belongs to the left button / a finger only.
      if (!this._orbitOnly) this._startLongPress(p);
    } else if (this._pointers.size === 2) {
      this._dragging = false;
      this._cancelLongPress();
      const pts = [...this._pointers.values()];
      this._pinch = {
        dist: Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) || 1,
        mid: { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 },
        range: this._range,
        target: { ...this._target },
      };
    }
    this._setMoving(true);
  }

  _onPointerMove(e) {
    if (!this._pointers.has(e.pointerId)) return;
    this._pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (this._pointers.size >= 2 && this._pinch) {
      const pts = [...this._pointers.values()];
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) || 1;
      const mid = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };

      // Pinch = zoom, two-finger drag = pan across the city.
      const nextRange = clampNum(this._pinch.range * (this._pinch.dist / dist), 35, 9000);
      const metersPerPx = (2 * nextRange * Math.tan((this._fov() / 2) * Math.PI / 180)) / this._canvas.clientHeight;
      const dx = mid.x - this._pinch.mid.x;
      const dy = mid.y - this._pinch.mid.y;
      const headingRad = (this._heading * Math.PI) / 180;
      const cosLat = Math.cos((this._target.lat * Math.PI) / 180) || 0.9;

      // Same pan mapping as one-finger drag: content follows the fingers.
      const eastMeters = (-dx * Math.cos(headingRad) + dy * Math.sin(headingRad)) * metersPerPx;
      const northMeters = (dx * Math.sin(headingRad) + dy * Math.cos(headingRad)) * metersPerPx;

      this._cameraTo(
        {
          lat: this._pinch.target.lat + northMeters / 111320,
          lng: this._pinch.target.lng + eastMeters / (111320 * cosLat),
        },
        nextRange,
        this._pitch,
        this._heading
      );
      this._moved = true;
      return;
    }

    if (!this._dragging) return;

    const dx = e.clientX - this._last.x;
    const dy = e.clientY - this._last.y;
    this._last = { x: e.clientX, y: e.clientY };
    if (Math.abs(dx) + Math.abs(dy) > 3) {
      this._moved = true;
      this._cancelLongPress();
    }
    if (!dx && !dy) return;

    if (this._orbitOnly) {
      // Right-button drag pans the camera 1:1 with the cursor: drag left moves
      // the camera right, drag right moves it left, drag down moves it forward
      // (north) and drag up moves it back. Both axes use the same metres-per-
      // pixel scale, so the same drag distance covers the same ground.
      const mpp =
        (2 * this._range * Math.tan((this._fov() / 2) * Math.PI / 180)) / this._canvas.clientHeight;
      const h = (this._heading * Math.PI) / 180;
      const east = (-dx * Math.cos(h) + dy * Math.sin(h)) * mpp;
      const north = (dx * Math.sin(h) + dy * Math.cos(h)) * mpp;
      this._cameraTo(
        {
          lat: this._target.lat + north / 111320,
          lng: this._target.lng + east / (111320 * Math.cos((this._target.lat * Math.PI) / 180)),
        },
        this._range,
        this._pitch,
        this._heading
      );
      return;
    }

    // Left button on desktop and one finger on a phone orbit the camera:
    // horizontal drag changes heading, vertical drag changes pitch.
    const nextPitch = this._topDown
      ? this._pitch
      : clampNum(this._pitch + dy * 0.22, -86, -6);
    this._cameraTo(
      this._target,
      this._range,
      nextPitch,
      this._heading - dx * 0.3
    );
  }

  _onPointerUp(e) {
    const wasPinching = this._pointers.size >= 2;
    this._pointers.delete(e.pointerId);
    try { this._canvas.releasePointerCapture(e.pointerId); } catch { /* ignore */ }

    this._cancelLongPress();

    if (this._pointers.size === 0) {
      this._dragging = false;
      this._pinch = null;
      this._setMoving(false);

      // A tap is a release that never moved and never became a long press.
      // (We deliberately do not cap the hold time: slow frames on older
      // phones can stretch a normal tap well past 400 ms.)
      if (!this._moved && !wasPinching && !this._longPressFired && this._lastButton === 0) {
        const p = this._localPoint(e);
        this._handleClick(p);
      } else if (wasPinching) {
        this._refreshHeightsSoon();
      }
    } else if (this._pointers.size === 1) {
      this._pinch = null;
      const p = [...this._pointers.values()][0];
      this._last = { x: p.x, y: p.y };
      this._dragging = true;
    }
    if (!this._pointers.size) this._orbitOnly = false;
  }

  _fov() {
    return this._viewer?.camera?.frustum?.fov ? this._viewer.camera.frustum.fov * (180 / Math.PI) : 60;
  }

  _onWheel(e) {
    e.preventDefault();
    const step = Math.exp(e.deltaY * 0.0011);
    this._setMoving(true);
    this._tweenTo(this._target, this._range * step, this._pitch, this._heading, 90);
    clearTimeout(this._wheelIdle);
    this._wheelIdle = setTimeout(() => {
      this._setMoving(false);
      this._refreshHeightsSoon();
    }, 260);
  }

  /* ---------------------------------------------------------------- */
  /* Long press & picking                                             */
  /* ---------------------------------------------------------------- */

  _startLongPress(p) {
    this._cancelLongPress();
    this._longPressFired = false;

    const ring = this._longPressRing;
    ring.hidden = false;
    ring.style.left = `${p.cx}px`;
    ring.style.top = `${p.cy}px`;
    ring.style.setProperty('--fill', '0%');

    const started = performance.now();
    const id = setInterval(() => {
      const progress = Math.min(1, (performance.now() - started) / LONG_PRESS_MS);
      ring.style.setProperty('--fill', `${progress * 100}%`);
      if (progress >= 1) {
        clearInterval(id);
        this._longPressTimer = null;
        this._longPressFired = true;
        ring.hidden = true;
        if (navigator.vibrate) navigator.vibrate(18);
        this._handleLongPress(p);
      }
    }, 40);
    this._longPressTimer = { id, x: p.cx, y: p.cy };
  }

  _cancelLongPress() {
    if (this._longPressTimer) {
      clearInterval(this._longPressTimer.id);
      this._longPressTimer = null;
    }
    if (this._longPressRing) this._longPressRing.hidden = true;
  }

  _handleClick(p) {
    if (this._longPressFired) {
      this._longPressFired = false;
      return;
    }
    const picked = this._viewer.scene.pick(new this._Cesium.Cartesian2(p.x, p.y));
    const entity = picked?.id;
    if (entity?.placeId) {
      this.onSelect(entity.placeId);
    }
  }

  _screenToLatLng(p) {
    const Cesium = this._Cesium;
    const scene = this._viewer.scene;
    const cartesian2 = new Cesium.Cartesian2(p.x, p.y);

    try {
      if (scene.pickPositionSupported) {
        const cartesian = scene.pickPosition(cartesian2);
        if (cartesian) {
          const carto = Cesium.Cartographic.fromCartesian(cartesian);
          if (carto) return { lat: Cesium.Math.toDegrees(carto.latitude), lng: Cesium.Math.toDegrees(carto.longitude) };
        }
      }
    } catch { /* fall through to the ellipsoid */ }

    const cartesian = this._viewer.camera.pickEllipsoid(cartesian2, scene.globe.ellipsoid);
    if (!cartesian) return null;
    const carto = Cesium.Cartographic.fromCartesian(cartesian);
    if (!carto) return null;
    return { lat: Cesium.Math.toDegrees(carto.latitude), lng: Cesium.Math.toDegrees(carto.longitude) };
  }

  _handleLongPress(p) {
    const point = this._screenToLatLng(p);
    if (!point) return;
    const { lat, lng } = point;
    const inHK =
      lat >= APP.bounds.south && lat <= APP.bounds.north && lng >= APP.bounds.west && lng <= APP.bounds.east;
    if (!inHK) return;
    this.showPickMarker(lat, lng);
    this.onPick({ lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)) });
  }

  destroy() {
    cancelAnimationFrame(this._tween);
    clearTimeout(this._idleTimer);
    clearInterval(this._longPressTimer?.id);
    if (this._canvas) {
      this._canvas.removeEventListener('pointerdown', this._onPointerDown);
      this._canvas.removeEventListener('pointermove', this._onPointerMove);
      this._canvas.removeEventListener('pointerup', this._onPointerUp);
      this._canvas.removeEventListener('pointercancel', this._onPointerUp);
      this._canvas.removeEventListener('wheel', this._onWheel);
    }
    this._longPressRing?.remove();
    this._creditEl?.remove();
    this._viewer?.destroy();
    this._viewer = null;
  }
}
