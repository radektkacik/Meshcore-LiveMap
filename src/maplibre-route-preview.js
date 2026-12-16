import { routeSegments } from "./route-renderer.js";
import { routeSegmentSnr } from "./route-snr.js";
import {
  createRouteErasePlan,
  erasedRouteHops,
  routeAnimationFps,
  routeDashOffset,
} from "./route-animation.js";
import {
  buildRouteLineMesh,
  createRouteDashLayer,
  mercatorPoint,
  routeLineStyle,
} from "./maplibre-route-layer.js";

const sourceId = "meshcore-route-preview";
const dashLayerId = "meshcore-route-preview-dash";
const emptyMesh = { vertices: new Float32Array(0), vertexCount: 0 };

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

function routeOrigin(points, count) {
  if (count <= 0) return 0;
  let previous = mercatorPoint(points[0][0], points[0][1]);
  let distance = 0;
  for (let i = 1; i <= count; i += 1) {
    const current = mercatorPoint(points[i][0], points[i][1]);
    distance += Math.hypot(current[0] - previous[0], current[1] - previous[1]);
    previous = current;
  }
  return distance;
}

function buildFeatures(route, { paths, plan }, removed) {
  return plan.segments.flatMap(({ points, start, end }, index) => {
    if (removed >= end) return [];
    const first = Math.max(0, removed - start);
    return [{
      type: "Feature",
      properties: {
        routeId: route.id,
        color: paths[index].color,
        origin: routeOrigin(points, first),
      },
      geometry: {
        type: "LineString",
        coordinates: points.slice(first).map(([lat, lon]) => [lon, lat]),
      },
    }];
  });
}

export function routeFeatures(route, { archive, erase, now, snrColor }) {
  const prepared = prepareRoute(route, snrColor);
  const removed = erase && !archive ? erasedRouteHops(prepared.plan.hops, now - route.shownAt) : 0;
  return buildFeatures(route, prepared, removed);
}

function documentHidden() {
  return typeof document !== "undefined" && document.visibilityState === "hidden";
}

export function createMapLibreRoutePreview({ getMap, snrColor, openRouteDetail }) {
  const viewState = {
    mesh: emptyMesh,
    style: routeLineStyle(false),
    offsetCss: 0,
  };
  let activeMap;
  let customLayer = null;
  let customLayerAdded = false;
  let builtInOpacity;
  let routesById = new Map();
  let lastFeatures = [];
  const preparedRoutes = new WeakMap();
  let archiveMode;
  let animationFrame = null;
  let lastAnimationTick = 0;
  let animationRequested = false;
  let routeCount = 0;

  function shouldAnimate() {
    return animationRequested
      && routeCount > 0
      && Boolean(activeMap)
      && viewState.mesh.vertexCount > 0
      && Boolean(customLayer?.ready)
      && !customLayer.failed
      && !documentHidden()
      && typeof requestAnimationFrame === "function";
  }

  function animateFrame(timestamp) {
    animationFrame = null;
    if (!shouldAnimate()) return;
    const interval = 1000 / routeAnimationFps(routeCount);
    if (!lastAnimationTick || timestamp - lastAnimationTick >= interval) {
      lastAnimationTick = timestamp;
      viewState.offsetCss = routeDashOffset(timestamp);
      activeMap.triggerRepaint?.();
    }
    if (shouldAnimate()) animationFrame = requestAnimationFrame(animateFrame);
  }

  function syncAnimation() {
    if (shouldAnimate()) {
      if (animationFrame == null) {
        lastAnimationTick = 0;
        animationFrame = requestAnimationFrame(animateFrame);
      }
    } else if (animationFrame != null) {
      if (typeof cancelAnimationFrame === "function") cancelAnimationFrame(animationFrame);
      animationFrame = null;
      lastAnimationTick = 0;
    }
  }

  if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
    document.addEventListener("visibilitychange", () => {
      syncAnimation();
      if (!documentHidden()) activeMap?.triggerRepaint?.();
    });
  }

  function resetMap(gl) {
    if (animationFrame != null && typeof cancelAnimationFrame === "function") {
      cancelAnimationFrame(animationFrame);
    }
    animationFrame = null;
    lastAnimationTick = 0;
    activeMap = gl;
    lastFeatures = [];
    archiveMode = undefined;
    routesById = new Map();
    customLayer = null;
    customLayerAdded = false;
    builtInOpacity = undefined;
    viewState.mesh = emptyMesh;
    viewState.offsetCss = 0;
  }

  function update(routes, { archive = false, erase = false, animate = false, now = performance.now() } = {}) {
    const gl = getMap();
    if (gl !== activeMap) resetMap(gl);
    animationRequested = Boolean(animate) && !archive;
    routeCount = routes.length;
    if (!gl) {
      syncAnimation();
      return false;
    }
    const source = gl.getSource(sourceId);
    if (!source && !gl.isStyleLoaded?.()) {
      syncAnimation();
      return false;
    }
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
    let changed = false;
    let newSource = !source;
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
      customLayer = createRouteDashLayer(viewState, dashLayerId);
      try {
        gl.addLayer(customLayer, below);
        customLayerAdded = true;
      } catch (error) {
        customLayer.failed = true;
        customLayerAdded = false;
        console.warn("MapLibre route layer se nepodařilo přidat", error);
      }
      changed = true;
    } else if (data.features.length !== lastFeatures.length
      || data.features.some((feature, index) => feature !== lastFeatures[index])) {
      source.setData(data);
      changed = true;
    }
    if (archive !== archiveMode || newSource) {
      gl.setPaintProperty(sourceId, "line-width", archive ? 2.5 : 4);
      gl.setPaintProperty(sourceId, "line-dasharray", archive ? [1.6, 3.2] : [1.5, 2.5]);
      viewState.style = routeLineStyle(archive);
      archiveMode = archive;
      changed = true;
    }
    const customRendering = Boolean(customLayer?.ready && !customLayer.failed && customLayerAdded);
    const visibleOpacity = customRendering ? 0 : (archive ? 0.42 : 1);
    if (builtInOpacity !== visibleOpacity) {
      gl.setPaintProperty(sourceId, "line-opacity", visibleOpacity);
      builtInOpacity = visibleOpacity;
      changed = true;
    }
    if (newSource || changed) {
      viewState.mesh = buildRouteLineMesh(data.features);
      gl.triggerRepaint?.();
    }
    lastFeatures = data.features;
    routesById = new Map(routes.map(route => [route.id, route]));
    syncAnimation();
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
