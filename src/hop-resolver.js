import { resolveRetryDelay } from "./route-utils.js";

const MAX_BATCH = 80;
const MAX_ACTIVE = 2;
const LIVE_WINDOW_MS = 50;
const CACHE_LIMIT = 5_000;
const NULL_TTL_MS = 120_000;

export function createHopResolver({ prefixCache, prefixCacheAt }, getResponse, perf) {
  const counters = perf?.routes?.counters;
  const pending = new Map();
  const liveQueue = new Set();
  const bulkQueue = new Set();
  let active = 0;
  let timer = null;
  let backoffUntil = 0;

  function finish(prefix) {
    pending.get(prefix).resolve();
    pending.delete(prefix);
  }

  function pause(retryAfter) {
    backoffUntil = Math.max(backoffUntil, Date.now() + resolveRetryDelay(retryAfter));
    clearTimeout(timer);
    timer = null;
    // Release waiting packets to use available points. Never replay a stale queue.
    for (const queue of [liveQueue, bulkQueue]) {
      for (const prefix of queue) finish(prefix);
      queue.clear();
    }
  }

  async function send(batch) {
    active++;
    // Freeze attribution at dispatch. Later joins only count as shared.
    const source = counters && pending.get(batch[0]).source;
    const stats = counters && counters[batch.some(prefix => pending.get(prefix).source !== source) ? "mixed" : source];
    if (stats) stats.requests++;
    try {
      perf?.hit("resolver requests");
      const response = await getResponse("/api/resolve-hops?hops=" + encodeURIComponent(batch.join(",")));
      if (!response.ok) {
        if (response.status === 429) {
          perf?.hit("resolver 429");
          if (stats) stats.limited++;
        }
        pause(response.headers.get("Retry-After"));
        void response.body?.cancel().catch(() => {});
        return;
      }
      const data = await response.json();
      for (const prefix of batch) {
        prefixCache.set(prefix, data.resolved?.[prefix] || null);
        prefixCacheAt.set(prefix, Date.now());
        if (prefixCache.size > CACHE_LIMIT) {
          const oldest = prefixCache.keys().next().value;
          prefixCache.delete(oldest);
          prefixCacheAt.delete(oldest);
        }
      }
    } catch {
      pause();
    } finally {
      for (const prefix of batch) finish(prefix);
      active--;
      pump();
    }
  }

  function take(queue, batch) {
    for (const prefix of queue) {
      if (batch.length === MAX_BATCH) break;
      queue.delete(prefix);
      batch.push(prefix);
    }
  }

  function pump() {
    while (active < MAX_ACTIVE && (liveQueue.size || bulkQueue.size)) {
      if (timer !== null && !bulkQueue.size && liveQueue.size < MAX_BATCH) return;
      const batch = [];
      take(liveQueue, batch);
      take(bulkQueue, batch);
      if (!liveQueue.size) {
        clearTimeout(timer);
        timer = null;
      }
      void send(batch);
    }
  }

  return async function resolvePrefixes(prefixes, { live = false, archive = false } = {}) {
    const source = live ? "live" : archive ? "archive" : "other";
    const stats = counters?.[source];
    const now = Date.now();
    const waits = [];
    for (const prefix of new Set(prefixes)) {
      if (stats) stats.prefixes++;
      if (pending.has(prefix)) {
        if (stats) {
          stats.shared++;
          const entry = pending.get(prefix);
          if (entry.source !== source) entry.source = "mixed";
        }
        if (live && bulkQueue.delete(prefix)) liveQueue.add(prefix);
        perf?.hit("resolver shared");
      } else if (prefixCache.has(prefix) && (prefixCache.get(prefix) != null
        || now - (prefixCacheAt.get(prefix) || 0) <= NULL_TTL_MS)) {
        if (stats) stats.cache++;
        perf?.hit("resolver cache");
        continue;
      } else {
        if (now < backoffUntil) {
          if (stats) stats.skipped++;
          continue;
        }
        let resolve;
        const promise = new Promise(done => { resolve = done; });
        pending.set(prefix, { promise, resolve, source });
        (live ? liveQueue : bulkQueue).add(prefix);
      }
      waits.push(pending.get(prefix).promise);
    }
    // A fixed deadline from the first miss prevents continuous traffic postponing a flush.
    if (liveQueue.size && timer === null && active < MAX_ACTIVE) {
      timer = setTimeout(() => {
        timer = null;
        pump();
      }, LIVE_WINDOW_MS);
    }
    pump();
    await Promise.all(waits);
  };
}
