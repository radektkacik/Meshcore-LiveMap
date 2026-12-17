import { keys as settingKeys, settings as defaultSettings } from "./settings.js";
import { addWinterTerrainLayers, resolveWinterLayerOptions, winterLayerStateKey } from "./winter-layers.js";

const RASTER_BASE_CONFIGS = {
  osm: {
    url: "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
    options: {
      attribution: "&copy; OpenStreetMap contributors",
      className: "standard-basemap",
      maxZoom: 19,
    },
  },
  topo: {
    url: "https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png",
    options: {
      attribution: "Map data &copy; OpenStreetMap contributors, SRTM | Map style &copy; OpenTopoMap (CC-BY-SA)",
      maxZoom: 19,
      maxNativeZoom: 17,
      subdomains: "abc",
    },
  },
  sat: {
    url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
    options: {
      attribution: "Tiles &copy; Esri — Source: Esri, Maxar, Earthstar Geographics, and the GIS User Community",
      className: "satellite-layer",
      maxZoom: 19,
      maxNativeZoom: 18,
    },
  },
  dark: {
    url: "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
    options: {
      attribution: "&copy; OpenStreetMap contributors",
      className: "dark-basemap",
      maxZoom: 19,
    },
  },
};

export const VECTOR_BASE_STYLES = {
  vector: {
    attribution: '© <a href="https://openfreemap.org" target="_blank" rel="noreferrer">OpenFreeMap</a> © <a href="https://www.openmaptiles.org/" target="_blank" rel="noreferrer">OpenMapTiles</a> Data © OpenStreetMap contributors',
    dark: "https://tiles.openfreemap.org/styles/dark",
    light: "https://tiles.openfreemap.org/styles/liberty",
  },
};

function vectorStyles() {
  return {
    ...VECTOR_BASE_STYLES,
    winter: {
      ...VECTOR_BASE_STYLES.vector,
      attribution: VECTOR_BASE_STYLES.vector.attribution
        + ' · <a href="https://registry.opendata.aws/terrain-tiles/" target="_blank" rel="noreferrer">Mapzen Terrain Tiles / AWS</a>',
    },
  };
}

export function resolveInitialBaseLayer({
  params = null,
  storedBase = null,
  beta = false,
  theme = "light",
  explicit = false,
} = {}) {
  const styles = vectorStyles();
  const keys = ["osm", ...Object.keys(styles), "topo", "sat", "dark"];
  const requested = params?.get?.("base");
  const initial = keys.includes(requested) ? requested : storedBase;
  // Older builds auto-saved the OSM default before explicit choices were
  // marked. Treat that legacy value as "not chosen" so 2.0 starts on the
  // winter base map; an explicit ?base=osm always wins.
  const legacyAutoOsm = !explicit && storedBase === "osm" && !keys.includes(requested);
  if (!legacyAutoOsm && keys.includes(initial)) {
    return initial === "dark" && theme !== "dark" ? "winter" : initial;
  }
  return "winter";
}

async function defaultLoadMapLibreLayer() {
  const [maplibre, leaflet, worker] = await Promise.all([
    import("maplibre-gl"),
    import("@maplibre/maplibre-gl-leaflet"),
    import("maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url"),
  ]);
  maplibre.setWorkerUrl(worker.default);
  return leaflet.maplibreGL;
}

// Leaflet zoom levels for OpenFreeMap Dark (place_*) and Liberty (label_*).
const WINTER_PLACE_ZOOM = new Map([
  ["place_town", 9], ["label_town", 9],
  ["place_village", 12], ["label_village", 12],
  ["place_suburb", 13], ["label_other", 13],
  ["place_other", 14],
]);

