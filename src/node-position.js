import { validCoords } from "./node-model.js";

// Our nodes cache is refreshed every 15 minutes. A live advert is newer than
// that snapshot, so a stale API response must not move the marker back.
export const LIVE_POSITION_TTL_MS = 30 * 60 * 1000;

function timestamp(value) {
  const time = Date.parse(value || 0);
  return Number.isFinite(time) ? time : 0;
}

function sameCoords(left, right) {
  return validCoords(left?.lat, left?.lon)
    && validCoords(right?.lat, right?.lon)
    && Math.abs(Number(left.lat) - Number(right.lat)) < 1e-7
    && Math.abs(Number(left.lon) - Number(right.lon)) < 1e-7;
}

export function mergeNodeSnapshot(existing, incoming, { now = Date.now(), liveTtlMs = LIVE_POSITION_TTL_MS } = {}) {
  const merged = { ...existing, ...incoming };
  if (!validCoords(incoming?.lat, incoming?.lon) && validCoords(existing?.lat, existing?.lon)) {
    merged.lat = existing.lat;
    merged.lon = existing.lon;
  }
  const liveAt = Number(existing?.livePositionAt) || 0;
  const liveFresh = liveAt > 0 && now - liveAt < liveTtlMs;
  const incomingMoves = validCoords(existing?.lat, existing?.lon)
    && validCoords(incoming?.lat, incoming?.lon)
    && !sameCoords(existing, incoming);
  if (liveFresh && incomingMoves) {
    merged.lat = existing.lat;
    merged.lon = existing.lon;
  }
  if (liveFresh) {
    merged.livePositionAt = liveAt;
    merged.positionPacketAt = existing?.positionPacketAt || 0;
  } else {
    merged.livePositionAt = 0;
    merged.positionPacketAt = 0;
  }
  for (const field of ["last_seen", "last_heard"]) {
    if (timestamp(existing?.[field]) > timestamp(merged[field])) merged[field] = existing[field];
  }
  return merged;
}

export function applyAdvertPosition(node, {
  lat,
  lon,
  packetAt = 0,
  live = false,
  now = Date.now(),
} = {}) {
  const nextLat = Number(lat);
  const nextLon = Number(lon);
  if (!validCoords(nextLat, nextLon)) return false;
  // A recent snapshot is useful for routes, but not for overriding a known
  // position; only live adverts may move an existing marker.
  if (!live && validCoords(node?.lat, node?.lon)) return false;
  const previousAt = Number(node?.positionPacketAt) || 0;
  const packetTime = Number(packetAt) || 0;
  if (previousAt && packetTime && packetTime < previousAt) return false;
  node.lat = nextLat;
  node.lon = nextLon;
  node.positionPacketAt = packetTime || now;
  if (live) node.livePositionAt = now;
  return true;
}
