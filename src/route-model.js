import { isRouteVisible, packetPathHashBytes, parsePath } from "./route-utils.js";
import { routeSegmentSnr } from "./route-snr.js";

function parseTimestamp(value) {
  if (value instanceof Date) return value.getTime();
  if (typeof value === "number" && Number.isFinite(value)) {
    return Math.abs(value) < 1e12 ? value * 1000 : value;
  }
  if (typeof value !== "string" || !value.trim()) return NaN;
  const text = value.trim();
  if (/^-?\d+(?:\.\d+)?$/.test(text)) return parseTimestamp(Number(text));
  const normalized = /^\d{4}-\d\d-\d\d[ T]\d\d:\d\d:\d\d(?:\.\d+)?$/.test(text)
    ? `${text.replace(" ", "T")}Z`
    : text;
  return Date.parse(normalized);
}

export function routeTimestamp(packet, fallback = Date.now()) {
  for (const value of [packet.latest, packet.timestamp, packet.first_seen]) {
    const timestamp = parseTimestamp(value);
    if (Number.isFinite(timestamp)) return timestamp;
  }
  const parsedFallback = typeof fallback === "number" ? fallback : parseTimestamp(fallback);
  return Number.isFinite(parsedFallback) ? parsedFallback : Date.now();
}

function newestFirst(a, b) {
  return b.createdAt - a.createdAt || b.sequence - a.sequence;
}

export function mergePacketOccurrences(primary, archived, filters) {
  const byRouteId = new Map();
  for (const route of [...primary, ...archived]) {
    if (!route || !isRouteVisible(route.packetType, route.hashBytes, filters)) continue;
    const previous = byRouteId.get(route.id);
    if (!previous || route.timestamp > previous.timestamp) byRouteId.set(route.id, route);
  }
  return [...byRouteId.values()].sort((a, b) => b.timestamp - a.timestamp);
}

export function archivePacketCandidates(archivePackets, filters, maxPathLength) {
  const packets = [];
  const pendingPrefixes = new Set();
  for (const parent of archivePackets) {
    const observations = parent.observations?.length ? parent.observations : [parent];
    for (const observation of observations) {
      const packet = { ...parent, ...observation };
      const path = parsePath(packet);
      if (!path.length || path.length > maxPathLength) continue;
      const hashBytes = packetPathHashBytes(packet, path);
      if (!isRouteVisible(Number(packet.payload_type), hashBytes, filters)) continue;
      const resolved = Array.isArray(packet.resolved_path) && packet.resolved_path.some(Boolean);
      if (!resolved) {
        for (const prefix of path) pendingPrefixes.add(prefix);
      }
      packets.push({ hashBytes, packet, path, resolved });
    }
  }
  return { packets, pendingPrefixes: [...pendingPrefixes] };
}

function traceObservationScore(route) {
  const points = Array.isArray(route.points) ? route.points.length : 0;
  const snr = Array.isArray(route.snrValues) ? route.snrValues.filter(Number.isFinite).length : 0;
  return snr * 1000 + points;
}

export function groupTraceObservations(routes) {
  const groups = new Map();
  const result = [];
  for (const route of routes) {
    const tag = route.packetType === 9 && route.traceTag != null && route.traceTag !== ""
      ? String(route.traceTag)
      : "";
    if (!tag) {
      result.push(route);
      continue;
    }
    const key = `trace:${tag}`;
    const existing = groups.get(key);
    if (!existing) {
      const grouped = {
        ...route,
        traceObservations: 1,
        traceObserverCount: 1,
        traceRoutes: [route],
      };
      groups.set(key, grouped);
      result.push(grouped);
      continue;
    }
    existing.traceObservations += 1;
    existing.traceRoutes.push(route);
    const observers = new Set(existing.traceRoutes.map((item) => item.observerId || item.id));
    existing.traceObserverCount = observers.size;
    if (traceObservationScore(route) > traceObservationScore(existing)
      || (traceObservationScore(route) === traceObservationScore(existing)
        && route.timestamp > existing.timestamp)) {
      const observations = existing.traceObservations;
      const observerCount = existing.traceObserverCount;
      const traceRoutes = existing.traceRoutes;
      Object.assign(existing, route, {
        traceObservations: observations,
        traceObserverCount: observerCount,
        traceRoutes,
      });
    }
  }
  return result;
}

