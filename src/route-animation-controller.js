import { erasedRouteHops, LIVE_ROUTE_DRAW_MS, routeAnimationFps, routeDashOffset, routeTrimDashOffset } from "./route-animation.js";

export function createRouteAnimationController({ state, map, routeLayer, routeRenderer, perf }) {
  let animationTimer = null;

  function liveRouteErasureEnabled() {
    return state.animationEnabled && state.routeEraseEnabled;
  }

  function routeAnimationEnabled() {
    return state.animationEnabled
      && map.hasLayer(routeLayer)
      && state.activeRoutes.size > 0
      && !document.hidden;
  }

  function projectRouteDashPoint(point, zoom) {
    return map.project(point, zoom).round();
  }

  function updateRouteErasure(rendered, timestamp) {
    const erasure = rendered.erasure;
    const removedHops = erasedRouteHops(erasure.hops, timestamp - erasure.shownAt);
    const zoom = map.getZoom();
    if (!removedHops || removedHops < erasure.removedHops
      || (removedHops === erasure.removedHops && zoom === erasure.zoom)) return;
    erasure.removedHops = removedHops;
    erasure.zoom = zoom;
    while (erasure.firstVisible < erasure.segments.length
      && removedHops >= erasure.segments[erasure.firstVisible].end) {
      rendered.lines[erasure.firstVisible].setLatLngs([]);
      erasure.firstVisible += 1;
    }
    const segment = erasure.segments[erasure.firstVisible];
    if (segment && removedHops > segment.start) {
      const line = rendered.lines[erasure.firstVisible];
      const firstHop = removedHops - segment.start;
      const dashOffset = routeTrimDashOffset(segment, firstHop, zoom, projectRouteDashPoint) % 16;
      line.options.routeTrimOffset = dashOffset;
      line.setLatLngs(segment.points.slice(firstHop));
      line.getElement?.()?.style.setProperty("--route-trim-offset", `${dashOffset}px`);
    }
  }

  function scheduleAnimation() {
    if (animationTimer != null) return;
    animationTimer = setTimeout(animateRoutes, 1000 / routeAnimationFps(state.activeRoutes.size));
  }

  function animateRoutes() {
    animationTimer = null;
    if (!routeAnimationEnabled()) return;
    const timestamp = performance.now();
    const canvas = state.animationMode !== "svg";
    if (canvas) routeRenderer._dashOffset = routeDashOffset(timestamp);
    for (const [id, rendered] of state.activeRoutes) {
      if (rendered.erasure) {
        if (timestamp - rendered.erasure.shownAt >= LIVE_ROUTE_DRAW_MS) {
          routeLayer.removeLayer(rendered.group);
          state.activeRoutes.delete(id);
          continue;
        }
        updateRouteErasure(rendered, timestamp);
      }
      // Leaflet merges these bounds with pending additions and erasures
      // and paints them once on the next animation frame.
      if (canvas) {
        for (const line of rendered.lines) {
          if (line._pxBounds?.intersects(routeRenderer._bounds)) routeRenderer._requestRedraw(line);
        }
      }
    }
    perf.hit("kresba");
    if (routeAnimationEnabled()) scheduleAnimation();
  }

  function applyLineAnimation(lines, animated) {
    for (const line of lines || []) {
      const element = typeof line.getElement === "function" ? line.getElement() : null;
      if (element) element.style.animation = animated ? "route-dash 1s linear infinite" : "none";
    }
  }

  function updateRouteAnimation() {
    const animated = routeAnimationEnabled();
    if (state.animationMode === "svg") {
      for (const rendered of state.activeRoutes.values()) applyLineAnimation(rendered.lines, animated);
    }
    if (!animated || (state.animationMode === "svg" && !state.routeEraseEnabled)) {
      if (animationTimer != null) clearTimeout(animationTimer);
      animationTimer = null;
      return;
    }
    scheduleAnimation();
  }

  return { liveRouteErasureEnabled, updateRouteErasure, updateRouteAnimation };
}
