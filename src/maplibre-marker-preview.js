import { OBSERVER_STROKE_COLOR } from "./observer-colors.js";

const EARTH_RADIUS_M = 6371008.8;

export const markerPreviewIds = {
  nodeSource: "meshcore-node-preview",
  observerSource: "meshcore-observer-preview",
  nodeClusterLayer: "meshcore-node-preview-clusters",
  nodeClusterCount: "meshcore-node-preview-cluster-count",
  nodeLayer: "meshcore-node-preview-layer",
  observerFill: "meshcore-observer-preview-fill",
  observerLine: "meshcore-observer-preview-line",
  observerPoint: "meshcore-observer-preview-point",
};

const emptyCollection = { type: "FeatureCollection", features: [] };

function destinationPoint(lat, lon, bearing, distance) {
  const phi1 = lat * Math.PI / 180;
  const lambda1 = lon * Math.PI / 180;
  const delta = distance / EARTH_RADIUS_M;
  const theta = bearing * Math.PI / 180;
  const phi2 = Math.asin(
    Math.max(-1, Math.min(1,
      Math.sin(phi1) * Math.cos(delta)
      + Math.cos(phi1) * Math.sin(delta) * Math.cos(theta))),
  );
  const lambda2 = lambda1 + Math.atan2(
    Math.sin(theta) * Math.sin(delta) * Math.cos(phi1),
    Math.cos(delta) - Math.sin(phi1) * Math.sin(phi2),
  );
  return [
    ((lambda2 * 180 / Math.PI + 540) % 360) - 180,
    phi2 * 180 / Math.PI,
  ];
}

export function observerApproxPolygon(lat, lon, { radiusMeters = 25_000, segments = 48 } = {}) {
  const ring = [];
  for (let index = 0; index < segments; index += 1) {
    ring.push(destinationPoint(lat, lon, index * 360 / segments, radiusMeters));
  }
  ring.push([...ring[0]]);
  return {
    type: "Feature",
    properties: {
      approximate: true,
      fillColor: OBSERVER_STROKE_COLOR,
      strokeColor: OBSERVER_STROKE_COLOR,
      radius: 0,
      strokeWidth: 0,
    },
    geometry: {
      type: "Polygon",
      coordinates: [ring],
    },
  };
}

function clusterFont(gl) {
  const style = gl.getStyle?.();
  if (!style?.glyphs) return null;
  for (const layer of style.layers || []) {
    if (layer.type !== "symbol") continue;
    const font = layer.layout?.["text-font"];
    if (Array.isArray(font) && font.length && font.every((value) => typeof value === "string")) return font;
  }
  return ["Noto Sans Regular"];
}

function markerLayers(font) {
  const layers = [
    {
      id: markerPreviewIds.observerFill,
      type: "fill",
      source: markerPreviewIds.observerSource,
      paint: {
        "fill-color": OBSERVER_STROKE_COLOR,
        "fill-opacity": 0.07,
      },
    },
    {
      id: markerPreviewIds.observerLine,
      type: "line",
      source: markerPreviewIds.observerSource,
      layout: { "line-join": "round" },
      paint: {
        "line-color": OBSERVER_STROKE_COLOR,
        "line-width": 1,
        "line-opacity": 0.5,
        "line-dasharray": [4, 7],
      },
    },
    {
      id: markerPreviewIds.nodeClusterLayer,
      type: "circle",
      source: markerPreviewIds.nodeSource,
      filter: ["has", "point_count"],
      paint: {
        "circle-color": "#2b6f8f",
        "circle-opacity": 0.92,
        "circle-radius": [
          "step", ["get", "point_count"],
          10,
          3, 13,
          10, 17,
          30, 22,
          100, 27,
        ],
        "circle-stroke-color": "#ffffff",
        "circle-stroke-width": 2,
        "circle-stroke-opacity": 1,
      },
    },
    {
      id: markerPreviewIds.nodeLayer,
      type: "circle",
      source: markerPreviewIds.nodeSource,
      filter: ["!", ["has", "point_count"]],
      paint: {
        "circle-radius": ["get", "radius"],
        "circle-color": ["get", "fillColor"],
        "circle-opacity": 1,
        "circle-stroke-color": ["get", "strokeColor"],
        "circle-stroke-width": ["get", "strokeWidth"],
        "circle-stroke-opacity": 1,
      },
    },
    {
      id: markerPreviewIds.observerPoint,
      type: "circle",
      source: markerPreviewIds.observerSource,
      paint: {
        "circle-radius": ["get", "radius"],
        "circle-color": ["get", "fillColor"],
        "circle-opacity": 0.95,
        "circle-stroke-color": ["get", "strokeColor"],
        "circle-stroke-width": ["get", "strokeWidth"],
        "circle-stroke-opacity": 1,
      },
    },
  ];
  if (font) {
    layers.push({
      id: markerPreviewIds.nodeClusterCount,
      type: "symbol",
      source: markerPreviewIds.nodeSource,
      filter: ["has", "point_count"],
      layout: {
        "text-field": ["to-string", ["get", "point_count"]],
        "text-font": font,
        "text-size": 11,
        "text-allow-overlap": true,
        "text-ignore-placement": true,
      },
      paint: {
        "text-color": "#ffffff",
        "text-halo-color": "rgba(15, 35, 45, 0.35)",
        "text-halo-width": 1,
      },
    });
  }
  return layers;
}

