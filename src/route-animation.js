import { haversineKm } from "./los.js";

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

export function routeEraseProgress(elapsedMs) {
  return Math.max(0, Math.min(1, (elapsedMs - ROUTE_HOLD_MS) / ROUTE_ERASE_MS));
}

export function createRouteErasePlan(paths) {
  let distance = 0;
  const segments = paths.map((points) => {
    const start = distance;
    const stations = [distance];
    for (let i = 1; i < points.length; i += 1) {
      const [lat, lon] = points[i - 1];
      const [nextLat, nextLon] = points[i];
      distance += haversineKm({ lat, lon }, { lat: nextLat, lon: nextLon });
      stations.push(distance);
    }
    return { points, stations, start, end: distance };
  });
  return { segments, distance };
}

export function remainingRouteSegment(segment, erasedDistance) {
  if (erasedDistance <= segment.start) return segment.points;
  if (erasedDistance >= segment.end) return [];
  const next = segment.stations.findIndex((station) => station > erasedDistance);
  const [lat, lon] = segment.points[next - 1];
  const [nextLat, nextLon] = segment.points[next];
  const from = segment.stations[next - 1];
  const fraction = (erasedDistance - from) / (segment.stations[next] - from);
  return [
    [lat + (nextLat - lat) * fraction, lon + (nextLon - lon) * fraction],
    ...segment.points.slice(next),
  ];
}

export function routeTrimDashOffset(segment, remaining, zoom, project) {
  const first = segment.points.length - remaining.length;
  if (segment.dashProjection?.zoom !== zoom) {
    const points = segment.points.map((point) => project(point, zoom));
    const stations = [0];
    for (let i = 1; i < points.length; i += 1) {
      stations.push(stations[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y));
    }
    segment.dashProjection = { zoom, points, stations };
  }
  const { points, stations } = segment.dashProjection;
  const cut = project(remaining[0], zoom);
  return stations[first] + Math.hypot(cut.x - points[first].x, cut.y - points[first].y);
}
