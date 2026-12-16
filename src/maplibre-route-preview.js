import { routeSegments } from "./route-renderer.js";
import { routeSegmentSnr } from "./route-snr.js";
import { createRouteErasePlan, erasedRouteHops } from "./route-animation.js";

const sourceId = "meshcore-route-preview";

function prepareRoute(route, snrColor) {
  const segments = routeSegments(route.points);
  if (!segments.length) return { paths: [], plan: createRouteErasePlan([]) };
  let paths = segments.map(points => ({ points, color: route.color }));
  if (Number(route.packetType) === 9 && route.snrValues?.length) {
    paths = [];
    for (let i = 1; i < route.points.length; i++) {
      const point = route.points[i];
      if (point.breakBefore) continue;
      const previous = route.points[i - 1];
      const snr = routeSegmentSnr(route, point, i);
      paths.push({
        points: [[previous.lat, previous.lon], [point.lat, point.lon]],
        color: snr == null ? route.color : snrColor(snr),
      });
    }
  }

  return { paths, plan: createRouteErasePlan(paths.map(path => path.points)) };
}

function buildFeatures(route, { paths, plan }, removed) {
  return plan.segments.flatMap(({ points, start, end }, index) => {
    if (removed >= end) return [];
    return [{
      type: "Feature",
      properties: { routeId: route.id, color: paths[index].color },
      geometry: {
        type: "LineString",
        coordinates: points.slice(Math.max(0, removed - start)).map(([lat, lon]) => [lon, lat]),
      },
    }];
  });
}

export function routeFeatures(route, { archive, erase, now, snrColor }) {
  const prepared = prepareRoute(route, snrColor);
  const removed = erase && !archive ? erasedRouteHops(prepared.plan.hops, now - route.shownAt) : 0;
  return buildFeatures(route, prepared, removed);
}

export function createMapLibreRoutePreview({ getMap, snrColor, openRouteDetail }) {
  let activeMap;
  let routesById = new Map();
  let lastFeatures = [];
  const preparedRoutes = new WeakMap();
  let archiveMode;

  function update(routes, { archive = false, erase = false, now = performance.now() } = {}) {
    const gl = getMap();
    if (gl !== activeMap) {
      activeMap = gl;
      lastFeatures = [];
      archiveMode = undefined;
      routesById = new Map();
    }
    const source = gl?.getSource(sourceId);
    if (!source && !gl?.isStyleLoaded()) return false;
    const data = {
      type: "FeatureCollection",
      features: routes.flatMap(route => {
        let entry = preparedRoutes.get(route);
        if (!entry || entry.points !== route.points || entry.snrValues !== route.snrValues || entry.color !== route.color) {
          entry = { ...prepareRoute(route, snrColor), points: route.points, snrValues: route.snrValues, color: route.color };
          preparedRoutes.set(route, entry);
        }
        const removed = erase && !archive ? erasedRouteHops(entry.plan.hops, now - route.shownAt) : 0;
        if (entry.removed !== removed) {
          entry.removed = removed;
          entry.features = buildFeatures(route, entry, removed);
        }
        return entry.features;
      }),
    };
    if (!source) {
      gl.addSource(sourceId, { type: "geojson", data });
      const below = gl.getStyle().layers.find(layer => layer.type === "symbol")?.id;
      gl.addLayer({
        id: sourceId,
        type: "line",
        source: sourceId,
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": ["get", "color"] },
      }, below);
    } else if (data.features.length !== lastFeatures.length
      || data.features.some((feature, index) => feature !== lastFeatures[index])) source.setData(data);
    if (archive !== archiveMode || !source) {
      gl.setPaintProperty(sourceId, "line-width", archive ? 2.5 : 4);
      gl.setPaintProperty(sourceId, "line-opacity", archive ? 0.42 : 1);
      gl.setPaintProperty(sourceId, "line-dasharray", archive ? [1.6, 3.2] : [1.5, 2.5]);
    }
    archiveMode = archive;
    lastFeatures = data.features;
    routesById = new Map(routes.map(route => [route.id, route]));
    return true;
  }

  function click({ latlng }) {
    if (!routesById.size || getMap() !== activeMap || !activeMap?.getLayer(sourceId)) return;
    const { x, y } = activeMap.project([latlng.lng, latlng.lat]);
    const [feature] = activeMap.queryRenderedFeatures([[x - 5, y - 5], [x + 5, y + 5]], { layers: [sourceId] });
    const route = feature && routesById.get(feature.properties.routeId);
    if (!route) return false;
    openRouteDetail(route, latlng);
    return true;
  }

  return { update, click };
}