export function createMapLibreMarkerPreview({ getMap, onClusterZoom }) {
  let activeMap;
  let lastNodes;
  let lastObservers;
  let payload = null;

  function resetMap(gl) {
    activeMap = gl;
    lastNodes = undefined;
    lastObservers = undefined;
  }

  function apply() {
    const gl = getMap();
    if (gl !== activeMap) resetMap(gl);
    if (!payload?.enabled || !gl) return false;
    if (typeof gl.isStyleLoaded === "function" && !gl.isStyleLoaded()) return false;
    let changed = false;
    const nodeSource = gl.getSource?.(markerPreviewIds.nodeSource);
    const observerSource = gl.getSource?.(markerPreviewIds.observerSource);
    if (!nodeSource) {
      gl.addSource(markerPreviewIds.nodeSource, {
        type: "geojson",
        data: payload.nodes,
        cluster: true,
        clusterRadius: 42,
        clusterMaxZoom: 12,
      });
      lastNodes = payload.nodes;
      changed = true;
    } else if (lastNodes !== payload.nodes) {
      nodeSource.setData(payload.nodes);
      lastNodes = payload.nodes;
      changed = true;
    }
    if (!observerSource) {
      gl.addSource(markerPreviewIds.observerSource, { type: "geojson", data: payload.observers });
      lastObservers = payload.observers;
      changed = true;
    } else if (lastObservers !== payload.observers) {
      observerSource.setData(payload.observers);
      lastObservers = payload.observers;
      changed = true;
    }
    for (const layer of markerLayers(clusterFont(gl))) {
      if (gl.getLayer?.(layer.id)) continue;
      gl.addLayer(layer);
      changed = true;
    }
    if (changed) gl.triggerRepaint?.();
    return true;
  }

  function update(next) {
    payload = {
      enabled: Boolean(next?.enabled),
      nodes: next?.nodes || emptyCollection,
      observers: next?.observers || emptyCollection,
    };
    return apply();
  }

  function refresh() {
    return apply();
  }

  function clusterClick({ latlng }) {
    const gl = getMap();
    if (!gl || gl !== activeMap || !payload?.enabled
      || !gl.getLayer?.(markerPreviewIds.nodeClusterLayer)) return false;
    const { x, y } = gl.project([latlng.lng, latlng.lat]);
    const [feature] = gl.queryRenderedFeatures?.(
      [[x - 12, y - 12], [x + 12, y + 12]],
      { layers: [markerPreviewIds.nodeClusterLayer] },
    ) || [];
    const clusterId = feature?.properties?.cluster_id;
    if (clusterId == null) return false;
    const source = gl.getSource?.(markerPreviewIds.nodeSource);
    if (!source?.getClusterExpansionZoom) return false;
    void source.getClusterExpansionZoom(clusterId).then((zoom) => {
      if (Number.isFinite(zoom)) onClusterZoom?.({ lat: latlng.lat, lon: latlng.lng, zoom });
    }).catch(() => {});
    return true;
  }

  return { update, refresh, clusterClick };
}
