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

export function routeFadeStops(distance, progress, start, end) {
  const width = distance * 0.3;
  const clearThrough = progress * distance - (1 - progress) * width;
  const opaqueFrom = clearThrough + width;
  const clamp = (value) => Math.max(0, Math.min(1, value));
  const offsets = [0, clamp((clearThrough - start) / (end - start)), clamp((opaqueFrom - start) / (end - start)), 1];
  return offsets.map((offset) => ({
    offset,
    opacity: clamp((start + offset * (end - start) - clearThrough) / width),
  }));
}
