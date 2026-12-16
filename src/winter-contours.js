import contour from "maplibre-contour";
import { addProtocol } from "maplibre-gl";
import { winterContourLabelLayer } from "./winter-layers.js";

const dem = new contour.DemSource({
  id: "meshcore-winter",
  url: "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png",
  encoding: "terrarium",
  maxzoom: 15,
  worker: true,
});
dem.setupMaplibre({ addProtocol });

export function addWinterContours(style, reliefSource, theme) {
  const source = "meshcore-winter-contours";
  style.sources[reliefSource].tiles = [dem.sharedDemProtocolUrl];
  style.sources[source] = {
    type: "vector",
    tiles: [dem.contourProtocolUrl({
      thresholds: { 13: [50, 200], 15: [20, 100] },
      contourLayer: "contours",
      elevationKey: "ele",
      levelKey: "level",
    })],
    minzoom: 13,
    maxzoom: 15,
  };
  const line = {
    id: source,
    type: "line",
    source,
    "source-layer": "contours",
    minzoom: 13,
    paint: {
      "line-color": theme === "dark" ? "#a5bbb6" : "#6e7667",
      "line-opacity": ["match", ["get", "level"], 1, 0.5, 0.25],
      "line-width": ["match", ["get", "level"], 1, 1, 0.5],
    },
  };
  const labels = winterContourLabelLayer(style, { theme, source });
  return labels ? [line, labels] : line;
}