export function routeDetailSteps({ points, missingHops = [] }) {
  const steps = [];
  let nextMissing = 0;
  for (const [index, point] of points.entries()) {
    const pathIndex = point.endpoint === "observer" ? Infinity : point.pathIndex;
    const firstMissing = nextMissing;
    while (nextMissing < missingHops.length && pathIndex != null && missingHops[nextMissing].pathIndex < pathIndex) {
      steps.push({ missing: missingHops[nextMissing++] });
    }
    if (point.breakBefore && firstMissing === nextMissing) steps.push({ gap: true });
    steps.push({ point, index });
  }
  for (const missing of missingHops.slice(nextMissing)) steps.push({ missing });
  return steps;
}

export function summarizeArchiveLinks(routes, nodeKey) {
  const links = new Map();
  for (const group of routes) {
    for (const route of group.traceRoutes ?? [group]) {
      const observed = new Set();
      for (let index = 1; index < route.points.length; index += 1) {
        const from = route.points[index - 1];
        const to = route.points[index];
        if (to.breakBefore || (from.lat === to.lat && from.lon === to.lon)) continue;
        const fromKey = from.publicKey?.toUpperCase();
        const toKey = to.publicKey?.toUpperCase();
        if (!fromKey || !toKey || fromKey === toKey || (fromKey !== nodeKey && toKey !== nodeKey)) continue;
        const trace = Number(route.packetType) === 9;
        const snr = trace && Number.isInteger(to.pathIndex) ? routeSegmentSnr(route, to) : null;
        if (trace && snr == null) continue;

        const key = fromKey === nodeKey ? toKey : fromKey;
        let link = links.get(key);
        if (!link) {
          link = {
            id: `link:${nodeKey}:${key}`,
            from: fromKey === nodeKey ? from : to,
            to: fromKey === nodeKey ? to : from,
            count: 0,
            lastAt: route.timestamp,
            measurement: null,
          };
          links.set(key, link);
        }
        if (!observed.has(key)) {
          link.count += 1;
          observed.add(key);
        }
        link.lastAt = Math.max(link.lastAt, route.timestamp);
        if (snr != null && (!link.measurement || route.timestamp >= link.measurement.at)) {
          link.measurement = { at: route.timestamp, from, to, snr };
        }
      }
    }
  }
  return [...links.values()].sort((a, b) => b.count - a.count || b.lastAt - a.lastAt);
}

export class RouteStore {
  constructor({ retentionMs, feedLimit, capacity = Number.POSITIVE_INFINITY }) {
    this.retentionMs = retentionMs;
    this.feedLimit = feedLimit;
    this.capacity = capacity;
    this.liveByVersion = new Map();
    this.history = [];
    this.sequence = 0;
  }

  addLive(route) {
    if (this.liveByVersion.has(route.versionId)) return false;
    this.liveByVersion.set(route.versionId, { ...route, sequence: this.sequence++ });
    while (this.liveByVersion.size > this.capacity) {
      this.liveByVersion.delete(this.liveByVersion.keys().next().value);
    }
    return true;
  }

  addHistory(route) {
    this.history.push({ ...route, sequence: this.sequence++ });
  }

  prune(now = Date.now()) {
    const cutoff = now - this.retentionMs;
    const removed = [];
    for (const [versionId, route] of this.liveByVersion) {
      if (route.createdAt <= cutoff) {
        this.liveByVersion.delete(versionId);
        removed.push(versionId);
      }
    }
    return removed;
  }