function applyWinterPalette(style, theme) {
  // A flat topographic basemap does not need the base style's 3D buildings.
  style.layers = style.layers.filter(layer => layer.type !== "fill-extrusion");
  const colors = theme === "dark"
    ? { background: "#212d37", water: "#253f59", vegetation: "#2c413d" }
    : { background: "#f4f6f7", water: "#b1d5e8", vegetation: "#dce9e4" };
  for (const layer of style.layers) {
    const minZoom = WINTER_PLACE_ZOOM.get(layer.id);
    if (minZoom && layer["source-layer"] === "place") {
      // The Leaflet adapter runs MapLibre one zoom level lower.
      layer.minzoom = Math.max(layer.minzoom ?? 0, minZoom - 1);
      layer.layout = {
        ...layer.layout,
        "text-padding": ["step", ["zoom"], 12, 9, 6, 11, 3],
      };
    }
    if (theme === "dark" && layer.type === "symbol" && layer.layout?.["text-field"]) {
      // The original dark style uses dim grey labels on almost black land.
      const source = layer["source-layer"];
      layer.paint = {
        ...layer.paint,
        "text-color": source === "water_name" ? "#b5dfff" : source === "place" ? "#d2dce5" : "#cbd8e4",
        "text-halo-color": "#101b27",
        "text-halo-width": 1.5,
        "text-halo-blur": 0.3,
      };
      if (source === "place") {
        // Keep the original spelling and size hierarchy from the map tiles.
        layer.layout["text-transform"] = "none";
      } else if (typeof layer.layout["text-size"] === "number") {
        layer.layout["text-size"] = Math.max(layer.layout["text-size"], 11);
      }
    }
    const color = layer.type === "background" ? colors.background
      : layer.type !== "fill" ? null
      : layer["source-layer"] === "water" ? colors.water
      : ["landcover", "park"].includes(layer["source-layer"]) ? colors.vegetation : null;
    if (color) layer.paint = { ...layer.paint, [layer.type + "-color"]: color };
  }
}

