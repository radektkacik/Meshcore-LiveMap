export const PLAYBACK_SPEEDS = [1, 2, 4, 8];
export const PLAYBACK_DURATION_MS = 30_000;
export const PLAYBACK_MAX_CHUNKS = 12;

export function playbackRange({ windowMs, customRange = null, now = Date.now() } = {}) {
  const customFrom = Number(customRange?.from);
  const customTo = Number(customRange?.to);
  if (Number.isFinite(customFrom) && Number.isFinite(customTo) && customFrom >= 0 && customTo > customFrom) {
    return { from: Math.floor(customFrom), to: Math.floor(customTo) };
  }
  const duration = Number(windowMs);
  const end = Math.floor(Number(now));
  if (!Number.isFinite(duration) || duration <= 0 || !Number.isFinite(end)) return null;
  return { from: end - Math.floor(duration), to: end };
}

export function buildPlaybackChunks(range, maxChunks = PLAYBACK_MAX_CHUNKS) {
  if (!range || !(range.to > range.from)) return [];
  const total = range.to - range.from;
  const limit = Math.max(1, Math.floor(Number(maxChunks) || PLAYBACK_MAX_CHUNKS));
  const count = Math.max(1, Math.min(limit, Math.ceil(total / 1000)));
  const chunks = [];
  let previous = range.from;
  for (let index = 1; index <= count; index += 1) {
    const boundary = index === count ? range.to : Math.round(range.from + (total * index) / count);
    if (boundary <= previous) continue;
    chunks.push({
      index: chunks.length,
      from: previous,
      to: boundary,
      durationMs: boundary - previous,
    });
    previous = boundary;
  }
  return chunks;
}

export function playbackChunkIndex(chunks, cursor) {
  if (!Array.isArray(chunks) || !chunks.length) return -1;
  const time = Number(cursor);
  if (!Number.isFinite(time) || time <= chunks[0].from) return -1;
  if (time >= chunks.at(-1).to) return chunks.length - 1;
  for (let index = 0; index < chunks.length; index += 1) {
    if (time <= chunks[index].to) return index;
  }
  return chunks.length - 1;
}

export function playbackBoundaries(range, chunks) {
  if (!range || !Array.isArray(chunks) || !chunks.length) return [];
  return [range.from, ...chunks.map((chunk) => chunk.to)];
}

export function playbackAdvance(cursor, deltaMs, { rangeMs, speed, durationMs = PLAYBACK_DURATION_MS } = {}) {
  const current = Number(cursor);
  const delta = Number(deltaMs);
  const span = Number(rangeMs);
  if (!Number.isFinite(current) || !Number.isFinite(delta) || delta <= 0) return Number.isFinite(current) ? current : 0;
  if (!Number.isFinite(span) || span <= 0) return current;
  const speedValue = PLAYBACK_SPEEDS.includes(Number(speed)) ? Number(speed) : 1;
  const baseDuration = Number(durationMs) > 0 ? Number(durationMs) : PLAYBACK_DURATION_MS;
  return current + (delta * span * speedValue) / baseDuration;
}

export function previousComparisonRange(range) {
  if (!range) return null;
  const from = Number(range.from);
  const to = Number(range.to);
  if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from) return null;
  const length = to - from;
  if (from - length < 0) return null;
  return { from: from - length, to: from };
}

export function overviewHours(range) {
  const from = Number(range?.from);
  const to = Number(range?.to);
  if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from) return 0;
  return (to - from) / 3_600_000;
}

export function overviewSummary(data) {
  const packets = data?.packets || {};
  const snr = packets.snr || {};
  const hops = packets.hops || {};
  return {
    total: Number(packets.total) || 0,
    unique: Number(packets.uniqueHashes) || 0,
    observers: Number(packets.observers) || 0,
    snr: Number(snr.samples) > 0 && Number.isFinite(Number(snr.avg)) ? Number(snr.avg) : null,
    hops: Number(hops.samples) > 0 && Number.isFinite(Number(hops.avg)) ? Number(hops.avg) : null,
  };
}

export function metricDeltaPercent(current, previous) {
  if (!Number.isFinite(current) || !Number.isFinite(previous)) return null;
  if (previous === 0) return current === 0 ? 0 : null;
  return Math.round(((current - previous) / previous) * 100);
}
