export const NORMAL_ROUTE_ANIMATION_FPS = 24;
export const HEAVY_ROUTE_ANIMATION_FPS = 15;
export const HEAVY_ROUTE_COUNT = 120;
const MAX_HOP_FLASH_MS = 240;
const LONG_ROUTE_FLASH_MS = 4_800;

export function routeAnimationFps(routeCount) {
  const count = Number(routeCount);
  return Number.isFinite(count) && count >= HEAVY_ROUTE_COUNT
    ? HEAVY_ROUTE_ANIMATION_FPS
    : NORMAL_ROUTE_ANIMATION_FPS;
}

export function routeFlashTiming(points, startedAt) {
  const hopCount = points.length - 1;
  const stepMs = Math.min(MAX_HOP_FLASH_MS, LONG_ROUTE_FLASH_MS / hopCount);
  return { startedAt, stepMs, endsAt: startedAt + stepMs * hopCount };
}

export function routeFlashFrame(points, timing, now) {
  if (now < timing.startedAt || now >= timing.endsAt) return null;
  const step = (now - timing.startedAt) / timing.stepMs;
  const index = Math.floor(step) + 1;
  const from = points[index - 1];
  const to = points[index];
  if (!to || to.breakBefore || (from.lat === to.lat && from.lon === to.lon)) return null;
  const progress = step % 1;
  const pointAt = (fraction) => [
    from.lat + (to.lat - from.lat) * fraction,
    from.lon + (to.lon - from.lon) * fraction,
  ];
  return {
    index,
    locations: [pointAt(Math.max(0, progress - 0.48)), pointAt(progress)],
    opacity: Math.min(1, progress * 10, (1 - progress) * 7),
  };
}
