export const NORMAL_ROUTE_ANIMATION_FPS = 10;
export const HEAVY_ROUTE_ANIMATION_FPS = 7;
export const HEAVY_ROUTE_COUNT = 120;
const ROUTE_HOLD_MS = 4_000;
const ROUTE_ERASE_MS = 10_000;
export const LIVE_ROUTE_DRAW_MS = ROUTE_HOLD_MS + ROUTE_ERASE_MS;

export function routeAnimationFps(routeCount) {
  const count = Number(routeCount);
  return Number.isFinite(count) && count >= HEAVY_ROUTE_COUNT
    ? HEAVY_ROUTE_ANIMATION_FPS
    : NORMAL_ROUTE_ANIMATION_FPS;
}

export function erasedRouteHops(hops, elapsedMs) {
  if (elapsedMs >= LIVE_ROUTE_DRAW_MS) return hops;
  if (elapsedMs < ROUTE_HOLD_MS || hops <= 1) return 0;
  return 1 + Math.floor((elapsedMs - ROUTE_HOLD_MS) * (hops - 1) / ROUTE_ERASE_MS);
}

export function createRouteErasePlan(paths) {
  let hops = 0;
  const segments = paths.map((path) => {
    const points = path.filter(([lat, lon], index) => {
      const previous = path[index - 1];
      return !previous || previous[0] !== lat || previous[1] !== lon;
    });
    const start = hops;
    hops += Math.max(0, points.length - 1);
    return { points, start, end: hops };
  });
  return { segments, hops };
}

export function routeTrimDashOffset(segment, first, zoom, project) {
  if (segment.dashProjection?.zoom !== zoom) {
    const points = segment.points.map((point) => project(point, zoom));
    const stations = [0];
    for (let i = 1; i < points.length; i += 1) {
      stations.push(stations[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y));
    }
    segment.dashProjection = { zoom, stations };
  }
  return segment.dashProjection.stations[first];
}
