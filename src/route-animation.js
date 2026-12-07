import { haversineKm } from "./los.js";

export const NORMAL_ROUTE_ANIMATION_FPS = 30;
export const HEAVY_ROUTE_ANIMATION_FPS = 15;
export const HEAVY_ROUTE_COUNT = 120;
const LASER_FADE_MS = 210;
const LASER_GAP_MS = 160;
const PACKET_QUIET_MS = 900;
const PACKET_MAX_WAIT_MS = 2_500;
const PACKET_REPLAY_MS = 60_000;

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
  const travelMs = Math.min(3_600, Math.max(380, length * 6));
  return { points, distances, length, startedAt, travelMs, endsAt: startedAt + travelMs + LASER_FADE_MS };
}

function connectedRuns(points) {
  const runs = [];
  let connected = [];
  for (let i = 1; i < points.length; i += 1) {
    const from = points[i - 1];
    const to = points[i];
    if (to.breakBefore) {
      if (connected.length) runs.push(connected);
      connected = [];
    } else if (from.lat !== to.lat || from.lon !== to.lon) {
      if (!connected.length) connected.push(from);
      connected.push(to);
    }
  }
  if (connected.length) runs.push(connected);
  return runs;
}

export function planRouteLaser(points, now) {
  let startedAt = now;
  const runs = connectedRuns(points).map((runPoints) => {
    const run = laserRun(runPoints, startedAt);
    startedAt = run.endsAt + LASER_GAP_MS;
    return run;
  });
  return runs.length ? { runs, endsAt: runs.at(-1).endsAt } : null;
}

function laserRouteScore(route) {
  const lengths = connectedRuns(route.points).map((run) => run.length - 1);
  return [
    lengths.reduce((total, length) => total + length, 0),
    Math.max(0, ...lengths),
    -(route.missingHops?.length ?? 0),
  ];
}

export function createPacketLaserBuffer(onReady, {
  now = () => performance.now(),
  setTimer = setTimeout,
  clearTimer = clearTimeout,
} = {}) {
  const pending = new Map();
  const playedUntil = new Map();

  function schedule(group) {
    clearTimer(group.timer);
    const readyAt = group.resolving ? group.deadline : Math.min(group.deadline, group.lastAt + PACKET_QUIET_MS);
    group.timer = setTimer(() => {
      if (pending.get(group.hash) !== group) return;
      pending.delete(group.hash);
      if (group.best) {
        const time = now();
        playedUntil.set(group.hash, time + PACKET_REPLAY_MS);
        onReady(group.best, time);
      }
    }, Math.max(0, readyAt - now()));
  }

  return {
    observe(packetHash) {
      const time = now();
      const hash = String(packetHash ?? "").toUpperCase();
      for (const [key, until] of playedUntil) {
        if (until > time) break;
        playedUntil.delete(key);
      }
      if (!hash || playedUntil.has(hash)) return null;
      const group = pending.get(hash) ?? { hash, deadline: time + PACKET_MAX_WAIT_MS, resolving: 0 };
      pending.set(hash, group);
      group.lastAt = time;
      group.resolving += 1;
      schedule(group);
      return (route) => {
        if (pending.get(hash) !== group) return;
        group.resolving -= 1;
        if (route) {
          const score = laserRouteScore(route);
          const difference = group.score ? score.findIndex((value, index) => value !== group.score[index]) : -1;
          if (score[0] > 0 && (!group.best || (difference >= 0 && score[difference] > group.score[difference]))) {
            group.best = route;
            group.score = score;
          }
        }
        schedule(group);
      };
    },
    clear() {
      for (const group of pending.values()) clearTimer(group.timer);
      pending.clear();
    },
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
  const tailLength = run.length * Math.min(0.65, 310 / run.travelMs) * (1 - fade);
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