  visibleLive(filters, now = Date.now()) {
    const cutoff = now - this.retentionMs;
    const byRouteId = new Map();
    for (const route of this.liveByVersion.values()) {
      if (route.createdAt <= cutoff || !isRouteVisible(route.packetType, route.hashBytes, filters)) continue;
      const previous = byRouteId.get(route.id);
      if (!previous || newestFirst(route, previous) < 0) byRouteId.set(route.id, route);
    }
    return groupTraceObservations([...byRouteId.values()].sort(newestFirst));
  }

  visibleFeed(filters, now = Date.now()) {
    const cutoff = now - this.retentionMs;
    return groupTraceObservations([...this.liveByVersion.values()]
      .filter((route) => route.createdAt > cutoff && isRouteVisible(route.packetType, route.hashBytes, filters))
      .sort(newestFirst)).slice(0, this.feedLimit);
  }

  packetOccurrences(packetHash, filters, now = Date.now()) {
    const hash = String(packetHash || "").toUpperCase();
    if (!hash) return [];
    const cutoff = now - this.retentionMs;
    const byRouteId = new Map();
    const add = (route, checkAge) => {
      if (!route) return;
      const routeHash = String(route.packetHash || String(route.id || "").split(":")[0]).toUpperCase();
      if (routeHash !== hash) return;
      if (checkAge && route.createdAt <= cutoff) return;
      if (!isRouteVisible(route.packetType, route.hashBytes, filters)) return;
      const previous = byRouteId.get(route.id);
      if (!previous || newestFirst(route, previous) < 0) byRouteId.set(route.id, route);
    };
    for (const route of this.history) add(route, false);
    for (const route of this.liveByVersion.values()) add(route, true);
    return [...byRouteId.values()].sort(newestFirst);
  }

  lastRoutesByNode(filters) {
    const result = new Map();
    const routes = groupTraceObservations([...this.history, ...this.liveByVersion.values()])
      .filter((route) => isRouteVisible(route.packetType, route.hashBytes, filters))
      .sort(newestFirst);
    for (const route of routes) {
      route.points.forEach((point, index) => {
        const key = point.publicKey?.toUpperCase();
        if (key && !result.has(key)) result.set(key, { ...route, position: index + 1 });
      });
    }
    return result;
  }
}

export function buildNeighborIndex(routes) {
  const index = new Map();
  const add = (from, toKey, toName, at) => {
    let neighbors = index.get(from);
    if (!neighbors) {
      neighbors = new Map();
      index.set(from, neighbors);
    }
    const entry = neighbors.get(toKey) || { count: 0, lastAt: 0, name: toName };
    entry.count += 1;
    if (toName) entry.name = toName;
    if (Number.isFinite(at)) entry.lastAt = Math.max(entry.lastAt, at);
    neighbors.set(toKey, entry);
  };

  const seen = new Set();
  for (const route of routes) {
    const routeKey = route?.versionId || route?.id;
    if (routeKey) {
      if (seen.has(routeKey)) continue;
      seen.add(routeKey);
    }
    const points = route?.points || [];
    for (let index2 = 0; index2 < points.length - 1; index2 += 1) {
      const from = points[index2].publicKey?.toUpperCase();
      const to = points[index2 + 1].publicKey?.toUpperCase();
      if (!from || !to || from === to) continue;
      add(from, to, points[index2 + 1].name, route.timestamp);
      add(to, from, points[index2].name, route.timestamp);
    }
  }
  return index;
}

export class RouteVersionState {
  constructor(limit = 10_000) {
    this.limit = limit;
    this.seen = new Set();
    this.inFlight = new Map();
  }

  run(versionId, task) {
    if (this.seen.has(versionId)) return Promise.resolve({ status: "seen" });
    const current = this.inFlight.get(versionId);
    if (current) return current;

    const operation = Promise.resolve()
      .then(task)
      .then((value) => {
        if (value !== false) {
          this.seen.add(versionId);
          while (this.seen.size > this.limit) this.seen.delete(this.seen.values().next().value);
        }
        return { status: value === false ? "skipped" : "processed", value };
      })
      .finally(() => this.inFlight.delete(versionId));
    this.inFlight.set(versionId, operation);
    return operation;
  }

  forget(versionId) {
    this.seen.delete(versionId);
  }
}
