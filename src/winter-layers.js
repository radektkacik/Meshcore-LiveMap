const TERRAIN_TILES = ["https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"];
const RELIEF_SOURCE = "meshcore-winter-dem";

function storedFlag(value, fallback) {
  if (value === "true") return true;
  if (value === "false") return false;
  return fallback;
}

export function resolveWinterLayerOptions({
  storedRelief = null,
  storedContours = null,
  params = null,
  defaultEnabled = true,
} = {}) {
  const detail = params?.get?.("winterDetail");
  const forced = detail == null ? null : detail !== "0";
  let relief = forced ?? storedFlag(storedRelief, defaultEnabled);
  let contours = forced ?? storedFlag(storedContours, defaultEnabled);
  if (params?.has?.("winterRelief")) relief = params.get("winterRelief") !== "0";
  if (params?.has?.("winterContours")) contours = params.get("winterContours") !== "0";
  return { relief: Boolean(relief), contours: Boolean(contours) };
}

export function winterLayerStateKey({ relief = false, contours = false } = {}) {
  return `${relief ? "r" : "-"}${contours ? "c" : "-"}`;
}

function contourLabelFont(style) {
  if (!style?.glyphs) return null;
  for (const layer of style.layers || []) {
    if (layer.type !== "symbol") continue;
    const font = layer.layout?.["text-font"];
    if (Array.isArray(font) && font.length && font.every((value) => typeof value === "string")) return font;
  }
  return ["Noto Sans Regular"];
}

export function winterContourLabelLayer(style, {
  theme = "light",
  source = "meshcore-winter-contours",
} = {}) {
  const font = contourLabelFont(style);
  if (!font) return null;
  return {
    id: "meshcore-winter-contour-labels",
    type: "symbol",
    source,
    "source-layer": "contours",
    minzoom: 13,
    filter: ["==", ["get", "level"], 1],
    layout: {
      "symbol-placement": "line",
      "symbol-spacing": 420,
      "text-field": ["concat", ["to-string", ["get", "ele"]], " m"],
      "text-font": font,
      "text-size": ["interpolate", ["linear"], ["zoom"], 13, 10, 15, 12],
      "text-max-angle": 45,
      "text-rotation-alignment": "map",
      "text-pitch-alignment": "map",
      "text-padding": 4,
      "text-allow-overlap": false,
    },
    paint: {
      "text-color": theme === "dark" ? "#b8cbc5" : "#4d5f55",
      "text-halo-color": theme === "dark" ? "rgba(33, 45, 55, 0.9)" : "rgba(244, 247, 247, 0.92)",
      "text-halo-width": 1.5,
    },
  };
}

export function addWinterTerrainLayers(style, {
  relief = false,
  contours = false,
  theme = "light",
  addContours = null,
  reliefSource = RELIEF_SOURCE,
} = {}) {
  if (!style || !style.sources || !style.layers) return false;
  if (!relief && !contours) return false;
  style.sources[reliefSource] = {
    type: "raster-dem",
    tiles: [...TERRAIN_TILES],
    tileSize: 256,
    maxzoom: 15,
    encoding: "terrarium",
  };
  const layers = [];
  if (relief) {
    layers.push({
      id: "meshcore-winter-relief",
      type: "hillshade",
      source: reliefSource,
      minzoom: 9,
      paint: {
        "hillshade-exaggeration": 0.32,
        "hillshade-shadow-color": theme === "dark" ? "#101b27" : "#516778",
        "hillshade-highlight-color": theme === "dark" ? "#92a9ba" : "#ffffff",
      },
    });
  }
  if (contours) {
    if (typeof addContours !== "function") throw new Error("Missing winter contours module");
    const contourLayers = addContours(style, reliefSource, theme);
    layers.push(...(Array.isArray(contourLayers) ? contourLayers : [contourLayers]));
  }
  // Keep roads, labels and water above the relief, but landcover fills below it.
  const belowTerrainSources = new Set(["park", "waterway"]);
  const firstAboveTerrain = style.layers.findIndex((layer) =>
    layer.type === "symbol"
    || (layer.type === "line" && !belowTerrainSources.has(layer["source-layer"])));
  style.layers.splice(firstAboveTerrain < 0 ? style.layers.length : firstAboveTerrain, 0, ...layers);
  return true;
}
