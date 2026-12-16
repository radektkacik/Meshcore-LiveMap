const sourceId = "meshcore-route-preview";

export function createMapLibreRoutePreview({ getMap, getRoutes }) {
  const hidden = new Map();
  let activeMap;
  let previous;

  function restore() {
    for (const [line, opacity] of hidden) line.setStyle({ opacity });
    hidden.clear();
  }

  return function update() {
    const gl = getMap();
    if (gl !== activeMap) {
      restore();
      activeMap = gl;
      previous = undefined;
    }
    const source = gl?.getSource(sourceId);
    if (!source && !gl?.isStyleLoaded()) return;

    const features = [];
    const lines = new Set();
    for (const route of getRoutes()) {
      for (const line of route.lines ?? [route.group]) {
        const points = line.getLatLngs?.();
        if (!points || points.length < 2) continue;
        lines.add(line);
        features.push({
          type: "Feature",
          properties: { color: line.options.color, width: line.options.weight,
            opacity: hidden.get(line) ?? line.options.opacity },
          geometry: { type: "LineString", coordinates: points.map(({ lat, lng }) => [lng, lat]) },
        });
      }
    }

    const data = { type: "FeatureCollection", features };
    const signature = JSON.stringify(data);
    if (!source) {
      gl.addSource(sourceId, { type: "geojson", data });
      const below = gl.getStyle().layers.find(layer => layer.type === "symbol")?.id;
      gl.addLayer({
        id: sourceId,
        type: "line",
        source: sourceId,
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": ["get", "color"],
          "line-width": ["get", "width"],
          "line-opacity": ["get", "opacity"],
        },
      }, below);
    } else if (signature !== previous) {
      source.setData(data);
    }
    previous = signature;
    for (const [line, opacity] of hidden) {
      if (!lines.has(line)) {
        line.setStyle({ opacity });
        hidden.delete(line);
      }
    }
    for (const line of lines) {
      if (!hidden.has(line)) {
        hidden.set(line, line.options.opacity);
        line.setStyle({ opacity: 0 });
      }
    }
  };
}
