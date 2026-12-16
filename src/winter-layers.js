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
    layers.push(addContours(style, reliefSource, theme));
  }
  // Keep roads, labels and water above the relief.
  const firstDetail = style.layers.findIndex(layer =>
    layer.type === "line" || layer.type === "symbol" || layer["source-layer"] === "water");
  style.layers.splice(firstDetail < 0 ? style.layers.length : firstDetail, 0, ...layers);
  return true;
}