export function createBasemapManager({
  L,
  map,
  beta = false,
  params = null,
  settingsStore = defaultSettings,
  storageKeys = settingKeys,
  getTheme = () => "light",
  onActiveKeyChange = () => {},
  onLayerApplied = () => {},
  fetchStyle = (...args) => fetch(...args),
  importWinterContours = () => import("./winter-contours.js"),
  loadMapLibreLayer = defaultLoadMapLibreLayer,
} = {}) {
  const styles = vectorStyles();
  const baseKeys = ["osm", ...Object.keys(styles), "topo", "sat", "dark"];
  const rasterLayers = new Map();
  let activeKey = resolveInitialBaseLayer({
    params,
    storedBase: settingsStore.get(storageKeys.baseLayer),
    beta,
    theme: getTheme(),
    explicit: settingsStore.get(storageKeys.baseLayerExplicit) === "1",
  });
  let winterOptions = resolveWinterLayerOptions({
    storedRelief: settingsStore.get(storageKeys.winterRelief),
    storedContours: settingsStore.get(storageKeys.winterContours),
    params,
  });
  let currentLayer = null;
  let currentLayerKey = null;
  let appliedBaseKey = null;
  let requestId = 0;
  let maplibreLayerFactory = null;

  function isVectorBaseLayer(key) {
    return Object.hasOwn(styles, key);
  }

  function getRasterLayer(resolvedKey) {
    if (!rasterLayers.has(resolvedKey)) {
      const config = RASTER_BASE_CONFIGS[resolvedKey];
      if (!config) return null;
      rasterLayers.set(resolvedKey, L.tileLayer(config.url, { ...config.options }));
    }
    return rasterLayers.get(resolvedKey);
  }

  function loadMaplibre() {
    if (!maplibreLayerFactory) {
      maplibreLayerFactory = Promise.resolve(loadMapLibreLayer()).catch((error) => {
        maplibreLayerFactory = null;
        throw error;
      });
    }
    return maplibreLayerFactory;
  }

  async function showBaseLayer(key) {
    const theme = getTheme() === "dark" ? "dark" : "light";
    const showRelief = key === "winter" && winterOptions.relief;
    const showContours = key === "winter" && winterOptions.contours;
    const resolvedKey = isVectorBaseLayer(key)
      ? `${key}:${theme}${key === "winter" ? `:${winterLayerStateKey({ relief: showRelief, contours: showContours })}` : ""}`
      : (key === "osm" && theme === "dark" ? "dark" : key);
    const nextRequestId = ++requestId;
    if (currentLayer && currentLayerKey === resolvedKey) return true;
    let nextLayer = null;
    if (isVectorBaseLayer(key)) {
      const styleUrl = styles[key][theme];
      const winterStyle = key === "winter"
        ? fetchStyle(styleUrl, { signal: AbortSignal.timeout(8000) }).then((response) => {
          if (!response.ok) throw new Error("Vektorový styl se nepodařilo načíst");
          return response.json();
        })
        : styleUrl;
      const [maplibreGL, loadedStyle, winterContoursModule] = await Promise.all([
        loadMaplibre(),
        winterStyle,
        showContours ? importWinterContours() : null,
      ]).catch((error) => {
        if (nextRequestId === requestId) throw error;
        return [];
      });
      if (nextRequestId !== requestId) return false;
      const style = loadedStyle;
      if (key === "winter") applyWinterPalette(style, theme);
      if (key === "winter" && (showRelief || showContours)) {
        addWinterTerrainLayers(style, {
          relief: showRelief,
          contours: showContours,
          theme,
          addContours: showContours ? winterContoursModule?.addWinterContours : null,
        });
        if (nextRequestId !== requestId) return;
      }
      nextLayer = maplibreGL({
        // Avoid continuous symbol fades between Leaflet moves. Keep a small
        // buffer for dragging and sync the camera at most 30 times per second.
        ...(key === "winter" ? {
          pixelRatio: 1,
          fadeDuration: 0,
          padding: 0.05,
          updateInterval: Math.ceil(1000 / 30),
        } : {}),
        attributionControl: { customAttribution: styles[key].attribution },
        style,
      });
    } else {
      nextLayer = getRasterLayer(resolvedKey);
    }
    if (!nextLayer) throw new Error(`Neznámý podklad mapy: ${key}`);
    try {
      nextLayer.addTo(map);
    } catch (error) {
      // Leaflet registers events before onAdd. MapLibre cannot run its
      // normal onRemove if WebGL failed before the GL map was created.
      if (map.hasLayer?.(nextLayer)) {
        if (isVectorBaseLayer(key) && !nextLayer.getMaplibreMap?.()) {
          nextLayer.onRemove = () => nextLayer.getContainer?.()?.remove();
        }
        map.removeLayer(nextLayer);
      }
      throw error;
    }
    if (currentLayer) map.removeLayer(currentLayer);
    currentLayer = nextLayer;
    currentLayerKey = resolvedKey;
    appliedBaseKey = key;
    onLayerApplied();
    return true;
  }

  async function setBaseLayer(key, { persist = true } = {}) {
    if (!baseKeys.includes(key)) return;
    const previousKey = activeKey;
    activeKey = key;
    onActiveKeyChange(activeKey, previousKey);
    try {
      const applied = await showBaseLayer(key);
      if (applied && activeKey === key && persist) {
        settingsStore.set(storageKeys.baseLayer, key);
        settingsStore.set(storageKeys.baseLayerExplicit, "1");
      }
    } catch (error) {
      if (activeKey !== key) return;
      const fallbackKey = appliedBaseKey ?? "osm";
      activeKey = fallbackKey;
      onActiveKeyChange(activeKey, previousKey);
      if (!currentLayer) {
        await showBaseLayer("osm");
      }
      throw error;
    }
  }

  function persistWinterOptions() {
    settingsStore.set(storageKeys.winterRelief, winterOptions.relief);
    settingsStore.set(storageKeys.winterContours, winterOptions.contours);
  }

  async function updateWinterOptions(next = {}) {
    const previous = { ...winterOptions };
    const requested = { relief: Boolean(next.relief), contours: Boolean(next.contours) };
    winterOptions = requested;
    persistWinterOptions();
    if (activeKey !== "winter") return;
    try {
      await showBaseLayer("winter");
    } catch (error) {
      if (winterOptions.relief !== requested.relief || winterOptions.contours !== requested.contours) return;
      winterOptions = previous;
      persistWinterOptions();
      throw error;
    }
  }

  return {
    getActiveKey: () => activeKey,
    getCurrentLayer: () => currentLayer,
    getMaplibreMap: () => currentLayer?.getMaplibreMap?.(),
    getWinterOptions: () => ({ ...winterOptions }),
    isVectorBaseLayer,
    setBaseLayer,
    updateWinterOptions,
  };
}
