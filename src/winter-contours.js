import contour from "maplibre-contour";
import { addProtocol } from "maplibre-gl";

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
      thresholds: { 11: [100, 500], 13: [50, 200], 15: [20, 100] },
      contourLayer: "contours",
      levelKey: "level",
    })],
    minzoom: 11,
    maxzoom: 15,
  };
  return {
    id: source,
    type: "line",
    source,
    "source-layer": "contours",
    minzoom: 11,
    paint: {
      "line-color": theme === "dark" ? "#a5bbb6" : "#6e7667",
      "line-opacity": ["match", ["get", "level"], 1, 0.5, 0.25],
      "line-width": ["match", ["get", "level"], 1, 1, 0.5],
    },
  };
}
