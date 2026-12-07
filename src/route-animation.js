import { haversineKm } from "./los.js";

export const NORMAL_ROUTE_ANIMATION_FPS = 30;
export const HEAVY_ROUTE_ANIMATION_FPS = 15;
export const HEAVY_ROUTE_COUNT = 120;
const LASER_TAIL_MS = 620;
const LASER_TRAVEL_SCALE = 1.4;
const LASER_FADE_MS = 800;
const LASER_GAP_MS = 160;
const ROUTE_REPEAT_MS = 2_500;
const PACKET_REPEAT_MS = 8_000;

export function routeAnimationFps(routeCount) {
  const count = Number(routeCount);
  return Number.isFinite(count) && count >= HEAVY_ROUTE_COUNT
    ? HEAVY_ROUTE_ANIMATION_FPS
    : NORMAL_ROUTE_ANIMATION_FPS;
}

function laserRun(points, startedAt) {
  const distances = [0];
  for (let i = 1; i < points.length; i += 1) {
    distances.push(distances.at(-1) + haversineKm(points[i - 1], points[i]));
  }
  const length = distances.at(-1);
  const travelMs = Math.min(3_600, Math.max(380, length * 6)) * LASER_TRAVEL_SCALE;
  return { points, distances, length, startedAt, travelMs, endsAt: startedAt + travelMs + LASER_FADE_MS };
}

export function createRouteLaserPlanner() {
  const repeatUntil = new Map();
  const coordinates = ({ lat, lon }) => `${lat},${lon}`;
  return (route, now) => {
    for (const [key, until] of repeatUntil) {
      if (until <= now) repeatUntil.delete(key);
    }
    const points = route.points;
    const hops = points.filter(({ endpoint }) => endpoint !== "observer");
    const path = hops.some((point, index) => index > 0 && !point.breakBefore && coordinates(point) !== coordinates(hops[index - 1]))
      ? hops : points;
    const routeKey = JSON.stringify(path.map((point) => [coordinates(point), Boolean(point.breakBefore)]));
    if (repeatUntil.has(routeKey)) return null;

    const connectedRuns = [];
    const packetLinks = new Set();
    let connected = [];
    for (let i = 1; i < points.length; i += 1) {
      const from = points[i - 1];
      const to = points[i];
      const start = coordinates(from);
      const end = coordinates(to);
      const linkKey = `${route.packetHash}:${start}>${end}`;
      if (to.breakBefore || repeatUntil.has(linkKey)) {
        if (connected.length) connectedRuns.push(connected);
        connected = [];
      } else if (start !== end) {
        if (!connected.length) connected.push(from);
        connected.push(to);
        packetLinks.add(linkKey);
      }
    }
    if (connected.length) connectedRuns.push(connected);
    if (!connectedRuns.length) return null;
    let startedAt = now;
    const runs = connectedRuns.map((runPoints) => {
      const run = laserRun(runPoints, startedAt);
      startedAt = run.endsAt + LASER_GAP_MS;
      return run;
    });
    const endsAt = runs.at(-1).endsAt;
    repeatUntil.set(routeKey, endsAt + ROUTE_REPEAT_MS);
    for (const linkKey of packetLinks) repeatUntil.set(linkKey, endsAt + PACKET_REPEAT_MS);
    return { runs, endsAt };
  };
}

function pointAtDistance(run, distance, index) {
  const from = run.points[index - 1];
  const to = run.points[index];
  const ratio = (distance - run.distances[index - 1]) / (run.distances[index] - run.distances[index - 1]);
  return [from.lat + (to.lat - from.lat) * ratio, from.lon + (to.lon - from.lon) * ratio];
}

export function routeLaserFrame(plan, now) {
  const run = plan.runs.find(({ startedAt, endsAt }) => now >= startedAt && now < endsAt);
  if (!run) return null;
  const time = now - run.startedAt;
  const fade = Math.max(0, (time - run.travelMs) / LASER_FADE_MS);
  const headDistance = run.length * Math.min(1, time / run.travelMs);
  const tailLength = run.length * Math.min(0.65, LASER_TAIL_MS * LASER_TRAVEL_SCALE / run.travelMs) * (1 - fade);
  const tailDistance = Math.max(0, headDistance - tailLength);
  const head = run.distances.findIndex((distance, index) => index > 0 && distance >= headDistance);
  const tail = run.distances.findIndex((distance, index) => index > 0 && distance > tailDistance);
  if (head < 0 || tail < 0) return null;
  const locations = [
    pointAtDistance(run, tailDistance, tail),
    ...run.points.slice(tail, head).map(({ lat, lon }) => [lat, lon]),
    pointAtDistance(run, headDistance, head),
  ];
  return { locations, opacity: Math.min(1, time / 65) * (1 - fade) };
}
