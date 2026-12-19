(function () {
  "use strict";

  // Adapted from the user's Lightning Weather X Pakistan frontend.
  const DIRECT_STRIKES_ENDPOINT = "https://lightningbackend-production.up.railway.app/strikes";
  const API_TIMEZONE = "Asia/Karachi";
  const API_TIMEZONE_OFFSET = "+05:00";
  // Times shown on the map use the viewer's own time zone; API_TIMEZONE_OFFSET still reads the feed's timestamps.
  const VIEW_TIMEZONE = Intl.DateTimeFormat().resolvedOptions().timeZone || API_TIMEZONE;
  const DEFAULT_CENTER = [30.4, 69.3];
  const DEFAULT_ZOOM = 5;
  const AUTO_REFRESH_MS = 15 * 60 * 1000;
  // Radar, satellite and the forecast all cover this area, so the map does not zoom out or pan beyond it.
  const MAP_REGION = [[0, 25], [55, 110]];
  const WEATHER_REFRESH_MS = 5 * 60 * 1000;
  const DAY_MS = 24 * 60 * 60 * 1000;
  const CHECKPOINT_MS = 15 * 60 * 1000;
  const CHECKPOINT_COUNT = 96;
  const TIMELINE_PLAYBACK_MS = 850;
  const MAP_MARKER_LIMIT = 1_500;
  const PMD_RADAR_REFRESH_MS = 5 * 60 * 1000;
  const FIRES_REFRESH_MS = 30 * 60 * 1000;
  const FIRES_VISIBLE_KEY = "wapk.firesVisible";
  const STATIONS_VISIBLE_KEY = "wapk.stationsVisible";
  const STATION_MAP_MAX_MINUTES = 90; // Older readings are left off the map.
  const STATION_LABEL_ZOOM = 9; // Temperatures are written next to the dots from this zoom.
  const STATION_TEMP_STOPS = [[-20, "#6e40aa"], [-10, "#4c6edb"], [0, "#23abd8"], [10, "#1ddfa3"], [20, "#b8f735"], [28, "#f2c931"], [35, "#fd7d27"], [42, "#e0301e"], [50, "#8f0c26"]];
  const FIRES_HOURS_KEY = "wapk.firesHours";
  const FIRE_WINDOWS_HOURS = [24, 48, 72];
  // Colour by how long ago a fire was seen; the key shows the bands inside the chosen window.
  const FIRE_AGE_BANDS = [
    { upTo: 6, colour: "#ff3b1f", label: "< 6 h" },
    { upTo: 12, colour: "#ff8a1f", label: "6–12 h" },
    { upTo: 24, colour: "#f2c14e", label: "12–24 h" },
    { upTo: 48, colour: "#b9855a", label: "1–2 days" },
    { upTo: Infinity, colour: "#8c8c8c", label: "2–3 days" },
  ];
  const STRIKES_VISIBLE_KEY = "wapk.lightningVisible";
  // A frame older than three update cycles (at least 30 minutes) means that radar is offline.
  const PMD_STALE_CYCLES = 3;
  const PMD_PRODUCT_NAMES = { sri: "surface rain rate", cappi01: "1 km rain rate", rain12: "12-hour rainfall" };
  const API_BASE_URL = "https://lightning-weatherx-pk-api.mashhood-droid.workers.dev";
  // ECMWF forecast map data, published every 6 hours by pipeline/build_forecast.py.
  // The preview site (and ?data=preview) reads the forecast data published to its preview branch, so new data
  // formats can be tried before the live site uses them.
  const FORECAST_DATA_URL = location.hostname.startsWith("health-preview") || new URLSearchParams(location.search).get("data") === "preview"
    ? "https://preview.wapk-forecast.pages.dev/"
    : "https://wapk-forecast.pages.dev/";
  const LEAFLET_BASE = "https://unpkg.com/leaflet@1.9.4/dist/";

  const els = {
    stage: document.getElementById("radarMapStage"),
    map2dButton: document.getElementById("map2dButton"),
    map3dButton: document.getElementById("map3dButton"),
    layersButton: document.getElementById("mapLayersButton"),
    mapSearchForm: document.getElementById("mapSearchForm"),
    mapSearchInput: document.getElementById("mapSearchInput"),
    mapSearchResults: document.getElementById("mapSearchResults"),
    mapLocateButton: document.getElementById("mapLocateButton"),
    alertCard: document.getElementById("radarAlertCard"),
    alertList: document.getElementById("radarAlertList"),
    alertText: document.getElementById("radarAlertText"),
    alertTitle: document.getElementById("radarAlertTitle"),
    autoRefreshToggle: document.getElementById("radarAutoRefreshToggle"),
    clearAlertsButton: document.getElementById("radarClearAlertsButton"),
    connectionStatus: document.getElementById("radarConnectionStatus"),
    feedDate: document.getElementById("radarFeedDate"),
    feedList: document.getElementById("radarFeedList"),
    lastUpdated: document.getElementById("radarLastUpdated"),
    latestTimelineButton: document.getElementById("radarLatestTimelineButton"),
    liveDot: document.querySelector("#mapsView .live-dot"),
    locateButton: document.getElementById("radarLocateButton"),
    mapHeadline: document.getElementById("radarMapHeadline"),
    mapSubline: document.getElementById("radarMapSubline"),
    mapTheme: document.getElementById("radarMapTheme"),
    nearbyStrikes: document.getElementById("radarNearbyStrikes"),
    nearestStrike: document.getElementById("radarNearestStrike"),
    newestStrike: document.getElementById("radarNewestStrike"),
    notificationButton: document.getElementById("radarNotificationButton"),
    pmdLegend: document.getElementById("radarPmdLegend"),
    pmdProduct: document.getElementById("radarPmdProduct"),
    pmdStatus: document.getElementById("radarPmdStatus"),
    pmdToggle: document.getElementById("radarPmdToggle"),
    imdToggle: document.getElementById("radarImdToggle"),
    imdStatus: document.getElementById("radarImdStatus"),
    radarLegend: document.getElementById("radarRadarLegend"),
    forecastLegend: document.getElementById("radarForecastLegend"),
    radiusInput: document.getElementById("radarRadiusInput"),
    radiusValue: document.getElementById("radarRadiusValue"),
    satelliteProduct: document.getElementById("radarSatelliteProduct"),
    satelliteToggle: document.getElementById("radarSatelliteToggle"),
    satelliteLegend: document.getElementById("radarSatelliteLegend"),
    firesToggle: document.getElementById("radarFiresToggle"),
    stationsToggle: document.getElementById("radarStationsToggle"),
    stationsNote: document.getElementById("radarStationsNote"),
    stationListButton: document.getElementById("stationListButton"),
    stationPanel: document.getElementById("stationPanel"),
    stationPanelClose: document.getElementById("stationPanelClose"),
    stationPanelCount: document.getElementById("stationPanelCount"),
    stationPanelShow: document.getElementById("stationPanelShow"),
    stationSearch: document.getElementById("stationSearch"),
    stationSort: document.getElementById("stationSort"),
    stationArea: document.getElementById("stationArea"),
    stationTempToggle: document.getElementById("radarStationTempToggle"),
    stationTempLegend: document.getElementById("radarStationTempLegend"),
    stationList: document.getElementById("stationList"),
    firesNote: document.getElementById("radarFiresNote"),
    firesWindowWrap: document.getElementById("radarFiresWindowWrap"),
    firesWindow: document.getElementById("radarFiresWindow"),
    satelliteBar: document.getElementById("radarSatelliteBar"),
    satellitePlay: document.getElementById("radarSatellitePlay"),
    satelliteSlider: document.getElementById("radarSatelliteSlider"),
    satelliteTime: document.getElementById("radarSatelliteTime"),
    refreshButton: document.getElementById("radarRefreshButton"),
    searchForm: document.getElementById("radarSearchForm"),
    searchInput: document.getElementById("radarSearchInput"),
    searchResults: document.getElementById("radarSearchResults"),
    soundToggle: document.getElementById("radarSoundToggle"),
    strikesToggle: document.getElementById("radarStrikesToggle"),
    targetSummary: document.getElementById("radarTargetSummary"),
    timeFilter: document.getElementById("radarTimeFilter"),
    timelineBars: document.getElementById("radarTimelineBars"),
    timelineLabel: document.getElementById("radarTimelineLabel"),
    timelinePlayButton: document.getElementById("radarTimelinePlayButton"),
    timelineRangeButtons: document.querySelectorAll("#mapsView [data-timeline-hours]"),
    timelineRangeLabel: document.getElementById("radarTimelineRangeLabel"),
    timelineSlider: document.getElementById("radarTimelineSlider"),
    timelineWindow: document.getElementById("radarTimelineWindow"),
    toastStack: document.getElementById("radarToastStack"),
    totalStrikes: document.getElementById("radarTotalStrikes"),
    visibleStrikes: document.getElementById("radarVisibleStrikes"),
    weatherLayerStatus: document.getElementById("radarWeatherLayerStatus"),
    weatherOpacityInput: document.getElementById("radarWeatherOpacityInput"),
  };
  // icons.js has already rendered the button's icon; keep that markup to restore after "Locating…".
  const LOCATE_BUTTON_HTML = els.locateButton.innerHTML;

  const state = {
    visible: false,
    initialized: false,
    initPromise: null,
    theme: "dark",
    placeKey: "",
    pendingPlace: null,
    fetchControllers: new Map(),
    locationRequest: 0,
    searchRequest: 0,
    notificationsEnabled: false,
    feedHealthy: false,
    alertedStrikeIds: new Set(),
    audioContext: null,
    autoRefreshTimer: null,
    currentTileLayer: null,
    feedMeta: null,
    firstFit: false,
    lastFetchAt: null,
    map: null,
    nearbyStrikes: [],
    forecast: null,
    pmdFetchAt: 0,
    pmdLayer: null,
    pmdRadar: null,
    pmdRequest: 0,
    radiusCircle: null,
    radiusKm: 25,
    satelliteFetchAt: 0,
    satelliteMeta: null,
    satelliteOverlay: null,
    satellitePending: null,
    satelliteRequest: 0,
    // The image time picked on the satellite bar; null follows the newest image.
    satelliteTime: null,
    satellitePlayTimer: null,
    satelliteHold: 0,
    searchMarker: null,
    strikeLayer: null,
    strikes: [],
    strikesVisible: true,
    target: null,
    targetLayer: null,
    timeline: [],
    timelineIndex: CHECKPOINT_COUNT - 1,
    timelineLive: true,
    timelinePlaybackTimer: null,
    timelinePlaying: false,
    timelineRangeHours: 24,
    userWatchId: null,
    visibleStrikes: [],
    weatherRefreshTimer: null,
  };

  const tileLayers = {
    standard: {
      url: "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
      options: {
        maxZoom: 19,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      },
    },
    hot: {
      url: "https://{s}.tile.openstreetmap.fr/hot/{z}/{x}/{y}.png",
      options: {
        maxZoom: 19,
        attribution:
          '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>, Tiles courtesy of HOT',
      },
    },
    // CARTO's dark basemap now returns "API KEY REQUIRED" tiles, so use Esri's keyless dark canvas plus its label layer.
    dark: {
      url: "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}",
      labelsUrl: "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}",
      options: {
        maxZoom: 19,
        maxNativeZoom: 16,
        attribution: 'Tiles &copy; <a href="https://www.esri.com/">Esri</a> &mdash; Esri, HERE, Garmin, &copy; OpenStreetMap contributors',
      },
    },
  };

  window.AtmosRadar = { show, hide, setPlace, setTheme };

  function isActive() {
    return state.visible && !document.hidden;
  }

  async function show({ place, theme } = {}) {
    state.visible = true;
    setTheme(theme || document.documentElement.dataset.theme);
    if (place) setPlace(place);
    if (!state.initialized) {
      setConnection("loading", "Loading interactive radar…");
      try {
        state.initPromise ||= loadLeaflet();
        await state.initPromise;
        if (!state.visible) return false;
        if (!state.initialized) {
          initMap();
          bindEvents();
          state.initialized = true;
          updateNotificationButton();
          renderDashboard();
        }
      } catch (error) {
        state.initPromise = null;
        if (state.map && !state.initialized) {
          state.map.remove();
          state.map = null;
        }
        setConnection("error", "Map could not load — reopen Maps to retry");
        els.mapHeadline.textContent = "Map unavailable";
        els.mapSubline.textContent = "Check your connection, then return to weather and open Maps again.";
        return false;
      }
    }
    applyPendingPlace();
    state.map.invalidateSize({ pan: false });
    window.requestAnimationFrame(() => {
      if (state.visible && state.map) state.map.invalidateSize({ pan: false });
    });
    resume();
    return true;
  }

  function hide() {
    state.visible = false;
    pause();
  }

  function pause() {
    stopTimelinePlayback();
    state.forecast?.pause();
    clearInterval(state.autoRefreshTimer);
    clearInterval(state.weatherRefreshTimer);
    state.autoRefreshTimer = null;
    state.weatherRefreshTimer = null;
    state.fetchControllers.forEach((controller) => controller.abort());
    state.fetchControllers.clear();
    state.searchRequest += 1;
    state.locationRequest += 1;
    resetLocateButton();
    if (state.userWatchId !== null) navigator.geolocation.clearWatch(state.userWatchId);
    state.userWatchId = null;
    if (state.audioContext?.state === "running") state.audioContext.suspend().catch(() => {});
    state.map?.stop();
    state.imdRadar?.setVisible(false);
  }

  function resume() {
    if (!isActive() || !state.initialized) return;
    if (!state.lastFetchAt || Date.now() - state.lastFetchAt.getTime() >= AUTO_REFRESH_MS || !state.feedHealthy) fetchStrikes(true);
    if (Date.now() - state.satelliteFetchAt >= WEATHER_REFRESH_MS) fetchSatellite(true);
    if (Date.now() - state.pmdFetchAt >= PMD_RADAR_REFRESH_MS) fetchPmdRadar(true);
    else renderPmdRadar();
    if (els.firesToggle.checked && Date.now() - (state.firesFetchAt || 0) >= FIRES_REFRESH_MS) fetchFires();
    scheduleAutoRefresh();
    scheduleWeatherRefresh();
    state.forecast?.resume();
  }

  function loadLeaflet() {
    return new Promise((resolve, reject) => {
      let scriptReady = Boolean(window.L);
      let cssReady = Boolean(document.getElementById("radarLeafletCss")?.sheet);
      let script;
      let css;
      const timer = window.setTimeout(() => fail(), 20_000);
      const done = () => {
        if (!scriptReady || !cssReady) return;
        clearTimeout(timer);
        resolve();
      };
      const fail = () => {
        clearTimeout(timer);
        if (!scriptReady) script?.remove();
        if (!cssReady) css?.remove();
        reject(new Error("Map library unavailable"));
      };
      if (!cssReady) {
        document.getElementById("radarLeafletCss")?.remove();
        css = document.createElement("link");
        css.id = "radarLeafletCss";
        css.rel = "stylesheet";
        css.href = `${LEAFLET_BASE}leaflet.css`;
        css.integrity = "sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY=";
        css.crossOrigin = "anonymous";
        css.onload = () => { cssReady = true; done(); };
        css.onerror = fail;
        document.head.appendChild(css);
      }
      if (!scriptReady) {
        script = document.createElement("script");
        script.src = `${LEAFLET_BASE}leaflet.js`;
        script.integrity = "sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo=";
        script.crossOrigin = "anonymous";
        script.onload = () => { scriptReady = Boolean(window.L); scriptReady ? done() : fail(); };
        script.onerror = fail;
        document.head.appendChild(script);
      }
      done();
    });
  }

  function validCoordinates(lat, lon) {
    return Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;
  }

  function setPlace(place) {
    const lat = Number(place?.latitude);
    const lon = Number(place?.longitude);
    if (place?.latitude == null || place?.longitude == null || !validCoordinates(lat, lon)) return;
    const key = `${lat.toFixed(5)},${lon.toFixed(5)}`;
    if (key === state.placeKey) return;
    state.placeKey = key;
    state.pendingPlace = { lat, lon, label: [...new Set([place.name, place.admin1, place.country].filter(Boolean))].join(", "), type: "dashboard" };
    applyPendingPlace();
  }

  function applyPendingPlace() {
    if (!state.initialized || !state.visible || !state.pendingPlace) return;
    setTarget(state.pendingPlace, false);
    state.map.setView([state.pendingPlace.lat, state.pendingPlace.lon], 8, { animate: false });
    // The picker starts on the dashboard's place (the visitor's location on first visit).
    state.forecast?.setPicker(state.pendingPlace.lat, state.pendingPlace.lon);
    state.pendingPlace = null;
  }

  function setTheme(theme) {
    state.theme = theme === "light" ? "light" : "dark";
    if (state.initialized && els.mapTheme.value === "auto") setTileLayer("auto");
    state.forecast?.setTheme(state.theme);
    if (state.initialized) renderSatellite();
    styleBorders();
  }

  function initMap() {
    state.map = L.map("radarMap", {
      zoomControl: false,
      preferCanvas: true,
      maxBounds: L.latLngBounds(MAP_REGION),
      maxBoundsViscosity: 1,
      // Quarter-level zoom steps let the widest view match the region exactly; the buttons still move one level.
      zoomSnap: 0.25,
    }).setView(DEFAULT_CENTER, DEFAULT_ZOOM);
    limitZoomToRegion();

    L.control.zoom({ position: "bottomright" }).addTo(state.map);
    // Satellite images sit above the base map and forecast colours, below PMD radar and wind.
    state.map.createPane("satellite").style.zIndex = "320";
    state.map.getPane("satellite").style.pointerEvents = "none";
    state.map.on("zoomend", () => syncHrvLayer());
    // PMD radar sits above the base map and satellite tiles but below the radius circle and strikes.
    state.map.createPane("pmdRadar");
    state.map.getPane("pmdRadar").style.zIndex = "350";
    state.map.getPane("pmdRadar").style.pointerEvents = "none";
    state.pmdLayer = L.layerGroup().addTo(state.map);
    // IMD India radars (north-west) in the same pane, shown with the Radar layer (imdradar.js).
    state.imdRadar = window.WapkImdRadar?.attach(state.map, {
      pane: "pmdRadar",
      apiUrl,
      getOpacity: getWeatherOpacity,
      onStatus: renderImdStatus,
    }) || null;
    els.imdToggle.checked = readImdPreference();
    // Legends move when another one appears or changes size (the forecast legend is drawn by forecast.js).
    const legendWatch = new MutationObserver(stackLegends);
    [els.forecastLegend, els.satelliteLegend, els.stationTempLegend].forEach((legend) => legend && legendWatch.observe(legend, { attributes: true, attributeFilter: ["hidden"], childList: true, subtree: true }));
    window.addEventListener("resize", stackLegends);
    // Active fires (NASA FIRMS), drawn on one canvas for speed. It sits above Leaflet's overlay pane (400), whose
    // full-map canvas would otherwise catch clicks meant for a fire; clicks between fires still reach the map.
    state.map.createPane("fires").style.zIndex = "410";
    state.fireRenderer = L.canvas({ pane: "fires", padding: 0.3 });
    state.fireLayer = L.layerGroup();
    els.firesToggle.checked = readFiresPreference();
    els.firesWindow.value = String(readFiresHours());
    els.firesWindowWrap.hidden = !els.firesToggle.checked;
    if (els.firesToggle.checked) state.fireLayer.addTo(state.map);
    // WeatherPK's weather stations: a dot per station coloured by its temperature (rain gauges show only while
    // they have caught rain today), with the temperature written beside it once zoomed in.
    state.map.createPane("stations").style.zIndex = "415";
    state.stationRenderer = L.canvas({ pane: "stations", padding: 0.3 });
    state.stationLayer = L.layerGroup();
    state.stationLabels = L.layerGroup();
    els.stationsToggle.checked = readStationsPreference();
    state.map.on("zoomend moveend", renderStationLabels);
    document.addEventListener("atmos:stations", () => { renderStationAreas(); renderStations(); renderStationList(); });
    document.addEventListener("atmos:unit", () => { renderStationLabels(); renderStationList(); });
    if (els.stationsToggle.checked) showStations(true);
    // Temperatures measured by the stations, spread between them (station temps layer).
    state.map.createPane("stationTemps").style.zIndex = "330";
    state.map.getPane("stationTemps").style.pointerEvents = "none";
    els.stationTempToggle.addEventListener("change", () => {
      if (els.stationTempToggle.checked) state.forecast?.setEnabled(false);
      renderStationTemps();
    });
    document.addEventListener("atmos:stations", () => renderStationTemps());
    document.addEventListener("atmos:unit", () => renderStationTempLegend());
    state.strikeLayer = L.layerGroup();
    setStrikesVisible(readStrikesPreference(), false);
    // Country borders, coastlines and Pakistan's provinces, drawn crisply above the forecast colours and wind like
    // Windy (the base map's own borders fade under the colours). Below place names.
    state.map.createPane("boundaries").style.zIndex = "385";
    state.map.getPane("boundaries").style.pointerEvents = "none";
    loadBorders();
    // Place names stay readable above the forecast colours and wind.
    state.map.createPane("mapLabels").style.zIndex = "390";
    state.map.getPane("mapLabels").style.pointerEvents = "none";
    // The 3D globe sits over the flat map and shows the same forecast picture and wind (globe.js).
    state.globe = window.WapkGlobe?.attach(els.stage, {
      onPick: (lat, lon) => {
        state.forecast?.setPicker(lat, lon);
        state.pointForecast?.open(lat, lon);
      },
    }) || null;
    // Whatever the flat map adds or removes (satellite and radar pictures, fires, strikes) follows on the globe.
    state.map.on("layeradd layerremove", scheduleGlobeOverlays);
    els.map2dButton?.addEventListener("click", () => setGlobeView(false));
    els.map3dButton?.addEventListener("click", () => setGlobeView(true));
    state.forecast = window.WapkForecast?.attach(state.map, {
      onDraw: (draw) => state.globe?.setDraw(draw),
      url: FORECAST_DATA_URL,
      theme: state.theme,
      getUnit: () => window.Atmos?.unit,
      // Windy-style picker: its bubble opens the point forecast, which follows the picker and the map's time.
      onPickerOpen: (lat, lon) => state.pointForecast?.open(lat, lon),
      onPickerMoved: (lat, lon) => {
        if (state.pointForecast?.isOpen()) state.pointForecast.open(lat, lon);
      },
      onTimeChange: (ms) => state.pointForecast?.setTime(ms),
      // With Windy-style infrared on, the picker shows the cloud-top (or ground) temperature under it.
      pickerReading: (lat, lon) => satelliteReading(lat, lon),
      // Choosing a forecast layer hides satellite and radar; they can be turned back on by hand.
      onLayerChosen: () => {
        if (els.satelliteToggle.checked) {
          els.satelliteToggle.checked = false;
          renderSatellite();
        }
        if (els.pmdToggle.checked) {
          els.pmdToggle.checked = false;
          renderPmdRadar();
        }
      },
    }) || null;
    state.pointForecast = window.WapkPointForecast?.attach(els.stage, {
      onTimeSelect: (ms) => state.forecast?.setTimeTo(ms),
    }) || null;
    // Searching a place moves the map and picker there and opens its forecast.
    window.WapkPointForecast?.attachSearch(els.mapSearchForm, els.mapSearchInput, els.mapSearchResults, (lat, lon, label) => {
      state.map.flyTo([lat, lon], Math.max(state.map.getZoom(), 7), { duration: 0.7 });
      if (state.globe?.isVisible()) state.globe.flyTo(lat, lon, 5);
      state.forecast?.setPicker(lat, lon);
      state.pointForecast?.open(lat, lon, label);
    });
    // The search box's locate button: the same, for the device's position.
    els.mapLocateButton?.addEventListener("click", () => {
      if (!navigator.geolocation) {
        showToast("Location is not available in this browser.", "danger");
        return;
      }
      els.mapLocateButton.classList.add("is-busy");
      navigator.geolocation.getCurrentPosition(
        ({ coords }) => {
          els.mapLocateButton.classList.remove("is-busy");
          state.map.flyTo([coords.latitude, coords.longitude], Math.max(state.map.getZoom(), 9), { duration: 0.7 });
          if (state.globe?.isVisible()) state.globe.flyTo(coords.latitude, coords.longitude, 6);
          state.forecast?.setPicker(coords.latitude, coords.longitude);
          state.pointForecast?.open(coords.latitude, coords.longitude, "Current location");
        },
        (error) => {
          els.mapLocateButton.classList.remove("is-busy");
          showToast(error.code === 1 ? "Location permission was denied." : `Location unavailable: ${error.message}`, "danger");
        },
        { enableHighAccuracy: true, maximumAge: 60_000, timeout: 12_000 },
      );
    });
    // On phones the layer list is a sheet opened from the round Layers button; tapping the map closes it.
    els.layersButton.addEventListener("click", () => setLayersOpen(!els.stage.classList.contains("is-rail-open")));
    state.map.on("click", () => setLayersOpen(false));
    state.targetLayer = L.layerGroup().addTo(state.map);
    setTileLayer(els.mapTheme.value || "auto");
    observeMapSize();
  }

  function bindEvents() {
    els.refreshButton.addEventListener("click", () => {
      userGesture();
      fetchStrikes(false);
      fetchSatellite(false);
      fetchPmdRadar(false);
    });

    els.imdToggle.addEventListener("change", () => {
      saveImdPreference(els.imdToggle.checked);
      syncImdRadar();
    });

    els.pmdToggle.addEventListener("change", () => {
      // Turning radar on hides the forecast colours; the Forecast button brings them back on top.
      if (els.pmdToggle.checked) state.forecast?.setEnabled(false);
      if (els.pmdToggle.checked && Date.now() - state.pmdFetchAt >= PMD_RADAR_REFRESH_MS) fetchPmdRadar(false);
      else renderPmdRadar();
    });

    els.pmdProduct.addEventListener("change", renderPmdRadar);

    els.strikesToggle.addEventListener("click", () => {
      setStrikesVisible(!state.strikesVisible, true);
      // Like radar and satellite, turning lightning on hides the forecast colours and wind so it shows on its own.
      if (state.strikesVisible) state.forecast?.setEnabled(false);
    });

    els.locateButton.addEventListener("click", () => {
      userGesture();
      requestCurrentLocation();
    });

    els.notificationButton.addEventListener("click", () => {
      userGesture();
      enableNotifications();
    });

    els.radiusInput.addEventListener("input", () => {
      state.radiusKm = Number(els.radiusInput.value);
      els.radiusValue.textContent = state.radiusKm;
      renderTarget();
      evaluateAlerts();
      renderStrikes();
      renderDashboard();
    });

    els.timeFilter.addEventListener("change", () => {
      updateVisibleStrikes();
      evaluateAlerts();
      renderStrikes();
      renderDashboard();
    });

    els.timelineSlider.addEventListener("input", () => {
      stopTimelinePlayback();
      selectTimelineIndex(Number(els.timelineSlider.value));
    });

    els.latestTimelineButton.addEventListener("click", () => {
      stopTimelinePlayback();
      moveTimelineToLatest();
    });

    els.timelinePlayButton.addEventListener("click", () => {
      toggleTimelinePlayback();
    });

    els.timelineRangeButtons.forEach((button) => {
      button.addEventListener("click", () => {
        stopTimelinePlayback();
        setTimelineRange(Number(button.dataset.timelineHours));
      });
    });

    els.mapTheme.addEventListener("change", () => {
      setTileLayer(els.mapTheme.value);
    });

    els.firesToggle.addEventListener("change", () => {
      saveFiresPreference(els.firesToggle.checked);
      els.firesWindowWrap.hidden = !els.firesToggle.checked;
      if (els.firesToggle.checked) {
        state.fireLayer.addTo(state.map);
        if (!state.fires || Date.now() - (state.firesFetchAt || 0) >= FIRES_REFRESH_MS) fetchFires();
        else renderFires();
      } else {
        state.map.removeLayer(state.fireLayer);
        renderFiresNote();
      }
    });

    els.stationsToggle.addEventListener("change", () => {
      saveStationsPreference(els.stationsToggle.checked);
      showStations(els.stationsToggle.checked);
    });
    els.stationPanelShow.addEventListener("change", () => {
      els.stationsToggle.checked = els.stationPanelShow.checked;
      els.stationsToggle.dispatchEvent(new Event("change"));
    });
    els.stationListButton.addEventListener("click", () => setStationPanelOpen(els.stationPanel.hidden));
    els.stationPanelClose.addEventListener("click", () => { setStationPanelOpen(false); els.stationListButton.focus(); });
    els.stationPanel.addEventListener("keydown", (event) => {
      if (event.key === "Escape") { setStationPanelOpen(false); els.stationListButton.focus(); }
    });
    els.stationSearch.addEventListener("input", renderStationList);
    els.stationSort.addEventListener("change", () => { saveStationSort(els.stationSort.value); renderStationList(); });
    els.stationSort.value = readStationSort();
    els.stationArea.addEventListener("change", () => {
      saveStationArea(els.stationArea.value);
      renderStations();
      renderStationList();
      fitStationArea();
    });

    els.firesWindow.addEventListener("change", () => {
      saveFiresHours(Number(els.firesWindow.value));
      fetchFires();
    });

    els.satelliteToggle.addEventListener("change", () => {
      if (els.satelliteToggle.checked) state.forecast?.setEnabled(false);
      if (els.satelliteToggle.checked && !state.satelliteMeta) fetchSatellite(false);
      else renderSatellite();
    });

    els.satelliteProduct.addEventListener("change", () => {
      // Picking a product also switches the satellite layer on (and the forecast colours off).
      els.satelliteToggle.checked = true;
      state.forecast?.setEnabled(false);
      renderSatellite();
    });

    els.satelliteSlider.addEventListener("input", () => {
      stopSatellitePlayback();
      const frames = satelliteFrames(currentSatelliteProduct());
      const index = Number(els.satelliteSlider.value);
      state.satelliteTime = index >= frames.length - 1 ? null : frames[index];
      // While dragging, pictures are drawn at reduced size so each step keeps up; full size on release.
      state.satelliteScrubbing = true;
      renderSatellite();
    });
    els.satelliteSlider.addEventListener("change", () => {
      state.satelliteScrubbing = false;
      renderSatellite();
    });

    els.satellitePlay.addEventListener("click", () => (state.satellitePlayTimer ? stopSatellitePlayback() : startSatellitePlayback()));

    els.weatherOpacityInput.addEventListener("input", () => {
      updateWeatherOpacity();
    });

    els.autoRefreshToggle.addEventListener("change", scheduleAutoRefresh);

    els.soundToggle.addEventListener("change", () => {
      showToast(els.soundToggle.checked ? "Sound alarm enabled." : "Sound alarm muted.");
    });

    els.clearAlertsButton.addEventListener("click", () => {
      state.nearbyStrikes.forEach((strike) => state.alertedStrikeIds.add(strike.id));
      showToast("Current nearby strikes acknowledged.", "success");
      renderDashboard();
    });

    els.searchForm.addEventListener("submit", (event) => {
      event.preventDefault();
      userGesture();
      performSearch(els.searchInput.value.trim());
    });

    window.addEventListener("online", () => {
      if (isActive()) { fetchStrikes(false); fetchSatellite(true); }
    });

    window.addEventListener("offline", () => {
      if (state.initialized) { state.feedHealthy = false; setConnection("error", "Offline — displayed data may be outdated"); }
    });
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) pause();
      else resume();
    });
  }

  function setTileLayer(name) {
    if (name === "auto") name = state.theme === "dark" ? "dark" : "standard";
    const selected = tileLayers[name] || tileLayers.standard;
    if (state.currentTileLayer) {
      state.map.removeLayer(state.currentTileLayer);
    }
    const base = L.tileLayer(selected.url, selected.options);
    state.currentTileLayer = selected.labelsUrl
      ? L.layerGroup([base, L.tileLayer(selected.labelsUrl, { ...selected.options, attribution: "", pane: "mapLabels" })])
      : base;
    state.currentTileLayer.addTo(state.map);
  }

  // List of stored Meteosat images (one whole-region picture per product), refreshed every few minutes.
  async function fetchSatellite(silent) {
    if (!silent) setWeatherStatus("Checking for the latest satellite images…");
    try {
      const response = await fetchWithTimeout(apiUrl("/api/satellite"), 20_000);
      if (!response.ok) throw new Error(`satellite list returned ${response.status}`);
      const payload = await response.json();
      if (!payload?.success || !Array.isArray(payload.products)) throw new Error("satellite list is unavailable");
      state.satelliteMeta = payload;
      state.satelliteFetchAt = Date.now();
      renderSatellite();
    } catch (error) {
      const message = error instanceof Error ? error.message : "satellite refresh failed";
      setWeatherStatus(`Satellite images could not refresh: ${message}.`);
      if (!silent && els.satelliteToggle.checked) showToast(`Satellite images could not refresh: ${message}`, "danger");
    }
  }

  async function fetchPmdRadar(silent) {
    if (!els.pmdToggle.checked) {
      renderPmdRadar();
      return;
    }
    const request = ++state.pmdRequest;
    if (!silent) setPmdStatus("Loading PMD radar…");

    try {
      const response = await fetchWithTimeout(apiUrl("/api/pmd-radar"), 20_000);
      if (!response.ok) throw new Error(`Radar returned ${response.status}`);
      const payload = await response.json();
      if (request !== state.pmdRequest) return;
      if (!payload?.success || !Array.isArray(payload.sites)) throw new Error("radar data is unavailable");
      state.pmdRadar = payload;
      state.pmdFetchAt = Date.now();
      renderPmdRadar();
    } catch (error) {
      if (request !== state.pmdRequest) return;
      const message = error instanceof Error ? error.message : "radar refresh failed";
      // Keep showing the last good frames; only the status explains the failed refresh.
      if (state.pmdRadar) renderPmdRadar();
      setPmdStatus(`PMD radar could not refresh: ${message}.${state.pmdRadar ? " Showing the last loaded images." : ""}`);
      if (!silent) showToast(`PMD radar could not refresh: ${message}`, "danger");
    }
  }

  function renderPmdRadar() {
    syncImdRadar();
    state.pmdLegendProduct = null;
    renderRadarLegend();
    state.pmdLayer.clearLayers();
    els.pmdLegend.hidden = true;
    els.pmdProduct.disabled = !els.pmdToggle.checked;
    if (!els.pmdToggle.checked) {
      setPmdStatus("Radar from PMD Islamabad and Karachi.");
      return;
    }
    if (!state.pmdRadar) return;

    const code = els.pmdProduct.value;
    // Each entry is status text, plus the radar's bounds when it is drawn so the visitor can jump to it.
    const lines = [];
    let legend = null;
    let pmdDrawn = false;
    state.pmdRadar.sites.forEach((site) => {
      const product = site.products.find((item) => item.code === code);
      const frame = product?.frames[product.frames.length - 1];
      if (!product || !frame) {
        lines.push({ text: `${site.name}: no images for this product` });
        return;
      }
      legend ||= product;
      const frameMs = Date.parse(frame.time);
      const maxAgeMs = pmdMaxAgeMs(product);
      const bounds = site.bounds[String(product.radiusKm)];
      // An old frame drawn as if current would show rain that has long gone, so stale products are listed, not drawn.
      if (Date.now() - frameMs > maxAgeMs) {
        // PMD's flags cannot tell a dry radar from a dead one. A running radar keeps at least one product
        // updating (12-hour rainfall arrives hourly), so a site where every product has stopped is offline.
        const running = site.products.some(isPmdFrameCurrent);
        if (site.maintenance || !site.upstreamOk) {
          const reason = site.maintenance ? "under maintenance" : "PMD radar server unreachable";
          lines.push({ text: `${site.name}: ${reason}, no new ${pmdProductName(product)} image since ${formatRadarDateTime(frameMs)} (${formatAge(frameMs)})` });
        } else if (!running) {
          const lastMs = Math.max(...site.products.map((item) => Date.parse(item.frames[item.frames.length - 1]?.time)).filter(Number.isFinite));
          lines.push({ text: `${site.name}: radar offline since ${formatRadarDateTime(lastMs)} (${formatAge(lastMs)})` });
        } else {
          // Running but no current image for this product: there is no rain for it to show.
          if (site.center && Number.isFinite(product.radiusKm)) {
            L.circle(site.center, {
              pane: "pmdRadar",
              radius: product.radiusKm * 1000,
              color: "#7fb6e6",
              weight: 1,
              dashArray: "4 6",
              fill: false,
              interactive: false,
            }).addTo(state.pmdLayer);
          }
          lines.push({ text: `${site.name}: radar running, no rain showing`, bounds, name: site.name, quiet: true });
        }
        // PMD's products update independently, so point to one from this radar that is still current.
        const current = site.products.find((item) => item.code !== code && isPmdFrameCurrent(item));
        if (current) lines.push({ text: `${site.name} ${pmdProductName(current)} is up to date. Show it`, product: current.code });
        return;
      }
      if (!bounds) {
        lines.push({ text: `${site.name}: map position unavailable` });
        return;
      }
      L.imageOverlay(frame.url, bounds, {
        pane: "pmdRadar",
        className: "pmd-radar-frame",
        opacity: getWeatherOpacity(),
        interactive: false,
        attribution: 'Radar &copy; <a href="https://radar.weather.gov.pk/jbirds" target="_blank" rel="noopener noreferrer">PMD J-BIRDS</a>',
      }).addTo(state.pmdLayer);
      lines.push({ text: `${site.name}: live, ${formatRadarTime(frameMs)} (${formatAge(frameMs)})`, bounds, name: site.name });
      pmdDrawn = true;
    });

    state.pmdLegendProduct = pmdDrawn ? code : null;
    renderRadarLegend();
    if (legend?.legend) {
      els.pmdLegend.src = legend.legend;
      els.pmdLegend.alt = `Colour scale for ${legend.label}, in ${legend.units}`;
      els.pmdLegend.hidden = false;
    }
    if (!lines.length) {
      setPmdStatus("No PMD radar sites are listed.");
      return;
    }
    // The map opens on the dashboard city, which may be far from the working radar, so offer a jump to it.
    els.pmdStatus.replaceChildren(...lines.map((line) => {
      if (line.product) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "radar-pmd-switch";
        button.textContent = line.text;
        button.addEventListener("click", () => {
          els.pmdProduct.value = line.product;
          renderPmdRadar();
        });
        return button;
      }
      if (!line.bounds) return Object.assign(document.createElement("span"), { textContent: line.text });
      const button = document.createElement("button");
      button.type = "button";
      button.className = `radar-pmd-site${line.quiet ? " is-quiet" : ""}`;
      button.textContent = line.text;
      button.title = `Show the ${line.name} radar area`;
      button.addEventListener("click", () => state.map.flyToBounds(line.bounds, { padding: [16, 16], duration: 0.7 }));
      return button;
    }));
  }

  function pmdProductName(product) {
    return PMD_PRODUCT_NAMES[product.code] || product.label.toLowerCase();
  }

  function pmdMaxAgeMs(product) {
    return Math.max(30, product.cadenceMinutes * PMD_STALE_CYCLES) * 60_000;
  }

  function isPmdFrameCurrent(product) {
    const frame = product.frames[product.frames.length - 1];
    return Boolean(frame) && Date.now() - Date.parse(frame.time) <= pmdMaxAgeMs(product);
  }

  function setPmdStatus(message) {
    els.pmdStatus.textContent = message;
  }

  function formatRadarDateTime(timestampMs) {
    // Include the day once the time is no longer from today's last few hours.
    const options = { hour: "2-digit", hour12: true, minute: "2-digit", timeZone: VIEW_TIMEZONE };
    if (Date.now() - timestampMs > 12 * 60 * 60 * 1000) Object.assign(options, { day: "numeric", month: "short" });
    return new Intl.DateTimeFormat(undefined, options).format(new Date(timestampMs));
  }

  function formatRadarTime(timestampMs) {
    return new Intl.DateTimeFormat(undefined, {
      hour: "2-digit", hour12: true,
      minute: "2-digit",
      timeZone: VIEW_TIMEZONE,
      timeZoneName: "short",
    }).format(new Date(timestampMs));
  }

  function renderSatellite() {
    const pane = state.map.getPane("satellite");
    syncHrvLayer();
    const styled = els.satelliteToggle.checked && state.satelliteMeta && SATELLITE_STYLES[currentSatelliteProduct().id];
    renderSatelliteLegend(styled ? currentSatelliteProduct().id : null);
    // Leaving a Windy-style product removes its drawn picture.
    if (!styled && state.satelliteStyled) {
      state.map.removeLayer(state.satelliteStyled);
      state.satelliteStyled = null;
      state.satelliteStyledKey = null;
      state.forecast?.refreshPicker();
    }
    // A picture still loading for an earlier choice is no longer wanted.
    if (state.satellitePending) state.map.removeLayer(state.satellitePending);
    state.satellitePending = null;
    if (!els.satelliteToggle.checked) {
      stopSatellitePlayback();
      els.satelliteBar.hidden = true;
      if (state.satelliteOverlay) state.map.removeLayer(state.satelliteOverlay);
      state.satelliteOverlay = null;
      if (state.satelliteStyled) state.map.removeLayer(state.satelliteStyled);
      state.satelliteStyled = null;
      state.satelliteStyledKey = null;
      renderSatelliteLegend(null);
      state.satelliteRequest += 1;
      state.forecast?.refreshPicker();
      setWeatherStatus("Satellite images are off. Turn on Satellite in the layer list.");
      return;
    }
    if (!state.satelliteMeta) return;
    const product = frameOf(currentSatelliteProduct());
    // Areas without imagery come back black (night side, space). In dark theme the images are screen-blended,
    // so black disappears into the map and the dark map barely changes the image's own colours.
    pane.style.mixBlendMode = state.theme === "dark" ? "screen" : "normal";
    if (styled) {
      renderStyledSatellite(product, pane);
      return;
    }
    if (state.satelliteOverlay?._url === product.url) {
      describeSatellite(product);
      return;
    }
    const request = ++state.satelliteRequest;
    // Products not stored yet are fetched by the worker on first use, which can take up to a minute.
    setWeatherStatus(product.time ? `Loading ${product.label.toLowerCase()} image…` : `Preparing the ${product.label.toLowerCase()} image. The first copy can take up to a minute…`);
    const overlay = L.imageOverlay(product.url, state.satelliteMeta.bounds, {
      pane: "satellite",
      opacity: getWeatherOpacity(),
      interactive: false,
      className: "satellite-image",
      attribution: 'Satellite &copy; <a href="https://www.eumetsat.int/" target="_blank" rel="noopener noreferrer">EUMETSAT</a>',
    });
    overlay.once("load", () => {
      if (request !== state.satelliteRequest) return;
      // Swap only once the new picture has arrived, so the map never flashes empty.
      if (state.satelliteOverlay && state.satelliteOverlay !== overlay) state.map.removeLayer(state.satelliteOverlay);
      state.satelliteOverlay = overlay;
      state.satellitePending = null;
      overlay.setOpacity(getWeatherOpacity());
      describeSatellite(product);
      scheduleGlobeOverlays();
    });
    overlay.once("error", () => {
      if (request !== state.satelliteRequest) return;
      state.map.removeLayer(overlay);
      state.satellitePending = null;
      setWeatherStatus(`The ${product.label.toLowerCase()} image is not available right now.`);
    });
    // While a previous picture is showing, the new one loads invisibly and appears on "load" above.
    state.satellitePending = overlay;
    overlay.addTo(state.map);
    if (state.satelliteOverlay) overlay.setOpacity(0);
  }

  // ── Windy-style satellite (Infrared, Visible and Natural colour) ──────────
  // The worker's Meteosat picture is redrawn pixel by pixel: in infrared, clear ground is see-through and
  // clouds turn whiter and more solid the colder their tops, with the coldest storm tops coloured; Visible and
  // Natural colour are drawn solid with stronger contrast, and their night side becomes dark blue ground with
  // the infrared clouds in white. Each grey level maps to one colour (SATELLITE_STYLES), so a whole picture is
  // one table lookup per pixel.
  //
  // EUMETSAT's infrared grey is linear in brightness temperature: 0 ≈ +30 °C, 254 ≈ −70 °C (checked against
  // the Arabian Sea at about +28 °C).
  const irCelsius = (grey) => 30 - (grey * 100) / 254;
  const IR_COLD_STOPS = [[-42, [255, 255, 255]], [-50, [154, 216, 255]], [-58, [61, 123, 255]], [-64, [138, 61, 255]], [-70, [255, 61, 90]], [-76, [255, 216, 77]]];
  const SATELLITE_STYLES = {
    ir108: (grey) => {
      const celsius = irCelsius(grey);
      // Above +2 °C is ground or sea (cool dawn ground stays clear too).
      if (celsius >= 2) return [0, 0, 0, 0];
      if (celsius > -42) {
        // From +2 °C (thin, low cloud) to −42 °C (high cloud): grey to white, faint to solid.
        const f = Math.min(1, (2 - celsius) / 44);
        const level = Math.round(170 + 85 * f);
        return [level, level, Math.min(255, level + 6), Math.round(255 * Math.min(1, 0.05 + 0.95 * f ** 1.1))];
      }
      for (let index = 1; index < IR_COLD_STOPS.length; index += 1) {
        const [warm, from] = IR_COLD_STOPS[index - 1];
        const [cold, to] = IR_COLD_STOPS[index];
        if (celsius >= cold) {
          const t = (warm - celsius) / (warm - cold);
          return [...from.map((value, channel) => Math.round(value + (to[channel] - value) * t)), 255];
        }
      }
      return [...IR_COLD_STOPS[IR_COLD_STOPS.length - 1][1], 255];
    },
    // Visible's night side: infrared clouds in white and grey only (temperature colours are for Infrared itself).
    irPlain: (grey) => {
      const celsius = irCelsius(grey);
      if (celsius >= 2) return [0, 0, 0, 0];
      const f = Math.min(1, (2 - celsius) / 44);
      const level = Math.round(170 + 85 * f);
      return [level, level, Math.min(255, level + 6), Math.round(255 * Math.min(1, 0.05 + 0.95 * f ** 1.1))];
    },
    // Solid, with sea and ground dark and clouds white. The stored 3 km picture is first put on the sharp HRV
    // picture's brightness scale (fitted over the whole region), so the two match where they meet.
    vis006: (grey) => SATELLITE_STYLES.hrv(255 * Math.min(1, Math.max(0, (grey - 6) / 210)) ** 0.42),
    // EUMETView's HRV brightness (sea ≈ 56, clear ground ≈ 100–120, clouds ≈ 175–250) to the shown grey.
    hrv: (value) => {
      const level = Math.round(255 * Math.min(1, Math.max(0, (value - 45) / 190)) ** 1.15);
      return [level, level, level, 255];
    },
    // Natural colour: each of red, green and blue gets the same gentle stretch, drawn solid.
    natural: (value) => {
      const level = Math.round(255 * Math.min(1, Math.max(0, (value - 4) / 225)) ** 0.9);
      return [level, level, level, 255];
    },
    // Night side of Visible and Natural colour: infrared clouds (as irPlain) over dark blue ground.
    night: (grey) => {
      const [level, , blue, alpha] = SATELLITE_STYLES.irPlain(grey);
      const cloud = alpha / 255;
      return [...NIGHT_GROUND.map((ground, channel) => Math.round(ground * (1 - cloud) + (channel === 2 ? blue : level) * cloud)), 255];
    },
  };
  const NIGHT_GROUND = [11, 26, 51];
  const NIGHT_GROUND_TABLE = Uint8ClampedArray.of(...NIGHT_GROUND, 255);
  // Products drawn solid by day whose night side is filled from infrared.
  const DAYLIGHT_PRODUCTS = new Set(["vis006", "natural"]);
  const satelliteTables = new Map();
  const styledCanvases = new Map();
  const STYLED_CACHE = 8;
  let CanvasImageOverlay = null;

  function satelliteTable(id) {
    if (!satelliteTables.has(id)) {
      const table = new Uint8ClampedArray(256 * 4);
      for (let grey = 0; grey < 256; grey += 1) table.set(SATELLITE_STYLES[id](grey), grey * 4);
      satelliteTables.set(id, table);
    }
    return satelliteTables.get(id);
  }

  // Loads the stored picture and redraws it with the product's colour table; recent pictures are kept for playback.
  async function greyLevels(url, width, height, colour = false) {
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.decoding = "async";
    image.src = url;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = width || image.naturalWidth;
    canvas.height = height || image.naturalHeight;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
    if (colour) return { rgb: pixels, width: canvas.width, height: canvas.height };
    const grey = new Uint8Array(pixels.length / 4);
    for (let index = 0; index < grey.length; index += 1) grey[index] = pixels[index * 4 + 1]; // Grey pictures.
    return { grey, width: canvas.width, height: canvas.height };
  }

  // Small copies (640 px, ~30 KB) the worker stores as hidden products "<id>s", for dragging and playback.
  // Older small copies are hourly, so the nearest within 30 minutes stands in while moving.
  function smallSatelliteUrl(id, time) {
    const small = state.satelliteMeta?.products.find((item) => item.id === `${id}s`);
    const target = Date.parse(time);
    if (!small?.frames?.length || !Number.isFinite(target)) return null;
    let best = null;
    for (const frame of small.frames) {
      const gap = Math.abs(Date.parse(frame) - target);
      if (gap <= 30 * 60 * 1000 && (!best || gap < best.gap)) best = { frame, gap };
    }
    return best ? `${small.frameUrl}${encodeURIComponent(best.frame)}` : null;
  }

  // Loads the pictures next to the one shown into the browser's cache (they are cached for a day), so stepping
  // or dragging to them does not wait for the network.
  function prefetchSatelliteNeighbours(product) {
    const frames = satelliteFrames(product);
    const index = frames.indexOf(product.time);
    if (index < 0 || !product.frameUrl) return;
    [1, -1, 2, -2, 3, -3].forEach((offset) => {
      const time = frames[index + offset];
      if (!time) return;
      const urls = [`${product.frameUrl}${encodeURIComponent(time)}`, smallSatelliteUrl(product.id, time)];
      if (DAYLIGHT_PRODUCTS.has(product.id)) urls.push(infraredUrlAt(time), smallSatelliteUrl("ir108", time));
      urls.filter(Boolean).forEach((url) => {
        state.satellitePrefetched ||= new Set();
        if (state.satellitePrefetched.has(url)) return;
        state.satellitePrefetched.add(url);
        const image = new Image();
        image.crossOrigin = "anonymous";
        image.src = url;
      });
    });
  }

  // Small copies of every stored picture of a product (and of infrared, for the night side), loaded from the
  // worker in the background four at a time, nearest the shown time first, so dragging and playing are instant.
  function preloadSmallSatellite(id) {
    state.satelliteSmallLoaded ||= new Set();
    if (state.satelliteSmallLoaded.has(id)) return;
    state.satelliteSmallLoaded.add(id);
    const product = state.satelliteMeta?.products.find((item) => item.id === id);
    const frames = satelliteFrames(product || {});
    const shown = Math.max(0, frames.indexOf(state.satelliteTime ?? frames[frames.length - 1]));
    const queue = [...new Set([...frames].sort((a, b) => Math.abs(frames.indexOf(a) - shown) - Math.abs(frames.indexOf(b) - shown))
      .flatMap((time) => [smallSatelliteUrl(id, time), DAYLIGHT_PRODUCTS.has(id) ? smallSatelliteUrl("ir108", time) : null])
      .filter(Boolean))];
    const next = () => {
      if (!queue.length || !els.satelliteToggle.checked) return;
      const image = new Image();
      image.crossOrigin = "anonymous";
      image.onload = image.onerror = next;
      image.src = queue.shift();
    };
    for (let lane = 0; lane < 4; lane += 1) next();
  }

  // The infrared picture of the same moment, for the night side of Visible and Natural colour.
  function infraredUrlAt(time) {
    const infrared = state.satelliteMeta?.products.find((item) => item.id === "ir108");
    if (!infrared?.frames?.includes(time)) return null;
    return `${infrared.frameUrl}${encodeURIComponent(time)}`;
  }

  // How much daylight each pixel has (0 night … 1 day), from the sun's height at the picture's time: Visible and
  // Natural colour fade into the night picture between 3° below and 7° above the horizon.
  function sunPosition(time) {
    const days = (Date.parse(time) - Date.UTC(2000, 0, 1, 12)) / 86_400_000;
    const radians = Math.PI / 180;
    const meanAnomaly = (357.529 + 0.98560028 * days) * radians;
    const meanLongitude = 280.459 + 0.98564736 * days;
    const longitude = (meanLongitude + 1.915 * Math.sin(meanAnomaly) + 0.02 * Math.sin(2 * meanAnomaly)) * radians;
    const obliquity = (23.439 - 0.00000036 * days) * radians;
    return {
      rightAscension: Math.atan2(Math.cos(obliquity) * Math.sin(longitude), Math.cos(longitude)) / radians,
      declination: Math.asin(Math.sin(obliquity) * Math.sin(longitude)),
      siderealHours: 18.697374558 + 24.06570982441908 * days,
    };
  }

  function daylightWeights(time, width, height) {
    const radians = Math.PI / 180;
    const { rightAscension, declination, siderealHours } = sunPosition(time);
    const [[south, west], [north, east]] = state.satelliteMeta.bounds;
    const mercator = (value) => Math.log(Math.tan(Math.PI / 4 + (value * Math.PI) / 360));
    const top = mercator(north);
    const bottom = mercator(south);
    const cosHour = new Float32Array(width);
    for (let x = 0; x < width; x += 1) {
      const lon = west + ((x + 0.5) / width) * (east - west);
      cosHour[x] = Math.cos((siderealHours * 15 + lon - rightAscension) * radians);
    }
    const low = Math.sin(-3 * radians);
    const high = Math.sin(7 * radians);
    const weights = new Float32Array(width * height);
    for (let y = 0; y < height; y += 1) {
      const lat = (2 * Math.atan(Math.exp(top - ((y + 0.5) / height) * (top - bottom))) - Math.PI / 2);
      const a = Math.sin(lat) * Math.sin(declination);
      const b = Math.cos(lat) * Math.cos(declination);
      for (let x = 0; x < width; x += 1) {
        const sunHeight = a + b * cosHour[x];
        weights[y * width + x] = Math.min(1, Math.max(0, (sunHeight - low) / (high - low)));
      }
    }
    return weights;
  }

  async function styledCanvas(product, scale = 1) {
    const key = `${product.id}|${product.url}|${scale}`;
    if (styledCanvases.has(key)) return styledCanvases.get(key);
    // While dragging or playing, the small copy (same picture, ~30 KB) keeps up; without one, the full picture.
    const small = scale < 1 ? smallSatelliteUrl(product.id, product.time) : null;
    const colour = product.id === "natural";
    const { grey, rgb, width, height } = await greyLevels(small || product.url, 0, 0, colour);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    const picture = context.createImageData(width, height);
    const pixels = picture.data;
    const table = satelliteTable(product.id);
    // Visible and Natural colour are black at night: there the night table (dark blue ground with the infrared
    // clouds of the same moment) fills in; without an infrared picture the night side is plain dark blue.
    const daylight = DAYLIGHT_PRODUCTS.has(product.id) && product.time;
    const infraredUrl = daylight ? (small ? smallSatelliteUrl("ir108", product.time) : infraredUrlAt(product.time)) : null;
    const night = infraredUrl ? await greyLevels(infraredUrl, width, height).catch(() => null) : null;
    const weights = daylight ? daylightWeights(product.time, width, height) : null;
    const nightTable = satelliteTable("night");
    const count = width * height;
    for (let index = 0; index < count; index += 1) {
      const out = index * 4;
      const day = weights ? weights[index] : 1;
      if (day > 0) {
        if (colour) {
          pixels[out] = table[rgb[out] * 4];
          pixels[out + 1] = table[rgb[out + 1] * 4];
          pixels[out + 2] = table[rgb[out + 2] * 4];
          pixels[out + 3] = 255;
        } else {
          const entry = grey[index] * 4;
          pixels[out] = table[entry];
          pixels[out + 1] = table[entry + 1];
          pixels[out + 2] = table[entry + 2];
          pixels[out + 3] = table[entry + 3];
        }
        if (day >= 1) continue;
      }
      const nightEntry = night ? night.grey[index] * 4 : 0;
      const dark = night ? nightTable : NIGHT_GROUND_TABLE;
      for (let channel = 0; channel < 4; channel += 1) pixels[out + channel] = pixels[out + channel] * day + dark[nightEntry + channel] * (1 - day);
    }
    context.putImageData(picture, 0, 0);
    canvas.grey = product.id === "ir108" ? grey : night?.grey || null;
    canvas.daylight = weights;
    styledCanvases.set(key, canvas);
    if (styledCanvases.size > STYLED_CACHE) styledCanvases.delete(styledCanvases.keys().next().value);
    return canvas;
  }

  async function renderStyledSatellite(product, pane) {
    // The drawn picture has its own transparency, so it is not screen-blended like the plain pictures.
    pane.style.mixBlendMode = "normal";
    if (state.satelliteOverlay) state.map.removeLayer(state.satelliteOverlay);
    state.satelliteOverlay = null;
    // Dragging and playback use the small copies (preloaded below); a still picture is drawn at full size.
    const scale = state.satelliteScrubbing || state.satellitePlayTimer ? 0.5 : 1;
        const key = `${product.id}|${product.url}|${scale}`;
    if (state.satelliteStyledKey === key) {
      state.satelliteStyled?.setOpacity(styledOpacity());
      describeSatellite(product);
      return;
    }
    // One picture is drawn at a time; slider steps that arrive meanwhile only keep the latest for afterwards.
    if (state.satelliteStyling) {
      state.satelliteStyledQueued = true;
      return;
    }
    const request = ++state.satelliteRequest;
    state.satelliteStyling = true;
    if (!state.satelliteStyled) setWeatherStatus(`Loading ${product.label.toLowerCase()} image…`);
    try {
      const canvas = await styledCanvas(product, scale);
      if (request !== state.satelliteRequest || !els.satelliteToggle.checked) return;
      CanvasImageOverlay ||= L.ImageOverlay.extend({
        _initImage() {
          const image = (this._image = this._url);
          L.DomUtil.addClass(image, "leaflet-image-layer");
          if (this._zoomAnimated) L.DomUtil.addClass(image, "leaflet-zoom-animated");
          if (this.options.className) L.DomUtil.addClass(image, this.options.className);
          image.onselectstart = L.Util.falseFn;
          image.onmousemove = L.Util.falseFn;
        },
      });
      const overlay = new CanvasImageOverlay(canvas, state.satelliteMeta.bounds, {
        pane: "satellite",
        opacity: styledOpacity(),
        interactive: false,
        className: "satellite-image satellite-styled",
        attribution: 'Satellite &copy; <a href="https://www.eumetsat.int/" target="_blank" rel="noopener noreferrer">EUMETSAT</a>',
      }).addTo(state.map);
      // The new picture is in place before the old one goes, so the map never flashes empty.
      if (state.satelliteStyled) state.map.removeLayer(state.satelliteStyled);
      state.satelliteStyled = overlay;
      state.satelliteStyledKey = key;
      state.satelliteStyledProduct = product.id;
      describeSatellite(product);
      renderSatelliteLegend(product.id);
      state.forecast?.refreshPicker();
      if (scale === 1) {
        prefetchSatelliteNeighbours(product);
        preloadSmallSatellite(product.id);
      }
    } catch {
      if (request === state.satelliteRequest) setWeatherStatus(`The ${product.label.toLowerCase()} image is not available right now.`);
    } finally {
      state.satelliteStyling = false;
      if (state.satelliteStyledQueued) {
        state.satelliteStyledQueued = false;
        renderSatellite();
      }
    }
  }

  // ── Sharp Visible when zoomed in ──────────────────────────────────────────
  // The stored pictures are about 4.6 km per pixel, so zoomed in they break into blocks. There, Visible also loads
  // EUMETSAT's 1 km HRV picture as map tiles straight from EUMETView (which allows it), for the shown time. Its
  // red channel is HRV (blue is infrared). HRV comes in two strips with a gap between them, and is black at night:
  // those pixels, and the night side, stay see-through so the stored picture underneath shows. Tiles are only
  // loaded while the picture is still; dragging and playback use the stored pictures alone.
  const HRV_MIN_ZOOM = 6;
  const HRV_WMS = "https://view.eumetsat.int/geoserver/ows";
  let HrvLayer = null;

  function syncHrvLayer() {
    const product = state.satelliteMeta && els.satelliteToggle.checked ? frameOf(currentSatelliteProduct()) : null;
    const wanted = product?.id === "vis006" && product.time && state.map.getZoom() >= HRV_MIN_ZOOM
      && !state.satelliteScrubbing && !state.satellitePlayTimer;
    if (!wanted) {
      if (state.satelliteHrv) state.map.removeLayer(state.satelliteHrv);
      state.satelliteHrv = null;
      return;
    }
    if (state.satelliteHrv?.options.time === product.time) return;
    if (state.satelliteHrv) state.map.removeLayer(state.satelliteHrv);
    HrvLayer ||= L.GridLayer.extend({
      createTile(coords, done) {
        const tile = document.createElement("canvas");
        const size = this.getTileSize();
        tile.width = size.x;
        tile.height = size.y;
        const corner = (x, y) => L.CRS.EPSG3857.project(this._map.unproject([x, y], coords.z));
        const northWest = corner(coords.x * size.x, coords.y * size.y);
        const southEast = corner((coords.x + 1) * size.x, (coords.y + 1) * size.y);
        const params = new URLSearchParams({
          service: "WMS", version: "1.1.1", request: "GetMap", layers: "msg_iodc:rgb_eview", styles: "",
          srs: "EPSG:3857", bbox: [northWest.x, southEast.y, southEast.x, northWest.y].map((value) => value.toFixed(0)).join(","),
          width: String(size.x), height: String(size.y), format: "image/jpeg", bgcolor: "0x000000", time: this.options.time,
        });
        const image = new Image();
        image.crossOrigin = "anonymous";
        image.onload = () => {
          try {
            drawHrvTile(tile, image, coords, this);
            done(null, tile);
          } catch (error) {
            done(error, tile);
          }
        };
        image.onerror = () => done(new Error("HRV tile failed"), tile);
        image.src = `${HRV_WMS}?${params}`;
        return tile;
      },
    });
    state.satelliteHrv = new HrvLayer({
      pane: "satellite",
      zIndex: 200, // above the stored picture (Leaflet gives picture layers 100)
      time: product.time,
      minZoom: HRV_MIN_ZOOM,
      maxNativeZoom: 9,
      bounds: L.latLngBounds(state.satelliteMeta.bounds),
      opacity: styledOpacity(),
      className: "satellite-hrv",
      updateWhenZooming: false,
    }).addTo(state.map);
  }

  // Redraws one EUMETView tile as Visible: HRV through the shared brightness curve, faded out with the daylight.
  function drawHrvTile(tile, image, coords, layer) {
    const context = tile.getContext("2d", { willReadFrequently: true });
    context.drawImage(image, 0, 0, tile.width, tile.height);
    const picture = context.getImageData(0, 0, tile.width, tile.height);
    const pixels = picture.data;
    const table = satelliteTable("hrv");
    const radians = Math.PI / 180;
    const { rightAscension, declination, siderealHours } = sunPosition(layer.options.time);
    const low = Math.sin(-3 * radians);
    const high = Math.sin(7 * radians);
    const origin = coords.scaleBy(layer.getTileSize());
    const cosHour = new Float32Array(tile.width);
    for (let x = 0; x < tile.width; x += 1) {
      const lon = layer._map.unproject([origin.x + x + 0.5, origin.y], coords.z).lng;
      cosHour[x] = Math.cos((siderealHours * 15 + lon - rightAscension) * radians);
    }
    for (let y = 0; y < tile.height; y += 1) {
      const lat = layer._map.unproject([origin.x, origin.y + y + 0.5], coords.z).lat * radians;
      const a = Math.sin(lat) * Math.sin(declination);
      const b = Math.cos(lat) * Math.cos(declination);
      for (let x = 0; x < tile.width; x += 1) {
        const out = (y * tile.width + x) * 4;
        const red = pixels[out];
        const green = pixels[out + 1];
        const day = Math.min(1, Math.max(0, (a + b * cosHour[x] - low) / (high - low)));
        // Outside the HRV strips red and green are near zero (the gap shows only infrared in blue).
        if (red < 20 || green < 20 || day <= 0) {
          pixels[out + 3] = 0;
          continue;
        }
        const entry = Math.round((red + green) / 2) * 4;
        pixels[out] = table[entry];
        pixels[out + 1] = table[entry + 1];
        pixels[out + 2] = table[entry + 2];
        pixels[out + 3] = Math.round(255 * day);
      }
    }
    context.putImageData(picture, 0, 0);
  }

  // Legend for Windy-style infrared: cloud-top temperature, warm (clear) on the left to the coldest tops.
  const IR_LEGEND = { warm: 2, cold: -76, ticks: [0, -20, -40, -50, -60, -70] };
  function renderSatelliteLegend(id) {
    const legend = els.satelliteLegend;
    if (id !== "ir108") {
      legend.hidden = true;
      return;
    }
    if (!legend.childElementCount) {
      const title = document.createElement("div");
      title.className = "map-legend-title";
      title.textContent = "Cloud-top temperature (°C) · colder is higher";
      const bar = document.createElement("div");
      bar.className = "map-legend-bar";
      const span = IR_LEGEND.warm - IR_LEGEND.cold;
      const colours = [];
      for (let step = 0; step <= 40; step += 1) {
        const celsius = IR_LEGEND.warm - (span * step) / 40;
        const [r, g, b, a] = SATELLITE_STYLES.ir108(Math.round(((30 - celsius) * 254) / 100));
        colours.push(`rgba(${r}, ${g}, ${b}, ${Math.max(0.08, a / 255).toFixed(2)}) ${((step / 40) * 100).toFixed(1)}%`);
      }
      bar.style.background = `linear-gradient(90deg, ${colours.join(", ")})`;
      const ticks = document.createElement("div");
      ticks.className = "map-legend-ticks";
      IR_LEGEND.ticks.forEach((celsius) => {
        const tick = document.createElement("span");
        tick.textContent = `${celsius}`;
        tick.style.left = `${((IR_LEGEND.warm - celsius) / span) * 100}%`;
        ticks.append(tick);
      });
      legend.append(title, bar, ticks);
    }
    legend.hidden = false;
  }

  // Temperature under the picker from the shown infrared picture (Web Mercator, like the map).
  function satelliteReading(lat, lon) {
    const canvas = state.satelliteStyled?._url;
    // Infrared, or the infrared night side of Visible and Natural colour.
    if (!canvas?.grey || !els.satelliteToggle.checked) return null;
    const [[south, west], [north, east]] = state.satelliteMeta.bounds;
    const mercator = (value) => Math.log(Math.tan(Math.PI / 4 + (value * Math.PI) / 360));
    const x = Math.floor(((lon - west) / (east - west)) * canvas.width);
    const y = Math.floor(((mercator(north) - mercator(lat)) / (mercator(north) - mercator(south))) * canvas.height);
    if (x < 0 || y < 0 || x >= canvas.width || y >= canvas.height) return null;
    if (canvas.daylight && canvas.daylight[y * canvas.width + x] >= 1) return null;
    const celsius = irCelsius(canvas.grey[y * canvas.width + x]);
    const value = window.Atmos?.unit === "F" ? `${Math.round((celsius * 9) / 5 + 32)}°F` : `${Math.round(celsius)}°C`;
    return { title: `Satellite · ${currentSatelliteProduct().label}`, value, detail: celsius < 2 ? "Cloud top" : "Ground, no cloud" };
  }

  // Windy-style pictures carry their own transparency, so the default 70 % setting shows them fully.
  function styledOpacity() {
    return Math.min(1, getWeatherOpacity() / 0.7);
  }

  function currentSatelliteProduct() {
    return state.satelliteMeta.products.find((item) => item.id === els.satelliteProduct.value) || state.satelliteMeta.products[0];
  }

  // Stored image times of a product, oldest first (the worker keeps the last 24 hours).
  function satelliteFrames(product) {
    if (product.frames?.length) return product.frames;
    return product.time ? [product.time] : [];
  }

  // The product at the time chosen on the satellite bar, and the bar updated to match.
  function frameOf(product) {
    const frames = satelliteFrames(product);
    let index = state.satelliteTime ? frames.indexOf(state.satelliteTime) : -1;
    if (index < 0) {
      index = frames.length - 1;
      state.satelliteTime = null;
    }
    const time = frames[index] || null;
    const url = product.frames?.length && time ? `${product.frameUrl}${encodeURIComponent(time)}` : product.url;
    els.satelliteBar.hidden = false;
    els.satelliteSlider.max = String(Math.max(0, frames.length - 1));
    els.satelliteSlider.value = String(Math.max(0, index));
    els.satelliteSlider.disabled = frames.length < 2;
    els.satellitePlay.disabled = frames.length < 2;
    const ms = Date.parse(time);
    els.satelliteTime.textContent = Number.isFinite(ms)
      ? `${new Intl.DateTimeFormat(undefined, { weekday: "short", hour: "numeric", hour12: true, minute: "2-digit", timeZone: VIEW_TIMEZONE }).format(new Date(ms))} · ${formatAge(ms)}`
      : "Loading…";
    els.satelliteSlider.setAttribute("aria-valuetext", els.satelliteTime.textContent);
    return { ...product, time, url };
  }

  // Plays the past day in hourly steps (the newest image last), holding briefly on the newest before looping.
  // Each step waits until the previous picture has arrived, and the next one is fetched ahead.
  function startSatellitePlayback() {
    if (!state.satelliteMeta || !els.satelliteToggle.checked) return;
    const frames = satelliteFrames(currentSatelliteProduct());
    if (frames.length < 2) return;
    setSatellitePlayIcon(true);
    state.satelliteHold = 0;
    state.satellitePlayTimer = window.setInterval(() => {
      if (state.satellitePending || state.satelliteStyling) return;
      const product = currentSatelliteProduct();
      const list = satelliteFrames(product);
      const steps = list.filter((time, index) => time.slice(14, 16) === "00" || index === list.length - 1);
      const current = state.satelliteTime ?? list[list.length - 1];
      let next;
      if (current === list[list.length - 1]) {
        if (state.satelliteHold < 3) {
          state.satelliteHold += 1;
          return;
        }
        state.satelliteHold = 0;
        next = steps[0];
      } else {
        next = steps.find((time) => time > current) || list[list.length - 1];
      }
      state.satelliteTime = next === list[list.length - 1] ? null : next;
      renderSatellite();
      const after = steps.find((time) => time > next);
      if (after && product.frameUrl) new Image().src = `${product.frameUrl}${encodeURIComponent(after)}`;
    }, 650);
  }

  function stopSatellitePlayback() {
    const wasPlaying = Boolean(state.satellitePlayTimer);
    window.clearInterval(state.satellitePlayTimer);
    state.satellitePlayTimer = null;
    setSatellitePlayIcon(false);
    // Back to a full-size picture where playback stopped.
    if (wasPlaying && state.satelliteStyled && els.satelliteToggle.checked && state.satelliteMeta) renderSatellite();
  }

  function setSatellitePlayIcon(playing) {
    els.satellitePlay.setAttribute("aria-label", playing ? "Pause satellite loop" : "Play the last 24 hours of satellite images");
    els.satellitePlay.innerHTML = window.AtmosIcons?.ui(playing ? "pause" : "play") || (playing ? "Pause" : "Play");
  }

  function describeSatellite(product) {
    const time = Date.parse(product.time);
    // The worker still calls these "Daylight only"; their night side is now drawn from infrared.
    const note = DAYLIGHT_PRODUCTS.has(product.id) ? "At night, clouds from infrared" : product.note;
    setWeatherStatus(Number.isFinite(time)
      ? `${product.label}: ${formatRadarTime(time)} (${formatAge(time)}). ${note}. Meteosat, every 15 minutes.`
      : `${product.label}. ${note}.`);
  }

  // The widest zoom is the one where the region just fills the map, so nothing outside the data shows.
  function limitZoomToRegion() {
    const zoom = state.map.getBoundsZoom(L.latLngBounds(MAP_REGION), true);
    state.map.setMinZoom(Math.max(2, zoom));
  }

  function updateWeatherOpacity() {
    const opacity = getWeatherOpacity();
    state.pmdLayer?.eachLayer((layer) => layer.setOpacity(opacity));
    state.imdRadar?.setOpacity(opacity);
    state.satelliteOverlay?.setOpacity(opacity);
    state.satelliteStyled?.setOpacity(styledOpacity());
    state.satelliteHrv?.setOpacity(styledOpacity());
    scheduleGlobeOverlays();
  }

  function getWeatherOpacity() {
    return Number(els.weatherOpacityInput.value) / 100;
  }

  function scheduleWeatherRefresh() {
    if (state.weatherRefreshTimer) {
      window.clearInterval(state.weatherRefreshTimer);
    }

    state.weatherRefreshTimer = window.setInterval(() => {
      fetchSatellite(true);
      fetchPmdRadar(true);
      if (els.firesToggle.checked && Date.now() - (state.firesFetchAt || 0) >= FIRES_REFRESH_MS) fetchFires();
    }, WEATHER_REFRESH_MS);
  }

  function setWeatherStatus(message) {
    els.weatherLayerStatus.textContent = message;
  }

  // The flat map's satellite and radar pictures, fires and lightning strikes, for the globe (bottom to top by
  // their map pane). PMD's pictures go through the worker, which adds the CORS header WebGL needs.
  function globeOverlays() {
    const images = [];
    state.map.eachLayer((layer) => {
      if (!(layer instanceof L.ImageOverlay) || !(layer.options.opacity > 0) || !layer._url) return;
      const bounds = layer.getBounds();
      let src = layer._url;
      if (typeof src === "string" && /^https:\/\/(ffd\.pmd\.gov\.pk|radar\.weather\.gov\.pk)\//.test(src)) src = apiUrl(`/api/pmd-image?u=${encodeURIComponent(src)}`);
      const order = Number(state.map.getPane(layer.options.pane || "overlayPane")?.style.zIndex) || 400;
      images.push({ src, order, opacity: layer.options.opacity, bounds: [bounds.getWest(), bounds.getSouth(), bounds.getEast(), bounds.getNorth()] });
    });
    images.sort((a, b) => a.order - b.order);
    const points = [];
    if (state.map.hasLayer(state.fireLayer)) {
      state.fireLayer.eachLayer((marker) => {
        const { lat, lng } = marker.getLatLng();
        points.push({ lat, lon: lng, color: marker.options.fillColor, radius: marker.options.radius, stroke: marker.options.color, opacity: marker.options.fillOpacity });
      });
    }
    if (state.map.hasLayer(state.strikeLayer)) {
      const colours = { "age-fresh": "#e2574c", "age-recent": "#f2b23a", "age-older": "#8f9aa8" };
      // Oldest first, so the newest strikes are drawn on top.
      state.visibleStrikes.slice(0, MAP_MARKER_LIMIT).reverse().forEach((strike) => {
        const age = ageClass(strike);
        points.push({ lat: strike.lat, lon: strike.lon, color: colours[age], radius: age === "age-older" ? 4 : 6, stroke: "#ffffff", opacity: age === "age-older" ? 0.75 : 1 });
      });
    }
    return { images, points };
  }

  // Many layers change at once (a frame of strikes, a new picture), so the globe is updated once afterwards.
  function scheduleGlobeOverlays() {
    if (!state.globe?.isVisible()) return;
    clearTimeout(state.globeOverlayTimer);
    state.globeOverlayTimer = setTimeout(() => state.globe?.setOverlays(globeOverlays()), 120);
  }

  // 2D is the Leaflet map; 3D is the globe over it, opened at the same place, with the same layers.
  async function setGlobeView(globe) {
    if (!state.globe || globe === state.globe.isVisible()) return;
    els.map2dButton.setAttribute("aria-pressed", String(!globe));
    els.map3dButton.setAttribute("aria-pressed", String(globe));
    els.stage.classList.toggle("is-globe", globe);
    if (globe) {
      const center = state.map.getCenter();
      try {
        state.globe.setOverlays(globeOverlays());
        await state.globe.show({ center: [center.lng, center.lat], zoom: Math.max(1.2, Math.min(state.map.getZoom() - 1, 2.3)) });
      } catch (error) {
        showToast(error instanceof Error ? error.message : "The 3D globe could not load.");
        setGlobeView(false);
      }
      return;
    }
    const view = state.globe.hide();
    state.map.invalidateSize();
    if (view) state.map.setView([view.lat, view.lon], Math.max(state.map.getMinZoom(), Math.round(view.zoom + 1)), { animate: false });
  }

  function setLayersOpen(open) {
    // On phones the layer list and the station list share the screen, so one closes the other.
    if (open && !els.stationPanel.hidden && window.matchMedia("(max-width: 880px)").matches) setStationPanelOpen(false);
    els.stage.classList.toggle("is-rail-open", open);
    els.layersButton.setAttribute("aria-expanded", String(open));
  }

  function observeMapSize() {
    const container = document.getElementById("radarMap");
    // While Maps is hidden the container measures 0×0; resizing Leaflet to that and back shifts the view.
    const resize = () => {
      if (!container.offsetWidth || !container.offsetHeight) return;
      state.map.invalidateSize();
      // A smaller map needs a smaller minimum zoom to still fit the whole region.
      limitZoomToRegion();
    };
    window.setTimeout(resize, 250);
    window.addEventListener("resize", () => {
      window.setTimeout(resize, 100);
    });

    if ("ResizeObserver" in window) {
      const observer = new ResizeObserver(() => {
        window.requestAnimationFrame(resize);
      });
      observer.observe(container);
    }
  }

  async function fetchStrikes(silent) {
    if (!silent) {
      setConnection("loading", "Refreshing strike feed");
    }

    const endpoints = getStrikeEndpoints();
    let lastError = null;

    for (const endpoint of endpoints) {
      try {
        const response = await fetchWithTimeout(endpoint, 16_000);
        if (!response.ok) {
          throw new Error(`Feed returned ${response.status}`);
        }

        const payload = await response.json();
        applyStrikePayload(payload);
        state.feedHealthy = true;
        setConnection("ok", "Live strike feed connected");
        return;
      } catch (error) {
        lastError = error;
      }
    }

    const message = lastError instanceof Error ? lastError.message : "Unknown feed error";
    state.feedHealthy = false;
    setConnection("error", "Strike feed unavailable");
    els.mapHeadline.textContent = "Unable to refresh strikes";
    els.mapSubline.textContent = message;
    showToast(`Could not refresh strikes: ${message}`, "danger");
  }

  function getStrikeEndpoints() {
    const cloudflareEndpoint = apiUrl("/api/strikes?hours=24&limit=5000");
    if (window.location.protocol === "http:" || window.location.protocol === "https:") {
      return [cloudflareEndpoint, DIRECT_STRIKES_ENDPOINT];
    }
    return [DIRECT_STRIKES_ENDPOINT];
  }

  async function fetchWithTimeout(url, timeoutMs) {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await fetch(url, {
        cache: "no-store",
        headers: { Accept: "application/json" },
        signal: controller.signal,
      });
    } finally {
      window.clearTimeout(timer);
    }
  }

  function applyStrikePayload(payload) {
    const raw = Array.isArray(payload) ? payload : payload.data || payload.strikes || [];
    const normalized = raw
      .map(normalizeStrike)
      .filter(Boolean)
      .sort((a, b) => b.timestampMs - a.timestampMs);

    state.feedMeta = payload && typeof payload === "object" ? payload : {};
    state.strikes = normalized;
    state.timeline = Array.isArray(state.feedMeta.timeline)
      ? normalizeTimeline(state.feedMeta.timeline)
      : buildTimeline(normalized, CHECKPOINT_COUNT);
    syncTimelineSelection();
    state.lastFetchAt = new Date();

    updateVisibleStrikes();
    evaluateAlerts();
    renderStrikes();
    renderDashboard();

    if (state.firstFit && normalized.length) {
      fitMapToStrikes(normalized);
      state.firstFit = false;
    }
  }

  function normalizeStrike(raw, index) {
    if (!raw || typeof raw !== "object") {
      return null;
    }

    const lat = Number(raw.lat ?? raw.latitude);
    const lon = Number(raw.lon ?? raw.lng ?? raw.long ?? raw.longitude);
    const timestamp = String(raw.timestamp ?? raw.time ?? raw.createdAt ?? "").trim();
    const parsed = parseApiTimestamp(timestamp);

    if (!Number.isFinite(lat) || !Number.isFinite(lon) || !timestamp || Number.isNaN(parsed.getTime())) {
      return null;
    }

    const timestampMs = parsed.getTime();
    return {
      id: String(raw.id ?? `${timestampMs}:${lat.toFixed(4)}:${lon.toFixed(4)}:${index}`),
      lat,
      lon,
      timestamp,
      timestampMs,
    };
  }

  function parseApiTimestamp(timestamp) {
    const normalized = timestamp.replace(" ", "T");
    const hasOffset = /(?:z|[+-]\d{2}:?\d{2})$/i.test(normalized);
    return new Date(hasOffset ? normalized : `${normalized}${API_TIMEZONE_OFFSET}`);
  }

  function updateVisibleStrikes() {
    const filter = els.timeFilter.value;
    const checkpoint = getSelectedCheckpoint();
    const endMs = checkpoint ? Date.parse(checkpoint.end) : Date.now();
    const startMs =
      filter === "all" ? endMs - DAY_MS : endMs - Number(filter) * 60_000;

    state.visibleStrikes = state.strikes.filter(
      (strike) => strike.timestampMs >= startMs && strike.timestampMs <= endMs,
    );
  }

  function syncTimelineSelection() {
    const buckets = getTimelineBuckets();
    const { startIndex, endIndex } = getTimelineBounds(buckets);

    if (state.timelineLive || state.timelineIndex > endIndex) {
      state.timelineIndex = endIndex;
      state.timelineLive = true;
      return;
    }

    if (state.timelineIndex < startIndex) {
      state.timelineIndex = startIndex;
      state.timelineLive = false;
    }
  }

  function moveTimelineToLatest() {
    const { endIndex } = getTimelineBounds();
    state.timelineIndex = endIndex;
    state.timelineLive = true;
    updateVisibleStrikes();
    evaluateAlerts();
    renderStrikes();
    renderDashboard();
  }

  function getSelectedCheckpoint() {
    const buckets = getTimelineBuckets();

    if (!buckets.length) {
      const endMs = getTimelineEndMs(state.strikes);
      return {
        start: new Date(endMs - CHECKPOINT_MS).toISOString(),
        end: new Date(endMs).toISOString(),
        count: 0,
      };
    }

    const index = Math.min(Math.max(state.timelineIndex, 0), buckets.length - 1);
    return buckets[index];
  }

  function isLatestCheckpoint() {
    const { endIndex } = getTimelineBounds();
    return state.timelineLive || state.timelineIndex >= endIndex;
  }

  function renderStrikes() {
    state.strikeLayer.clearLayers();

    const nearbyIds = new Set(state.nearbyStrikes.map((strike) => strike.id));
    const markers = state.visibleStrikes.slice(0, MAP_MARKER_LIMIT);

    markers.forEach((strike) => {
      const marker = L.marker([strike.lat, strike.lon], {
        icon: L.divIcon({
          className: "",
          html: strikeMarkerHtml(ageClass(strike), nearbyIds.has(strike.id)),
          iconSize: [34, 34],
          iconAnchor: [17, 17],
        }),
      });

      marker.bindPopup(strikePopupHtml(strike));
      marker.addTo(state.strikeLayer);
    });

    if (state.visibleStrikes.length > MAP_MARKER_LIMIT) {
      els.mapSubline.textContent = `Showing newest ${MAP_MARKER_LIMIT.toLocaleString()} of ${state.visibleStrikes.length.toLocaleString()} visible strikes.`;
    }
  }

  // Hiding strikes only removes the markers from the map; counts, nearby alerts and the feed keep working.
  function setStrikesVisible(visible, remember) {
    state.strikesVisible = visible;
    if (visible) state.strikeLayer.addTo(state.map);
    else state.map.removeLayer(state.strikeLayer);
    els.strikesToggle.setAttribute("aria-pressed", String(visible));
    els.strikesToggle.title = visible ? "Hide lightning strikes" : "Show lightning strikes";
    els.strikesToggle.classList.toggle("is-off", !visible);
    document.querySelector("#mapsView .radar-legend")?.classList.toggle("strikes-hidden", !visible);
    if (!remember) return;
    try {
      localStorage.setItem(STRIKES_VISIBLE_KEY, visible ? "1" : "0");
    } catch {
      // The choice still applies for this visit when browser storage is unavailable.
    }
  }

  // ── Borders (Natural Earth, Pakistan's point of view; see borders.json) ──

  const BORDER_FILE = "/borders.json?v=20261028-1";
  const PROVINCES_FROM_ZOOM = 5;

  async function loadBorders() {
    try {
      // Plain fetch so the browser may cache it (the shared helper turns caching off for live data).
      const response = await fetch(BORDER_FILE, { signal: AbortSignal.timeout(30_000) });
      if (!response.ok) throw new Error(`borders returned ${response.status}`);
      const data = await response.json();
      const toLatLngs = (lines) => lines.map((flat) => {
        const points = [];
        for (let index = 0; index < flat.length; index += 2) points.push([flat[index], flat[index + 1]]);
        return points;
      });
      const renderer = L.canvas({ pane: "boundaries", padding: 0.3 });
      const line = (latlngs) => L.polyline(latlngs, { renderer, interactive: false, lineCap: "round", lineJoin: "round", smoothFactor: 0.6 });
      const countries = toLatLngs(data.countries || []);
      const provinces = toLatLngs(data.provinces || []);
      // A soft dark halo under a thin light line keeps borders readable on every colour.
      state.borders = {
        countryHalo: line(countries),
        country: line(countries),
        provinceHalo: line(provinces),
        province: line(provinces),
      };
      state.borders.group = L.layerGroup([state.borders.countryHalo, state.borders.country]).addTo(state.map);
      state.borders.provinceGroup = L.layerGroup([state.borders.provinceHalo, state.borders.province]);
      styleBorders();
      showProvincesForZoom();
      state.map.on("zoomend", showProvincesForZoom);
    } catch {
      // The base map still has its own (fainter) borders.
    }
  }

  function styleBorders() {
    const borders = state.borders;
    if (!borders) return;
    const light = state.theme === "light";
    const ink = light ? "#1f3550" : "#f4f8ff";
    const halo = light ? "#ffffff" : "#000814";
    borders.countryHalo.setStyle({ color: halo, weight: 3.4, opacity: light ? 0.55 : 0.45 });
    borders.country.setStyle({ color: ink, weight: 1.15, opacity: light ? 0.85 : 0.82 });
    borders.provinceHalo.setStyle({ color: halo, weight: 2.4, opacity: light ? 0.35 : 0.3, dashArray: null });
    borders.province.setStyle({ color: ink, weight: 0.8, opacity: light ? 0.6 : 0.55, dashArray: "4 4" });
  }

  // Province lines only once the map is zoomed in far enough to need them.
  function showProvincesForZoom() {
    const borders = state.borders;
    if (!borders) return;
    const show = state.map.getZoom() >= PROVINCES_FROM_ZOOM;
    if (show && !state.map.hasLayer(borders.provinceGroup)) borders.provinceGroup.addTo(state.map);
    else if (!show && state.map.hasLayer(borders.provinceGroup)) state.map.removeLayer(borders.provinceGroup);
  }

  // ── Active fires (NASA FIRMS via the PK worker) ──────────────────────────

  async function fetchFires() {
    state.firesFetchAt = Date.now();
    const request = (state.firesRequest = (state.firesRequest || 0) + 1);
    const hours = Number(els.firesWindow.value) || 24;
    els.firesNote.hidden = false;
    els.firesNote.textContent = "Loading fires…";
    try {
      const response = await fetchWithTimeout(apiUrl(`/api/fires?hours=${hours}`), 30_000);
      if (!response.ok) throw new Error(`fires returned ${response.status}`);
      const payload = await response.json();
      if (!payload?.success || !Array.isArray(payload.fires)) throw new Error("fire data is unavailable");
      // A newer request (another window picked meanwhile) wins.
      if (request !== state.firesRequest) return;
      state.fires = { ...payload, hours: payload.hours || hours };
      renderFires();
    } catch (error) {
      if (request !== state.firesRequest) return;
      els.firesNote.textContent = "Fires unavailable";
      state.firesFetchAt = 0;
    }
  }

  // Each fire is a dot: size from its strength (fire radiative power), colour from how long ago it was seen,
  // faint when the detection is low-confidence.
  function renderFires() {
    state.fireLayer.clearLayers();
    if (!state.fires || !els.firesToggle.checked) { renderFiresNote(); return; }
    const now = Date.now();
    const satellites = state.fires.satellites || [];
    state.fires.fires.forEach(([lat, lon, minutes, frp, confidence, satIndex, night]) => {
      const at = minutes * 60000;
      const hours = (now - at) / 3_600_000;
      const colour = FIRE_AGE_BANDS.find((band) => hours <= band.upTo).colour;
      const marker = L.circleMarker([lat, lon], {
        renderer: state.fireRenderer,
        radius: 2.5 + Math.min(6, Math.sqrt(frp || 0) / 1.6),
        stroke: true,
        color: "#3a0b00",
        weight: 0.6,
        fillColor: colour,
        fillOpacity: confidence === 0 ? 0.45 : 0.9,
        opacity: confidence === 0 ? 0.3 : 0.7,
        bubblingMouseEvents: false,
      });
      marker.on("click", () => {
        const content = document.createElement("div");
        const title = document.createElement("div");
        title.className = "popup-title";
        title.textContent = "Active fire";
        const meta = document.createElement("div");
        meta.className = "popup-meta";
        [
          `Seen ${formatRadarTime(at)} (${formatAge(at)}), ${night ? "night" : "day"} pass`,
          `Satellite: ${satellites[satIndex] || "—"}`,
          `Strength: ${frp ? `${frp} MW` : "—"} fire radiative power`,
          `Confidence: ${["low", "nominal", "high"][confidence] || "—"}`,
          "Usually crop-residue burning, forest or brush fires, or industrial heat. Source: NASA FIRMS.",
        ].forEach((line, index) => {
          if (index) meta.append(document.createElement("br"));
          meta.append(line);
        });
        content.append(title, meta);
        L.popup({ maxWidth: 260 }).setLatLng([lat, lon]).setContent(content).openOn(state.map);
      });
      state.fireLayer.addLayer(marker);
    });
    renderFiresNote();
  }

  // ── WeatherPK weather stations (loaded by app.js) ─────────────────────────
  function showStations(visible) {
    els.stationPanelShow.checked = visible;
    if (visible) {
      state.stationLayer.addTo(state.map);
      state.stationLabels.addTo(state.map);
      renderStations();
      window.Atmos?.loadStations?.();
    } else {
      state.map.removeLayer(state.stationLayer);
      state.map.removeLayer(state.stationLabels);
      els.stationsNote.hidden = true;
    }
  }

  // Fresh stations with something to show, inside the area chosen in the station list (all by default).
  function mapStations(anyArea = false) {
    const now = Date.now();
    const area = anyArea ? "all" : (els.stationArea?.value || "all");
    return (window.Atmos?.stations || []).filter((station) => now - station.at <= STATION_MAP_MAX_MINUTES * 60000
      && (Number.isFinite(station.temp) || station.rainToday > 0 || station.rainRate > 0)
      && inStationArea(station, area));
  }

  // Areas: "all", "c:<country>" or "r:<country>|<province>".
  function inStationArea(station, area) {
    if (area === "all") return true;
    if (area.startsWith("c:")) return station.country === area.slice(2);
    return `r:${station.country}|${station.region}` === area;
  }

  // Indian Punjab is "East Punjab" here, as the station names call it.
  const regionLabel = (country, region) => (country === "India" && region === "Punjab" ? "East Punjab" : region);

  // The area menu lists every country and province that has stations, with how many each has.
  function renderStationAreas() {
    const select = els.stationArea;
    if (!select) return;
    const wanted = select.value === "all" ? readStationArea() : select.value;
    const stations = mapStations(true);
    const countries = new Map();
    stations.forEach((station) => {
      const country = station.country || "Other";
      if (!countries.has(country)) countries.set(country, new Map());
      const regions = countries.get(country);
      regions.set(station.region || "Other", (regions.get(station.region || "Other") || 0) + 1);
    });
    const order = ["Pakistan", "Jammu & Kashmir", "India"];
    const sorted = [...countries.entries()].sort((a, b) => ((order.indexOf(a[0]) + 1) || 9) - ((order.indexOf(b[0]) + 1) || 9));
    const options = [new Option(`All areas (${stations.length})`, "all")];
    sorted.forEach(([country, regions]) => {
      const group = document.createElement("optgroup");
      group.label = country;
      const total = [...regions.values()].reduce((sum, count) => sum + count, 0);
      group.append(new Option(`All ${country} (${total})`, `c:${country}`));
      [...regions.entries()].sort((a, b) => b[1] - a[1]).forEach(([region, count]) => {
        group.append(new Option(`${regionLabel(country, region)} (${count})`, `r:${country}|${region}`));
      });
      options.push(group);
    });
    select.replaceChildren(...options);
    select.value = [...select.options].some((option) => option.value === wanted) ? wanted : "all";
  }

  // Choosing an area moves the map to its stations.
  function fitStationArea() {
    if (els.stationArea.value === "all") return;
    const stations = mapStations();
    if (!stations.length) return;
    const bounds = L.latLngBounds(stations.map((station) => [station.lat, station.lon]));
    state.map.flyToBounds(bounds.pad(0.15), { maxZoom: 10, duration: 0.8 });
  }

  function readStationArea() {
    try { return localStorage.getItem("wapk.stationArea") || "all"; } catch { return "all"; }
  }

  function saveStationArea(value) {
    try { localStorage.setItem("wapk.stationArea", value); } catch { /* The choice lasts for this visit only. */ }
  }

  function stationColour(celsius) {
    const stops = STATION_TEMP_STOPS;
    if (celsius <= stops[0][0]) return stops[0][1];
    for (let i = 1; i < stops.length; i++) {
      if (celsius > stops[i][0]) continue;
      const [t0, c0] = stops[i - 1], [t1, c1] = stops[i];
      const f = (celsius - t0) / (t1 - t0);
      const channel = (hex, at) => parseInt(hex.slice(at, at + 2), 16);
      const mix = (at) => Math.round(channel(c0, at) + (channel(c1, at) - channel(c0, at)) * f).toString(16).padStart(2, "0");
      return `#${mix(1)}${mix(3)}${mix(5)}`;
    }
    return stops[stops.length - 1][1];
  }

  function stationTemperature(celsius) {
    return window.Atmos?.unit === "F" ? `${Math.round((celsius * 9) / 5 + 32)}°` : `${Math.round(celsius)}°`;
  }

  function renderStations() {
    if (!state.stationLayer) return;
    state.stationLayer.clearLayers();
    if (!els.stationsToggle.checked) return;
    const stations = mapStations();
    stations.forEach((station) => {
      const hasTemp = Number.isFinite(station.temp);
      const raining = isRainingNow(station);
      const wetEarlier = !raining && station.rainToday > 0;
      // A rain gauge that had rain earlier today (but not now) shows a still raindrop with the amount instead of a dot.
      if (!hasTemp && wetEarlier) {
        const drop = L.marker([station.lat, station.lon], {
          pane: "stations",
          keyboard: false,
          title: `${station.name}: ${station.rainToday} mm of rain today`,
          icon: L.divIcon({ className: "station-drop-marker", html: `<span class="station-drop" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M12 2.5S5 10 5 14.5a7 7 0 0 0 14 0C19 10 12 2.5 12 2.5Z"/></svg><b>${station.rainToday} mm</b></span>`, iconSize: null, iconAnchor: [7, 18] }),
        });
        drop.on("click", () => openStationPopup(station));
        state.stationLayer.addLayer(drop);
        return;
      }
      const marker = L.circleMarker([station.lat, station.lon], {
        renderer: state.stationRenderer,
        radius: hasTemp ? 5 : 4,
        stroke: true,
        color: raining ? "#1a5cff" : "rgba(10, 20, 30, 0.75)",
        weight: raining ? 2 : 1,
        fillColor: hasTemp ? stationColour(station.temp) : "#5aa9ff",
        fillOpacity: 0.95,
        bubblingMouseEvents: false,
      });
      marker.on("click", () => openStationPopup(station));
      state.stationLayer.addLayer(marker);
      if (raining) {
        const rain = L.marker([station.lat, station.lon], {
          pane: "stations",
          keyboard: false,
          title: `${station.name}: raining (${rateText(station)})`,
          icon: L.divIcon({ className: "station-rain-marker", html: rainBadgeHtml(), iconSize: [26, 26], iconAnchor: [13, 30] }),
        });
        rain.on("click", () => openStationPopup(station));
        state.stationLayer.addLayer(rain);
      }
    });
    els.stationsNote.hidden = false;
    els.stationsNote.textContent = stations.length ? `${stations.length.toLocaleString()} reporting now` : "No station readings right now";
    renderStationLabels();
  }

  // Raining now: a rain rate above zero, or the station's rain total went up within the last hour
  // (lastRainAt comes from the station service, which compares each 5-minute reading with the one before).
  function isRainingNow(station) {
    return station.rainRate > 0.2 || (Number.isFinite(station.lastRainAt) && Date.now() - station.lastRainAt <= 60 * 60000);
  }
  const rateText = (station) => (station.rainRate > 0.2 ? `${station.rainRate} mm/h` : "rain in the last hour");

  // A small cloud with falling drops (animated in radar.css; still when the visitor prefers less motion).
  function rainBadgeHtml() {
    return '<span class="station-rain" aria-hidden="true"><svg viewBox="0 0 24 16"><path d="M6.5 14a4.5 4.5 0 0 1-.7-8.9A6.2 6.2 0 0 1 17.8 4.2a4.9 4.9 0 0 1 .2 9.8Z"/></svg><i></i><i></i><i></i></span>';
  }

  function renderStationLabels() {
    if (!state.stationLabels) return;
    state.stationLabels.clearLayers();
    if (!els.stationsToggle.checked || state.map.getZoom() < STATION_LABEL_ZOOM) return;
    const bounds = state.map.getBounds().pad(0.1);
    // Where stations crowd together, write a temperature only where it does not overlap one already written.
    const placed = [];
    mapStations().filter((station) => Number.isFinite(station.temp) && bounds.contains([station.lat, station.lon])).filter((station) => {
      const point = state.map.latLngToContainerPoint([station.lat, station.lon]);
      if (placed.some((other) => Math.abs(other.x - point.x) < 34 && Math.abs(other.y - point.y) < 18)) return false;
      placed.push(point);
      return true;
    }).slice(0, 250).forEach((station) => {
      state.stationLabels.addLayer(L.marker([station.lat, station.lon], {
        pane: "stations",
        interactive: false,
        keyboard: false,
        icon: L.divIcon({ className: "station-label", html: stationTemperature(station.temp), iconSize: null, iconAnchor: [-7, 8] }),
      }));
    });
  }

  function openStationPopup(station) {
    const unitF = window.Atmos?.unit === "F";
    const temp = (celsius) => (Number.isFinite(celsius) ? (unitF ? `${Math.round((celsius * 9) / 5 + 32)}°F` : `${celsius.toFixed(1)}°C`) : null);
    const compass = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
    const wind = !Number.isFinite(station.wind) ? null : station.wind < 1 ? "Calm"
      : `${Number.isFinite(station.windDir) ? `${compass[Math.round(station.windDir / 45) % 8]} ` : ""}${Math.round(station.wind)} km/h${station.gust > station.wind ? `, gusts ${Math.round(station.gust)}` : ""}`;
    const content = document.createElement("div");
    const title = document.createElement("div");
    title.className = "popup-title";
    title.textContent = station.name;
    const meta = document.createElement("div");
    meta.className = "popup-meta";
    [
      ["Temperature", temp(station.temp)],
      ["Dew point", temp(station.dew)],
      ["Humidity", Number.isFinite(station.humidity) ? `${Math.round(station.humidity)}%` : null],
      ["Wind", wind],
      ["Pressure", Number.isFinite(station.pressure) ? `${Math.round(station.pressure)} hPa` : null],
      ["Raining now", isRainingNow(station) ? (station.rainRate > 0.2 ? `${station.rainRate} mm/h` : "yes, in the last hour") : null],
      ["Rain today", Number.isFinite(station.rainToday) ? `${station.rainToday} mm` : null],
    ].filter(([, value]) => value !== null).forEach(([label, value]) => {
      const line = document.createElement("div");
      const name = document.createElement("span");
      name.textContent = `${label}: `;
      const strong = document.createElement("strong");
      strong.textContent = value;
      line.append(name, strong);
      meta.append(line);
    });
    const when = document.createElement("div");
    when.className = "popup-meta";
    const where = station.region && station.region !== "Other" ? `${regionLabel(station.country, station.region)}, ${station.country} · ` : "";
    when.textContent = `${where}measured ${formatAge(station.at)}`;
    content.append(title, meta, when);
    L.popup({ maxWidth: 260 }).setLatLng([station.lat, station.lon]).setContent(content).openOn(state.map);
  }

  // ── Station temperature map ───────────────────────────────────────────────
  // Each station's temperature is brought to sea level (6.5 °C per km of height), spread between stations
  // by inverse-distance weighting, then brought back to the ground's height at every point, so hills come out
  // cooler than the valleys around them. Shown only over the stations' area, fading where they are very sparse.
  const STATION_TEMP_AREA = { south: 23, north: 37.5, west: 60.5, east: 79.5 };
  const ELEVATION_GRID = { file: "/elevation.bin?v=1", south: 23, north: 37.5, west: 60.5, east: 79.5, step: 0.1 };
  const LAPSE_PER_M = 0.0065;
  const STATION_TEMP_MAX_MINUTES = 60;

  async function loadElevation() {
    if (state.elevation !== undefined) return state.elevation;
    state.elevation = null;
    try {
      const response = await fetch(ELEVATION_GRID.file);
      if (!response.ok) throw new Error(`elevation ${response.status}`);
      const g = ELEVATION_GRID;
      const rows = Math.round((g.north - g.south) / g.step) + 1, cols = Math.round((g.east - g.west) / g.step) + 1;
      const heights = new Uint16Array(await response.arrayBuffer());
      if (heights.length === rows * cols) state.elevation = { heights, rows, cols };
    } catch (error) {
      console.warn("Ground heights unavailable; station temperatures are spread without them.", error);
    }
    return state.elevation;
  }

  async function loadStationArea() {
    if (state.stationArea !== undefined) return state.stationArea;
    state.stationArea = null;
    try {
      const response = await fetch("/station-area.json?v=1");
      if (response.ok) state.stationArea = await response.json();
    } catch { /* Without the outline the layer is not clipped. */ }
    return state.stationArea;
  }

  function groundAt(lat, lon) {
    const e = state.elevation, g = ELEVATION_GRID;
    if (!e) return 0;
    const r = Math.min(e.rows - 1.001, Math.max(0, (g.north - lat) / g.step));
    const c = Math.min(e.cols - 1.001, Math.max(0, (lon - g.west) / g.step));
    const r0 = Math.floor(r), c0 = Math.floor(c), fr = r - r0, fc = c - c0, k = r0 * e.cols + c0, h = e.heights;
    return (h[k] * (1 - fc) + h[k + 1] * fc) * (1 - fr) + (h[k + e.cols] * (1 - fc) + h[k + e.cols + 1] * fc) * fr;
  }

  async function renderStationTemps() {
    const on = els.stationTempToggle.checked && isActive();
    if (state.stationTempOverlay && !on) { state.map.removeLayer(state.stationTempOverlay); state.stationTempOverlay = null; }
    els.stationTempLegend.hidden = !on;
    if (!on) { stackLegends(); return; }
    renderStationTempLegend();
    window.Atmos?.loadStations?.();
    await loadElevation();
    const now = Date.now();
    const stations = (window.Atmos?.stations || []).filter((s) => Number.isFinite(s.temp) && now - s.at <= STATION_TEMP_MAX_MINUTES * 60000);
    if (!stations.length || !els.stationTempToggle.checked) return;
    const key = `${stations.length}:${stations[0].at}:${Boolean(state.elevation)}`;
    if (state.stationTempOverlay && state.stationTempKey === key) return;
    state.stationTempKey = key;

    // Two-pass (Barnes) analysis at sea level: a broad pass (about 150 km) fills the whole area smoothly, then a
    // local pass (about 35 km) adds what each station measured over and above it. No circles around single
    // stations, and the ground height shapes the result. Clipped to the stations' area at the end.
    const points = stations.map((s) => ({ lat: s.lat, lon: s.lon, sea: s.temp + LAPSE_PER_M * groundAt(s.lat, s.lon), cos: Math.cos((s.lat * Math.PI) / 180) }));
    const BROAD = 2 * 150 * 150, LOCAL = 2 * 35 * 35;
    const dist2 = (p, lat, lon) => { const dx = (p.lon - lon) * 111.32 * p.cos, dy = (p.lat - lat) * 110.57; return dx * dx + dy * dy; };
    const broadAt = (lat, lon) => {
      let sum = 0, weights = 0;
      for (const p of points) { const d2 = dist2(p, lat, lon); if (d2 > 450 * 450) continue; const w = Math.exp(-d2 / BROAD); sum += w * p.sea; weights += w; }
      return { value: weights ? sum / weights : NaN, weights };
    };
    points.forEach((p) => { p.left = p.sea - broadAt(p.lat, p.lon).value; });
    // The broad pass on a coarse 0.25° grid, then read smoothly for each pixel.
    const a = STATION_TEMP_AREA, G = 0.25;
    const gRows = Math.round((a.north - a.south) / G) + 1, gCols = Math.round((a.east - a.west) / G) + 1;
    const broad = new Float32Array(gRows * gCols), cover = new Float32Array(gRows * gCols);
    for (let r = 0; r < gRows; r++) for (let c = 0; c < gCols; c++) {
      const { value, weights } = broadAt(a.north - r * G, a.west + c * G);
      broad[r * gCols + c] = value; cover[r * gCols + c] = weights;
    }
    const grid = (array, lat, lon) => {
      const r = Math.min(gRows - 1.001, Math.max(0, (a.north - lat) / G)), c = Math.min(gCols - 1.001, Math.max(0, (lon - a.west) / G));
      const r0 = Math.floor(r), c0 = Math.floor(c), fr = r - r0, fc = c - c0, k = r0 * gCols + c0;
      return (array[k] * (1 - fc) + array[k + 1] * fc) * (1 - fr) + (array[k + gCols] * (1 - fc) + array[k + gCols + 1] * fc) * fr;
    };
    // Stations in 1° boxes for the local pass.
    const boxes = new Map();
    points.forEach((p) => { const k = `${Math.floor(p.lat)},${Math.floor(p.lon)}`; if (!boxes.has(k)) boxes.set(k, []); boxes.get(k).push(p); });
    const merc = (lat) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
    const width = 480, height = Math.round(width * (merc(a.north) - merc(a.south)) / (((a.east - a.west) * Math.PI) / 180));
    const canvas = document.createElement("canvas");
    canvas.width = width; canvas.height = height;
    const ctx = canvas.getContext("2d");
    const image = ctx.createImageData(width, height);
    const px = image.data;
    const colourCache = new Map();
    const rgb = (t) => {
      const k = Math.round(t * 4);
      if (!colourCache.has(k)) { const hex = stationColour(k / 4); colourCache.set(k, [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))); }
      return colourCache.get(k);
    };
    const toY = (lat) => ((merc(a.north) - merc(lat)) / (merc(a.north) - merc(a.south))) * height;
    const toX = (lon) => ((lon - a.west) / (a.east - a.west)) * width;
    for (let y = 0; y < height; y++) {
      const m = merc(a.north) - ((y + 0.5) / height) * (merc(a.north) - merc(a.south));
      const lat = (Math.atan(Math.sinh(m)) * 180) / Math.PI;
      const near = [];
      for (let bl = Math.floor(lat) - 1; bl <= Math.floor(lat) + 1; bl++) {
        for (let bo = Math.floor(a.west) - 1; bo <= Math.ceil(a.east); bo++) { const list = boxes.get(`${bl},${bo}`); if (list) near.push(...list); }
      }
      for (let x = 0; x < width; x++) {
        const lon = a.west + ((x + 0.5) / width) * (a.east - a.west);
        const base = grid(broad, lat, lon);
        if (!Number.isFinite(base)) continue;
        let sum = 0, weights = 0;
        for (const p of near) { const d2 = dist2(p, lat, lon); if (d2 > 105 * 105) continue; const w = Math.exp(-d2 / LOCAL); sum += w * p.left; weights += w; }
        const sea = base + sum / (weights + 0.35);
        // Fade only where even the broad pass has little to go on (far from every station).
        const alpha = Math.min(1, grid(cover, lat, lon) / 0.6);
        if (alpha < 0.02) continue;
        const [r, g, b] = rgb(sea - LAPSE_PER_M * groundAt(lat, lon));
        const i = (y * width + x) * 4;
        px[i] = r; px[i + 1] = g; px[i + 2] = b; px[i + 3] = Math.round(alpha * 215);
      }
    }
    ctx.putImageData(image, 0, 0);
    // Keep only the stations' area (Pakistan, Kashmir, Ladakh, East Punjab).
    const area = await loadStationArea();
    if (area) {
      ctx.globalCompositeOperation = "destination-in";
      ctx.beginPath();
      area.forEach((ring) => {
        for (let i = 0; i < ring.length; i += 2) (i ? ctx.lineTo : ctx.moveTo).call(ctx, toX(ring[i + 1]), toY(ring[i]));
        ctx.closePath();
      });
      ctx.fillStyle = "#000";
      ctx.fill("nonzero");
      ctx.globalCompositeOperation = "source-over";
    }
    const url = canvas.toDataURL("image/png");
    if (!els.stationTempToggle.checked) return;
    const bounds = [[a.south, a.west], [a.north, a.east]];
    if (state.stationTempOverlay) state.stationTempOverlay.setUrl(url);
    else state.stationTempOverlay = L.imageOverlay(url, bounds, { pane: "stationTemps", opacity: 0.8, interactive: false }).addTo(state.map);
  }

  function renderStationTempLegend() {
    const legend = els.stationTempLegend;
    if (!legend || legend.hidden) return;
    const unitF = window.Atmos?.unit === "F";
    const ticks = [-10, 0, 10, 20, 30, 40];
    const stops = STATION_TEMP_STOPS.filter(([t]) => t >= -10 && t <= 45).map(([t, c]) => `${c} ${((t + 10) / 55) * 100}%`).join(", ");
    legend.replaceChildren();
    const title = document.createElement("div");
    title.className = "map-legend-title";
    title.textContent = `Measured temperature · stations (${unitF ? "°F" : "°C"})`;
    const bar = document.createElement("div");
    bar.className = "map-legend-bar";
    bar.style.background = `linear-gradient(90deg, ${stops})`;
    const scale = document.createElement("div");
    scale.className = "map-legend-ticks";
    ticks.forEach((t) => {
      const tick = document.createElement("span");
      tick.textContent = unitF ? String(Math.round((t * 9) / 5 + 32)) : String(t);
      tick.style.left = `${((t + 10) / 55) * 100}%`;
      scale.append(tick);
    });
    legend.append(title, bar, scale);
    stackLegends();
  }

  // ── Station list beside the map ───────────────────────────────────────────
  const STATION_SORT_KEY = "wapk.stationSort";
  const STATION_SORTS = {
    warm: { has: (s) => Number.isFinite(s.temp), by: (a, b) => b.temp - a.temp },
    cold: { has: (s) => Number.isFinite(s.temp), by: (a, b) => a.temp - b.temp },
    rain: { has: (s) => Number.isFinite(s.rainToday), by: (a, b) => b.rainToday - a.rainToday || (b.rainRate || 0) - (a.rainRate || 0) },
    raining: { has: (s) => isRainingNow(s), by: (a, b) => (b.rainRate || 0) - (a.rainRate || 0) || (b.rainToday || 0) - (a.rainToday || 0) },
    wind: { has: (s) => Number.isFinite(s.wind), by: (a, b) => Math.max(b.wind, b.gust || 0) - Math.max(a.wind, a.gust || 0) },
    name: { has: () => true, by: (a, b) => a.name.localeCompare(b.name) },
  };

  function setStationPanelOpen(open) {
    els.stationPanel.hidden = !open;
    els.stationListButton.setAttribute("aria-expanded", String(open));
    els.stage.classList.toggle("is-stations-open", open);
    if (open) {
      if (window.matchMedia("(max-width: 880px)").matches) setLayersOpen(false);
      window.Atmos?.loadStations?.();
      renderStationAreas();
      renderStationList();
      if (!window.matchMedia("(pointer: coarse)").matches) els.stationSearch.focus();
    }
  }

  function renderStationList() {
    if (!els.stationList || els.stationPanel.hidden) return;
    const sort = STATION_SORTS[els.stationSort.value] || STATION_SORTS.warm;
    const words = els.stationSearch.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const all = mapStations();
    const list = all.filter(sort.has).filter((s) => words.every((word) => s.name.toLowerCase().includes(word))).sort(sort.by);
    els.stationPanelCount.textContent = all.length ? `· ${all.length.toLocaleString()}` : "";
    const unitF = window.Atmos?.unit === "F";
    const temp = (c) => (unitF ? `${Math.round((c * 9) / 5 + 32)}°` : `${Math.round(c)}°`);
    const rows = list.slice(0, 400).map((station) => {
      const item = document.createElement("li");
      const button = document.createElement("button");
      button.type = "button";
      button.className = "map-station-row";
      const [place, ...area] = station.name.split(",");
      const text = document.createElement("span");
      text.className = "map-station-name";
      const strong = document.createElement("strong");
      strong.textContent = place.trim();
      if (isRainingNow(station)) strong.insertAdjacentHTML("beforeend", rainBadgeHtml());
      const small = document.createElement("small");
      const province = station.region && station.region !== "Other" ? regionLabel(station.country, station.region) : "";
      const placeText = area.join(",").trim();
      small.textContent = [placeText && province && !placeText.includes(province) ? `${placeText}, ${province}` : placeText || province, formatAge(station.at)].filter(Boolean).join(" · ");
      // Rain and wind on every row.
      const readings = document.createElement("span");
      readings.className = "map-station-readings";
      const reading = (iconName, label, value, className = "") => {
        const chip = document.createElement("span");
        chip.className = `map-station-reading ${className}`.trim();
        chip.title = label;
        chip.innerHTML = window.AtmosIcons?.ui(iconName) || "";
        chip.append(value);
        readings.append(chip);
      };
      const raining = isRainingNow(station);
      if (Number.isFinite(station.rainToday) || raining) {
        reading("droplet", raining ? "Rain today, and the rate right now" : "Rain today",
          `${station.rainToday ?? 0} mm${raining ? ` · ${station.rainRate > 0.2 ? `${station.rainRate} mm/h now` : "raining"}` : ""}`, raining || station.rainToday > 0 ? "is-wet" : "");
      }
      if (Number.isFinite(station.wind)) {
        const compass = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
        const dir = Number.isFinite(station.windDir) && station.wind >= 1 ? `${compass[Math.round(station.windDir / 45) % 8]} ` : "";
        reading("wind", "Wind, and the strongest gust in the last 10 minutes",
          station.wind < 1 && !(station.gust >= 5) ? "Calm" : `${dir}${Math.round(station.wind)} km/h${station.gust > station.wind ? `, gusts ${Math.round(station.gust)}` : ""}`);
      }
      text.append(strong, small);
      if (readings.childElementCount) text.append(readings);
      const value = document.createElement("span");
      value.className = "map-station-value";
      if (els.stationSort.value === "rain" || els.stationSort.value === "raining" || !Number.isFinite(station.temp)) {
        const showRate = els.stationSort.value === "raining" && station.rainRate > 0.2;
        value.textContent = showRate ? `${station.rainRate}` : `${station.rainToday ?? 0}`;
        value.dataset.unit = showRate ? "mm/h" : "mm";
        value.classList.add("is-rain");
      } else {
        value.textContent = temp(station.temp);
        value.style.setProperty("--dot", stationColour(station.temp));
      }
      button.append(text, value);
      button.addEventListener("click", () => focusStation(station));
      item.append(button);
      return item;
    });
    if (!rows.length) {
      const empty = document.createElement("li");
      empty.className = "map-stations-empty";
      empty.textContent = !all.length ? "Station readings are loading…"
        : words.length ? "No station matches that name."
        : els.stationSort.value === "raining" ? "No station is catching rain right now." : "No stations to show.";
      rows.push(empty);
    }
    els.stationList.replaceChildren(...rows);
  }

  function focusStation(station) {
    if (!els.stationsToggle.checked) {
      els.stationsToggle.checked = true;
      els.stationsToggle.dispatchEvent(new Event("change"));
    }
    if (window.matchMedia("(max-width: 880px)").matches) setStationPanelOpen(false);
    state.map.flyTo([station.lat, station.lon], Math.max(state.map.getZoom(), 11), { duration: 0.8 });
    state.map.once("moveend", () => openStationPopup(station));
  }

  function readStationSort() {
    try {
      const value = localStorage.getItem(STATION_SORT_KEY);
      return value in STATION_SORTS ? value : "warm";
    } catch {
      return "warm";
    }
  }

  function saveStationSort(value) {
    try {
      localStorage.setItem(STATION_SORT_KEY, value);
    } catch {
      /* The choice lasts for this visit only. */
    }
  }

  function readStationsPreference() {
    try {
      return localStorage.getItem(STATIONS_VISIBLE_KEY) !== "0";
    } catch {
      return true;
    }
  }

  function saveStationsPreference(visible) {
    try {
      localStorage.setItem(STATIONS_VISIBLE_KEY, visible ? "1" : "0");
    } catch {
      /* The choice lasts for this visit only. */
    }
  }

  function renderFiresNote() {
    if (!els.firesToggle.checked || !state.fires) { els.firesNote.hidden = !els.firesToggle.checked; return; }
    els.firesNote.hidden = false;
    const newest = state.fires.fires.reduce((latest, fire) => Math.max(latest, fire[2]), 0) * 60000;
    els.firesNote.replaceChildren();
    const count = document.createElement("strong");
    count.textContent = state.fires.fires.length.toLocaleString();
    const windowHours = state.fires.hours || 24;
    els.firesNote.append(count, ` in ${windowHours} h`);
    const key = document.createElement("span");
    key.className = "fire-key";
    let from = 0;
    FIRE_AGE_BANDS.filter((band) => {
      const shown = from < windowHours;
      from = band.upTo;
      return shown;
    }).forEach(({ colour, label }) => {
      const item = document.createElement("span");
      const dot = document.createElement("i");
      dot.style.background = colour;
      item.append(dot, label);
      key.append(item);
    });
    els.firesNote.append(key);
    if (newest) els.firesNote.title = `Newest detection ${formatAge(newest)}. Satellites pass about twice a day; NASA publishes within ~3 hours.`;
  }

  function readFiresHours() {
    try {
      const hours = Number(localStorage.getItem(FIRES_HOURS_KEY));
      return FIRE_WINDOWS_HOURS.includes(hours) ? hours : 24;
    } catch {
      return 24;
    }
  }

  function saveFiresHours(hours) {
    try {
      localStorage.setItem(FIRES_HOURS_KEY, String(hours));
    } catch {
      // The choice still applies for this visit.
    }
  }

  function readFiresPreference() {
    try {
      return localStorage.getItem(FIRES_VISIBLE_KEY) === "1";
    } catch {
      return false;
    }
  }

  function saveFiresPreference(visible) {
    try {
      localStorage.setItem(FIRES_VISIBLE_KEY, visible ? "1" : "0");
    } catch {
      // The choice still applies for this visit.
    }
  }

  function readStrikesPreference() {
    try {
      return localStorage.getItem(STRIKES_VISIBLE_KEY) !== "0";
    } catch {
      return true;
    }
  }

  function strikeMarkerHtml(age, nearby) {
    return `<span class="strike-marker ${age} ${nearby ? "nearby" : ""}">
      <span class="strike-ring"></span>
      <span class="strike-core"></span>
      <span class="strike-bolt"></span>
    </span>`;
  }

  function ageClass(strike) {
    const minutes = Math.max(0, (Date.now() - strike.timestampMs) / 60_000);
    if (minutes <= 5) return "age-fresh";
    if (minutes <= 15) return "age-recent";
    return "age-older";
  }

  function strikePopupHtml(strike) {
    const distance = state.target
      ? `${haversineKm(state.target.lat, state.target.lon, strike.lat, strike.lon).toFixed(1)} km from ${escapeHtml(state.target.label)}`
      : "Choose a target to calculate distance";

    return `<div class="popup-title">Lightning strike</div>
      <div class="popup-meta">
        ${formatStrikeTime(strike.timestampMs)}<br>
        ${escapeHtml(distance)}<br>
        ${strike.lat.toFixed(3)}, ${strike.lon.toFixed(3)}
      </div>`;
  }

  function fitMapToStrikes(strikes) {
    const points = strikes.slice(0, 300).map((strike) => [strike.lat, strike.lon]);
    const bounds = L.latLngBounds(points);
    if (bounds.isValid()) {
      state.map.fitBounds(bounds, { padding: [32, 32], maxZoom: 9 });
    }
  }

  function requestCurrentLocation() {
    if (!navigator.geolocation) {
      showToast("Geolocation is not supported by this browser.", "danger");
      return;
    }

    const requestId = ++state.locationRequest;
    els.locateButton.disabled = true;
    els.locateButton.textContent = "Locating…";

    navigator.geolocation.getCurrentPosition(
      (position) => {
        if (requestId !== state.locationRequest) return;
        resetLocateButton();

        const coords = {
          lat: position.coords.latitude,
          lon: position.coords.longitude,
          label: "Current location",
          type: "user",
        };
        setTarget(coords, true);
        startLocationWatch();
      },
      (error) => {
        if (requestId !== state.locationRequest) return;
        resetLocateButton();
        showToast(`Location unavailable: ${error.message}`, "danger");
      },
      { enableHighAccuracy: true, maximumAge: 60_000, timeout: 12_000 },
    );
  }

  function resetLocateButton() {
    els.locateButton.disabled = false;
    els.locateButton.innerHTML = LOCATE_BUTTON_HTML;
  }

  function startLocationWatch() {
    if (state.userWatchId !== null || !navigator.geolocation) {
      return;
    }

    state.userWatchId = navigator.geolocation.watchPosition(
      (position) => {
        if (!state.target || state.target.type !== "user") {
          return;
        }
        state.target = {
          ...state.target,
          lat: position.coords.latitude,
          lon: position.coords.longitude,
        };
        renderTarget();
        evaluateAlerts();
        renderStrikes();
        renderDashboard();
      },
      () => {},
      { enableHighAccuracy: true, maximumAge: 90_000, timeout: 20_000 },
    );
  }

  function setTarget(target, flyTo) {
    state.target = target;
    renderTarget();
    evaluateAlerts();
    renderStrikes();
    renderDashboard();

    if (flyTo) {
      state.map.flyTo([target.lat, target.lon], 9, { duration: 0.7 });
    }
  }

  function renderTarget() {
    state.targetLayer.clearLayers();

    if (!state.target) {
      els.targetSummary.textContent = "Choose a location to enable radius alerts.";
      return;
    }

    const iconClass = state.target.type === "user" ? "user-marker" : "search-marker";
    const marker = L.marker([state.target.lat, state.target.lon], {
      icon: L.divIcon({
        className: "",
        html: `<span class="${iconClass}"></span>`,
        iconSize: [28, 28],
        iconAnchor: [14, 14],
      }),
    }).bindPopup(`<strong>${escapeHtml(state.target.label)}</strong><br>${state.radiusKm} km alert radius`);

    const circle = L.circle([state.target.lat, state.target.lon], {
      radius: state.radiusKm * 1000,
      color: "#0a8aa3",
      weight: 2,
      fillColor: "#0a8aa3",
      fillOpacity: 0.12,
    });

    marker.addTo(state.targetLayer);
    circle.addTo(state.targetLayer);

    els.targetSummary.textContent = `${state.target.label}: monitoring strikes within ${state.radiusKm} km.`;
  }

  function evaluateAlerts() {
    if (!state.target) {
      state.nearbyStrikes = [];
      return;
    }

    const nearby = state.visibleStrikes
      .map((strike) => ({
        ...strike,
        distanceKm: haversineKm(state.target.lat, state.target.lon, strike.lat, strike.lon),
      }))
      .filter((strike) => strike.distanceKm <= state.radiusKm)
      .sort((a, b) => a.distanceKm - b.distanceKm || b.timestampMs - a.timestampMs);

    const isLive = isLatestCheckpoint();
    const newNearby = isLive
      ? nearby.filter((strike) => !state.alertedStrikeIds.has(strike.id))
      : [];
    state.nearbyStrikes = nearby;
    newNearby.forEach((strike) => state.alertedStrikeIds.add(strike.id));

    if (newNearby.length) {
      const nearest = newNearby[0];
      const message = `${newNearby.length} strike${newNearby.length === 1 ? "" : "s"} within ${state.radiusKm} km. Nearest: ${nearest.distanceKm.toFixed(1)} km.`;
      showToast(message, "danger");
      notifyNearby(newNearby);
      if (els.soundToggle.checked) {
        playAlarm().catch(() => {});
      }
    }
  }

  function renderDashboard() {
    const nearby = state.nearbyStrikes;
    const newest = state.strikes[0];
    const latestFetch = state.lastFetchAt ? formatLocalTime(state.lastFetchAt) : "waiting";
    const feedDate = state.feedMeta?.date || state.feedMeta?.feedDate || "--";
    const total = Number(state.feedMeta?.totalCached ?? state.feedMeta?.count ?? state.strikes.length);
    const checkpoint = getSelectedCheckpoint();
    const checkpointLabel = formatCheckpointEnd(checkpoint);
    const windowLabel = selectedWindowLabel();
    const timelineMode = isLatestCheckpoint() ? "latest checkpoint" : "historical checkpoint";

    els.lastUpdated.textContent = `Last update: ${latestFetch}`;
    els.feedDate.textContent = `Feed date: ${feedDate}`;
    els.totalStrikes.textContent = total.toLocaleString();
    els.visibleStrikes.textContent = state.visibleStrikes.length.toLocaleString();
    els.nearbyStrikes.textContent = nearby.length.toLocaleString();
    els.nearestStrike.textContent = nearby[0] ? `${nearby[0].distanceKm.toFixed(1)} km` : "--";
    els.newestStrike.textContent = newest
      ? `Newest strike: ${formatStrikeTime(newest.timestampMs)}`
      : "Newest strike: --";

    if (!state.target) {
      els.alertCard.className = "alert-card";
      els.alertTitle.textContent = "No target selected";
      els.alertText.textContent = "Use your location or search a place to monitor nearby strikes.";
      els.mapHeadline.textContent = isLatestCheckpoint()
        ? "Live lightning map"
        : "Historical lightning map";
      els.mapSubline.textContent = `${state.visibleStrikes.length.toLocaleString()} strikes visible for ${windowLabel.toLowerCase()} ending ${checkpointLabel}.`;
    } else if (nearby.length) {
      els.alertCard.className = "alert-card danger";
      els.alertTitle.textContent = `${nearby.length} nearby`;
      els.alertText.textContent = `${nearby.length} strike${nearby.length === 1 ? "" : "s"} inside ${state.radiusKm} km of ${state.target.label} for the selected ${timelineMode}.`;
      els.mapHeadline.textContent = isLatestCheckpoint()
        ? "Lightning alert active"
        : "Historical nearby strikes";
      els.mapSubline.textContent = `Nearest strike is ${nearby[0].distanceKm.toFixed(1)} km away. ${windowLabel} ending ${checkpointLabel}.`;
    } else {
      els.alertCard.className = "alert-card safe";
      els.alertTitle.textContent = "No nearby strikes";
      els.alertText.textContent = `No strikes found inside ${state.radiusKm} km of ${state.target.label} for the selected ${timelineMode}.`;
      els.mapHeadline.textContent = isLatestCheckpoint()
        ? "Monitoring radius"
        : "Viewing historical checkpoint";
      els.mapSubline.textContent = `${windowLabel} ending ${checkpointLabel}.`;
    }

    renderAlertList(nearby);
    renderFeedList();
    renderTimeline(state.timeline);
  }

  function renderAlertList(nearby) {
    els.alertList.innerHTML = "";

    if (!nearby.length) {
      const empty = document.createElement("p");
      empty.className = "empty-state";
      empty.textContent = state.target
        ? "No cached strikes are currently inside the alert radius."
        : "Nearby strike alerts will appear here.";
      els.alertList.appendChild(empty);
      return;
    }

    nearby.slice(0, 10).forEach((strike) => {
      const item = document.createElement("article");
      item.className = "alert-item";
      item.innerHTML = `<div class="item-row">
        <strong>${strike.distanceKm.toFixed(1)} km away</strong>
        <span>${formatAge(strike.timestampMs)}</span>
      </div>
      <small>${formatStrikeTime(strike.timestampMs)} at ${strike.lat.toFixed(3)}, ${strike.lon.toFixed(3)}</small>`;
      els.alertList.appendChild(item);
    });
  }

  function renderFeedList() {
    els.feedList.innerHTML = "";

    if (!state.strikes.length) {
      const empty = document.createElement("p");
      empty.className = "empty-state";
      empty.textContent = "Waiting for strike data.";
      els.feedList.appendChild(empty);
      return;
    }

    state.strikes.slice(0, 10).forEach((strike) => {
      const item = document.createElement("article");
      item.className = "feed-item";
      const distance = state.target
        ? `${haversineKm(state.target.lat, state.target.lon, strike.lat, strike.lon).toFixed(1)} km`
        : "distance off";
      item.innerHTML = `<div class="item-row">
        <strong>${formatAge(strike.timestampMs)}</strong>
        <span>${distance}</span>
      </div>
      <small>${formatStrikeTime(strike.timestampMs)} at ${strike.lat.toFixed(3)}, ${strike.lon.toFixed(3)}</small>`;
      els.feedList.appendChild(item);
    });
  }

  function normalizeTimeline(timeline) {
    return timeline
      .map((bucket) => ({
        start: bucket.start || bucket.hourStart || bucket.hour,
        end: bucket.end || bucket.hourEnd || bucket.endTime,
        count: Number(bucket.count || 0),
      }))
      .map((bucket) => {
        if (!bucket.end && bucket.start) {
          bucket.end = new Date(Date.parse(bucket.start) + CHECKPOINT_MS).toISOString();
        }
        return bucket;
      })
      .filter((bucket) => bucket.start && bucket.end && Number.isFinite(bucket.count));
  }

  function buildTimeline(strikes, checkpointCount) {
    const latestEndMs = getTimelineEndMs(strikes);
    const buckets = [];
    const bucketByStart = new Map();

    for (let index = checkpointCount - 1; index >= 0; index -= 1) {
      const endMs = latestEndMs - index * CHECKPOINT_MS;
      const startMs = endMs - CHECKPOINT_MS;
      const bucket = {
        start: new Date(startMs).toISOString(),
        end: new Date(endMs).toISOString(),
        count: 0,
      };
      buckets.push(bucket);
      bucketByStart.set(startMs, bucket);
    }

    strikes.forEach((strike) => {
      const startMs = Math.floor(strike.timestampMs / CHECKPOINT_MS) * CHECKPOINT_MS;
      const bucket = bucketByStart.get(startMs);
      if (bucket) {
        bucket.count += 1;
      }
    });

    return buckets;
  }

  function getTimelineEndMs(strikes) {
    const latestStrikeMs = strikes
      .map((strike) => strike.timestampMs)
      .filter(Number.isFinite)
      .sort((a, b) => b - a)[0];
    const anchorMs = latestStrikeMs || Date.now();
    return Math.floor(anchorMs / CHECKPOINT_MS) * CHECKPOINT_MS + CHECKPOINT_MS;
  }

  function getTimelineBuckets() {
    return state.timeline.length
      ? state.timeline.slice(-CHECKPOINT_COUNT)
      : buildTimeline([], CHECKPOINT_COUNT);
  }

  function getTimelineRangeCheckpointCount() {
    const checkpoints = Math.round((state.timelineRangeHours * 60 * 60 * 1000) / CHECKPOINT_MS);
    return Math.min(CHECKPOINT_COUNT, Math.max(1, checkpoints));
  }

  function getTimelineBounds(buckets = getTimelineBuckets()) {
    const endIndex = Math.max(0, buckets.length - 1);
    const visibleCount = Math.min(buckets.length || 1, getTimelineRangeCheckpointCount());
    const startIndex = Math.max(0, endIndex - visibleCount + 1);
    return { startIndex, endIndex, visibleCount };
  }

  function selectTimelineIndex(index) {
    const { startIndex, endIndex } = getTimelineBounds();
    state.timelineIndex = Math.min(endIndex, Math.max(startIndex, index));
    state.timelineLive = state.timelineIndex >= endIndex;
    updateVisibleStrikes();
    evaluateAlerts();
    renderStrikes();
    renderDashboard();
  }

  function setTimelineRange(hours) {
    if (![1, 6, 12, 24].includes(hours)) return;

    state.timelineRangeHours = hours;
    const { startIndex, endIndex } = getTimelineBounds();
    if (state.timelineIndex < startIndex || state.timelineIndex > endIndex) {
      state.timelineIndex = endIndex;
      state.timelineLive = true;
    }

    updateVisibleStrikes();
    evaluateAlerts();
    renderStrikes();
    renderDashboard();
  }

  function toggleTimelinePlayback() {
    if (state.timelinePlaying) {
      stopTimelinePlayback();
      return;
    }

    startTimelinePlayback();
  }

  function startTimelinePlayback() {
    const { startIndex, endIndex } = getTimelineBounds();
    if (startIndex === endIndex) {
      selectTimelineIndex(endIndex);
      return;
    }

    if (state.timelineIndex >= endIndex || state.timelineIndex < startIndex) {
      state.timelineIndex = startIndex;
      state.timelineLive = false;
      updateVisibleStrikes();
      evaluateAlerts();
      renderStrikes();
      renderDashboard();
    }

    state.timelinePlaying = true;
    updateTimelinePlaybackButton();
    state.timelinePlaybackTimer = window.setInterval(advanceTimelinePlayback, TIMELINE_PLAYBACK_MS);
  }

  function advanceTimelinePlayback() {
    const { endIndex } = getTimelineBounds();
    if (state.timelineIndex >= endIndex) {
      stopTimelinePlayback();
      state.timelineLive = true;
      renderDashboard();
      return;
    }

    state.timelineIndex += 1;
    state.timelineLive = state.timelineIndex >= endIndex;
    updateVisibleStrikes();
    evaluateAlerts();
    renderStrikes();
    renderDashboard();

    if (state.timelineIndex >= endIndex) {
      stopTimelinePlayback();
    }
  }

  function stopTimelinePlayback() {
    if (state.timelinePlaybackTimer) {
      window.clearInterval(state.timelinePlaybackTimer);
      state.timelinePlaybackTimer = null;
    }

    if (state.timelinePlaying) {
      state.timelinePlaying = false;
      updateTimelinePlaybackButton();
    }
  }

  function renderTimeline(timeline) {
    const buckets = timeline.length ? timeline.slice(-CHECKPOINT_COUNT) : buildTimeline([], CHECKPOINT_COUNT);
    const { startIndex, endIndex } = getTimelineBounds(buckets);
    const visibleBuckets = buckets.slice(startIndex, endIndex + 1);
    const max = Math.max(1, ...visibleBuckets.map((bucket) => bucket.count));
    els.timelineBars.innerHTML = "";
    syncTimelineSelection();
    renderTimelineControls(buckets);
    els.timelineBars.style.setProperty("--timeline-bars", String(Math.max(1, visibleBuckets.length)));

    visibleBuckets.forEach((bucket, index) => {
      const timelineIndex = startIndex + index;
      const bar = document.createElement("button");
      const percent = Math.max(6, Math.round((bucket.count / max) * 100));
      bar.className = `timeline-bar ${bucket.count ? "" : "quiet"} ${
        timelineIndex === state.timelineIndex ? "active" : ""
      }`;
      bar.type = "button";
      bar.style.height = `${percent}%`;
      bar.dataset.count = bucket.count.toLocaleString();
      bar.title = `${formatCheckpointRange(bucket)}: ${bucket.count.toLocaleString()} strikes`;
      bar.addEventListener("click", () => {
        stopTimelinePlayback();
        selectTimelineIndex(timelineIndex);
      });
      els.timelineBars.appendChild(bar);
    });
  }

  function renderTimelineControls(buckets) {
    const checkpoint = getSelectedCheckpoint();
    const { startIndex, endIndex } = getTimelineBounds(buckets);
    const selectedIndex = Math.min(Math.max(state.timelineIndex, startIndex), endIndex);
    els.timelineSlider.min = String(startIndex);
    els.timelineSlider.max = String(endIndex);
    els.timelineSlider.value = String(selectedIndex);
    els.timelineLabel.textContent = isLatestCheckpoint() ? "Latest" : formatCheckpointEnd(checkpoint);
    els.timelineWindow.textContent = `${selectedWindowLabel()} ending ${formatCheckpointEnd(checkpoint)}`;
    els.timelineRangeLabel.textContent = `Playing last ${state.timelineRangeHours}h | 15 min steps`;
    updateTimelineRangeButtons();
    updateTimelinePlaybackButton();
  }

  function updateTimelineRangeButtons() {
    els.timelineRangeButtons.forEach((button) => {
      const isActive = Number(button.dataset.timelineHours) === state.timelineRangeHours;
      button.classList.toggle("active", isActive);
      button.setAttribute("aria-pressed", String(isActive));
    });
  }

  function updateTimelinePlaybackButton() {
    els.timelinePlayButton.textContent = state.timelinePlaying ? "Pause" : "Play";
    els.timelinePlayButton.classList.toggle("active", state.timelinePlaying);
    els.timelinePlayButton.setAttribute(
      "aria-label",
      state.timelinePlaying ? "Pause timeline" : "Play timeline",
    );
  }

  async function performSearch(query) {
    els.searchResults.innerHTML = "";

    if (!query) {
      showToast("Enter a place name or coordinates to search.");
      return;
    }

    const coordinates = parseCoordinates(query);
    if (coordinates) {
      setTarget({ ...coordinates, label: `${coordinates.lat.toFixed(3)}, ${coordinates.lon.toFixed(3)}`, type: "search" }, true);
      return;
    }

    setConnection("loading", "Searching location");

    try {
      const results = await searchPlaces(query);
      renderSearchResults(results);
      if (results[0]) {
        setTarget(
          {
            lat: Number(results[0].lat),
            lon: Number(results[0].lon),
            label: shortPlaceName(results[0].display_name),
            type: "search",
          },
          true,
        );
      } else {
        showToast("No matching places found.", "danger");
      }
      restoreFeedConnection();
    } catch (error) {
      const message = error instanceof Error ? error.message : "Search failed";
      setConnection("error", "Location search failed");
      showToast(message, "danger");
    }
  }

  async function searchPlaces(query) {
    const sameOrigin = window.location.protocol === "http:" || window.location.protocol === "https:";
    const endpoints = sameOrigin
      ? [apiUrl(`/api/search?q=${encodeURIComponent(query)}`), nominatimUrl(query)]
      : [nominatimUrl(query)];
    let lastError = null;

    for (const endpoint of endpoints) {
      try {
        const response = await fetchWithTimeout(endpoint, 12_000);
        if (!response.ok) {
          throw new Error(`Search returned ${response.status}`);
        }
        const payload = await response.json();
        return Array.isArray(payload) ? payload : payload.results || [];
      } catch (error) {
        lastError = error;
      }
    }

    throw lastError || new Error("Search is unavailable.");
  }

  function nominatimUrl(query) {
    return `https://nominatim.openstreetmap.org/search?format=json&limit=5&q=${encodeURIComponent(query)}`;
  }

  // ── Radar legend: PMD's scale for the shown product, IMD's reflectivity scale ──
  // Colours from PMD's own legend pictures (ffd.pmd.gov.pk/storage/radar/legends) and IMD's pictures, weakest first.
  const RADAR_SCALES = {
    rate: {
      title: "PMD rain rate (mm/h)",
      colours: ["#a7ffff", "#51f2ff", "#66d4fb", "#0097ff", "#026df8", "#0745f8", "#a7fa84", "#57fa23", "#05e033", "#fcfe4d", "#ffd800", "#ffa600", "#fd8113", "#ff1c00", "#cc0071", "#9900cc"],
      ticks: [[0, "1"], [5, "10"], [9, "43"], [12, "100"], [15, "233"]],
    },
    rain12: {
      title: "PMD rainfall, last 12 h (mm)",
      colours: ["#e6e6fa", "#66d4fb", "#0097ff", "#0000ff", "#90ee90", "#57fa23", "#05e033", "#fcfe4d", "#ffd800", "#ffa600", "#fd8113", "#ff1c00", "#bb4040", "#561238", "#9900cc"],
      ticks: [[0, "0.5"], [4, "6"], [8, "35"], [11, "120"], [14, "360"]],
    },
    imd: {
      title: "IMD radar reflectivity (dBZ)",
      colours: ["#3a00a0", "#0019b0", "#003ac8", "#0047ff", "#0079ff", "#1aa3ff", "#53d1ff", "#87f1ff", "#ffffff", "#fcfc7a", "#ffe600", "#ffbd00", "#ff7300", "#ff3f00", "#c80000"],
      ticks: [[0, "20"], [4, "30"], [8, "41"], [12, "52"], [14, "60"]],
    },
  };

  function radarScaleRow(scale) {
    const row = document.createElement("div");
    row.className = "map-radar-legend-row";
    const title = document.createElement("div");
    title.className = "map-legend-title";
    title.textContent = scale.title;
    const bar = document.createElement("div");
    bar.className = "map-legend-bar";
    const step = 100 / scale.colours.length;
    bar.style.background = `linear-gradient(90deg, ${scale.colours.map((colour, index) => `${colour} ${(index * step).toFixed(2)}% ${((index + 1) * step).toFixed(2)}%`).join(", ")})`;
    const ticks = document.createElement("div");
    ticks.className = "map-legend-ticks";
    scale.ticks.forEach(([index, label]) => {
      const tick = document.createElement("span");
      tick.textContent = label;
      tick.style.left = `${((index + 0.5) * step).toFixed(2)}%`;
      ticks.append(tick);
    });
    row.append(title, bar, ticks);
    return row;
  }

  function renderRadarLegend() {
    const legend = els.radarLegend;
    if (!legend) return;
    const rows = [];
    if (els.pmdToggle.checked && state.pmdLegendProduct) rows.push(radarScaleRow(state.pmdLegendProduct === "rain12" ? RADAR_SCALES.rain12 : RADAR_SCALES.rate));
    if (els.pmdToggle.checked && state.imdShown && state.imdRadar?.isVisible()) rows.push(radarScaleRow(RADAR_SCALES.imd));
    legend.replaceChildren(...rows);
    legend.hidden = !rows.length;
    stackLegends();
  }

  // The forecast, satellite and radar legends share the bottom-left corner: stack whichever are showing.
  function stackLegends() {
    const legends = [els.forecastLegend, els.satelliteLegend, els.stationTempLegend, els.radarLegend].filter(Boolean);
    legends.forEach((legend) => (legend.style.bottom = ""));
    const shown = legends.filter((legend) => !legend.hidden);
    if (!shown.length) return;
    let bottom = parseFloat(getComputedStyle(shown[0]).bottom) || 80;
    shown.forEach((legend) => {
      legend.style.bottom = `${bottom}px`;
      bottom += legend.offsetHeight + 8;
    });
  }

  // IMD radars follow the Radar button (and the map being open); Settings can leave them out to save data.
  function syncImdRadar() {
    const on = Boolean(state.imdRadar) && isActive() && els.pmdToggle.checked && els.imdToggle.checked;
    state.imdRadar?.setVisible(on);
    if (!on) renderImdStatus(null);
  }

  function renderImdStatus(summary) {
    state.imdShown = Boolean(summary?.shown.length);
    renderRadarLegend();
    if (!els.imdStatus) return;
    if (!els.imdToggle.checked) {
      els.imdStatus.textContent = "IMD India radars are off.";
      return;
    }
    if (!summary) {
      els.imdStatus.textContent = els.pmdToggle.checked ? "Loading IMD radars…" : "IMD radars show with the Radar layer.";
      return;
    }
    const parts = [summary.shown.length ? `Showing ${summary.shown.join(", ")}.` : "No IMD radar picture is current right now."];
    if (summary.stale.length) parts.push(`Not updating: ${summary.stale.join(", ")}.`);
    els.imdStatus.textContent = `${parts.join(" ")} IMD pictures, rain cut out and placed by WeatherPK; positions within a few km.`;
  }

  function readImdPreference() {
    try {
      return localStorage.getItem("wapk.imdRadar") !== "0";
    } catch {
      return true;
    }
  }

  function saveImdPreference(on) {
    try {
      localStorage.setItem("wapk.imdRadar", on ? "1" : "0");
    } catch {
      // The choice still applies for this visit.
    }
  }

  function apiUrl(path) {
    return API_BASE_URL ? `${API_BASE_URL}${path}` : path;
  }

  function renderSearchResults(results) {
    els.searchResults.innerHTML = "";
    results.slice(0, 5).forEach((result) => {
      const button = document.createElement("button");
      button.className = "search-result-button";
      button.type = "button";
      button.innerHTML = `<strong>${escapeHtml(shortPlaceName(result.display_name))}</strong>
        <span>${Number(result.lat).toFixed(3)}, ${Number(result.lon).toFixed(3)}</span>`;
      button.addEventListener("click", () => {
        userGesture();
        setTarget(
          {
            lat: Number(result.lat),
            lon: Number(result.lon),
            label: shortPlaceName(result.display_name),
            type: "search",
          },
          true,
        );
      });
      els.searchResults.appendChild(button);
    });
  }

  function parseCoordinates(query) {
    const match = query.match(/^\s*(-?\d+(?:\.\d+)?)\s*[, ]\s*(-?\d+(?:\.\d+)?)\s*$/);
    if (!match) return null;

    const lat = Number(match[1]);
    const lon = Number(match[2]);
    if (lat < -90 || lat > 90 || lon < -180 || lon > 180) {
      showToast("Coordinates are outside valid latitude/longitude ranges.", "danger");
      return null;
    }
    return { lat, lon };
  }

  async function enableNotifications() {
    if (!("Notification" in window)) {
      showToast("Browser notifications are not supported here.", "danger");
      return;
    }

    const permission = await Notification.requestPermission();
    updateNotificationButton();

    if (permission === "granted") {
      showToast("Browser lightning alerts enabled.", "success");
    } else {
      showToast("Notifications were not enabled.");
    }
  }

  function updateNotificationButton() {
    if (!("Notification" in window)) {
      els.notificationButton.textContent = "Alerts unavailable";
      els.notificationButton.disabled = true;
      return;
    }

    els.notificationButton.textContent =
      Notification.permission === "granted" ? "Alerts enabled" : "Enable alerts";
  }

  function notifyNearby(strikes) {
    if (!("Notification" in window) || Notification.permission !== "granted") {
      return;
    }

    const nearest = strikes[0];
    try {
      new Notification("Lightning alert", {
        body: `${strikes.length} new strike${strikes.length === 1 ? "" : "s"} within ${state.radiusKm} km. Nearest: ${nearest.distanceKm.toFixed(1)} km.`,
        tag: "lightning-weather-x-alert",
        renotify: true,
      });
    } catch {
      // Android Chrome only allows notifications from a service worker; the in-page toast still shows.
    }
  }

  async function playAlarm() {
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) return;

    state.audioContext = state.audioContext || new AudioContext();
    if (state.audioContext.state === "suspended") {
      await state.audioContext.resume();
    }

    const ctx = state.audioContext;
    const now = ctx.currentTime;
    [0, 0.28, 0.56].forEach((offset, index) => {
      const oscillator = ctx.createOscillator();
      const gain = ctx.createGain();
      oscillator.type = "sawtooth";
      oscillator.frequency.setValueAtTime(index % 2 === 0 ? 740 : 520, now + offset);
      gain.gain.setValueAtTime(0.0001, now + offset);
      gain.gain.exponentialRampToValueAtTime(0.16, now + offset + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + offset + 0.2);
      oscillator.connect(gain).connect(ctx.destination);
      oscillator.start(now + offset);
      oscillator.stop(now + offset + 0.22);
    });
  }

  function userGesture() {
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext || state.audioContext) return;

    state.audioContext = new AudioContext();
    if (state.audioContext.state === "suspended") {
      state.audioContext.resume().catch(() => {});
    }
  }

  function scheduleAutoRefresh() {
    if (state.autoRefreshTimer) {
      window.clearInterval(state.autoRefreshTimer);
      state.autoRefreshTimer = null;
    }

    if (els.autoRefreshToggle.checked) {
      state.autoRefreshTimer = window.setInterval(() => fetchStrikes(true), AUTO_REFRESH_MS);
    }
  }

  function restoreFeedConnection() {
    if (state.feedHealthy) setConnection("ok", "Live strike feed connected");
    else setConnection("error", "Strike feed unavailable");
  }

  function setConnection(status, message) {
    els.connectionStatus.textContent = message;
    els.liveDot.classList.toggle("warning", status === "loading");
    els.liveDot.classList.toggle("error", status === "error");
  }

  function showToast(message, tone) {
    const toast = document.createElement("div");
    toast.className = `radar-toast ${tone || ""}`;
    toast.textContent = message;
    els.toastStack.appendChild(toast);
    window.setTimeout(() => {
      toast.remove();
    }, 5200);
  }

  function haversineKm(lat1, lon1, lat2, lon2) {
    const radius = 6371;
    const dLat = toRadians(lat2 - lat1);
    const dLon = toRadians(lon2 - lon1);
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(toRadians(lat1)) *
        Math.cos(toRadians(lat2)) *
        Math.sin(dLon / 2) *
        Math.sin(dLon / 2);
    return radius * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  function toRadians(value) {
    return (value * Math.PI) / 180;
  }

  function formatStrikeTime(timestampMs) {
    if (!Number.isFinite(timestampMs)) return "--";
    return new Intl.DateTimeFormat(undefined, {
      hour: "2-digit", hour12: true,
      minute: "2-digit",
      second: "2-digit",
      timeZone: VIEW_TIMEZONE,
      timeZoneName: "short",
    }).format(new Date(timestampMs));
  }

  function formatUnixTime(seconds) {
    const timestampMs = Number(seconds) * 1000;
    if (!Number.isFinite(timestampMs)) return "unknown";
    return new Intl.DateTimeFormat(undefined, {
      hour: "2-digit", hour12: true,
      minute: "2-digit",
      timeZoneName: "short",
    }).format(new Date(timestampMs));
  }

  function formatCheckpointEnd(checkpoint) {
    if (!checkpoint?.end) return "latest checkpoint";
    const date = new Date(checkpoint.end);
    if (Number.isNaN(date.getTime())) return "Unknown hour";
    return new Intl.DateTimeFormat(undefined, {
      month: "short",
      day: "2-digit",
      hour: "2-digit", hour12: true,
      minute: "2-digit",
      timeZone: VIEW_TIMEZONE,
    }).format(date);
  }

  function formatCheckpointRange(checkpoint) {
    if (!checkpoint?.start || !checkpoint?.end) return "Unknown checkpoint";
    const start = new Date(checkpoint.start);
    const end = new Date(checkpoint.end);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
      return "Unknown checkpoint";
    }

    const formatter = new Intl.DateTimeFormat(undefined, {
      hour: "2-digit", hour12: true,
      minute: "2-digit",
      timeZone: VIEW_TIMEZONE,
    });
    return `${formatter.format(start)} - ${formatter.format(end)}`;
  }

  function selectedWindowLabel() {
    const filter = els.timeFilter.value;
    if (filter === "all") return "Previous 24 hours";
    const minutes = Number(filter);
    if (minutes < 60) return `Previous ${minutes} minutes`;
    const hours = minutes / 60;
    return `Previous ${hours} hour${hours === 1 ? "" : "s"}`;
  }

  function formatLocalTime(date) {
    return new Intl.DateTimeFormat(undefined, {
      hour: "2-digit", hour12: true,
      minute: "2-digit",
      second: "2-digit",
    }).format(date);
  }

  function formatAge(timestampMs) {
    const diff = Math.max(0, Date.now() - timestampMs);
    const minutes = Math.floor(diff / 60_000);
    if (minutes < 1) return "just now";
    if (minutes < 60) return `${minutes} min ago`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `${hours} hr ago`;
    return `${Math.floor(hours / 24)} day ago`;
  }

  function shortPlaceName(name) {
    return String(name || "Selected place")
      .split(",")
      .slice(0, 3)
      .map((part) => part.trim())
      .filter(Boolean)
      .join(", ");
  }

  function escapeHtml(value) {
    return String(value)
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#039;");
  }
})();

