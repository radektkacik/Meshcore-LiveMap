import { createResolverDiagnostics } from "./resolver-diagnostics.mjs";
import { statsFailure } from "./stats-refresh.mjs";
import { statsDiagnostics, startTiming } from "./stats-diagnostics.mjs";

export function createUpstreamHandler(runtime) {
  const {
    nodesResponse, collectNodeMetrics, nodesCacheFresh, nodesSoftTtlMs, refreshStatsCache,
    resolveCacheGet, resolveCacheSet, sendJson, sendStatsCache, sendStatsFallback,
    statsCacheFresh, statsSoftTtlMs, statsTimeoutMs, storeNodesCache, upstream,
    upstreamTimeoutMs,
  } = runtime;

  function sendNodes(response, prepared, stale = false, startedAt) {
    if (response.destroyed) return;
    if (!prepared) {
      sendJson(response, 503, { error: "Nodes are not ready" }, { "Retry-After": "5" });
      return;
    }
    response.writeHead(200, {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Length": prepared.body.length,
      ...(startedAt != null ? { "Server-Timing": `nodes;dur=${(performance.now() - startedAt).toFixed(2)}` } : {}),
      "Cache-Control": "no-store",
      ...(stale || prepared.stale ? { "X-Data-Stale": "1" } : {}),
    });
    response.end(prepared.body);
  }

  const hopCache = new Map();
  const HOP_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
  const HOP_NEGATIVE_CACHE_TTL_MS = 60_000;
  const HOP_CACHE_LIMIT = 20_000;
  const hopHasCandidates = (entry) => Array.isArray(entry?.candidates) && entry.candidates.length > 0;
  const hopCacheTtl = (entry) => (hopHasCandidates(entry) ? HOP_CACHE_TTL_MS : HOP_NEGATIVE_CACHE_TTL_MS);
  const storeHops = (entries, at) => {
    for (const [prefix, entry] of Object.entries(entries || {})) {
      const key = String(prefix).toUpperCase();
      if (!key || !entry) continue;
      hopCache.delete(key);
      hopCache.set(key, { at, entry });
      while (hopCache.size > HOP_CACHE_LIMIT) hopCache.delete(hopCache.keys().next().value);
    }
  };
  const resolveInflight = new Map();
  const resolveQueue = [];
  let activeResolveFetches = 0;
  let resolveDiagnostics = null;
  const diagnostics = statsDiagnostics ? createResolverDiagnostics() : null;

  function recordResolveDiagnostics({ requested, missing, jobs = [], results = [], totalMs }) {
    resolveDiagnostics ??= {
      requests: 0, fullCacheHits: 0, prefixHits: 0, prefixMisses: 0,
      chunks: 0, sharedChunks: 0, failedChunks: 0, slowRequests: 0,
      maxQueueDepth: 0, maxQueueMs: 0, maxUpstreamMs: 0, maxTotalMs: 0,
    };
    const stats = resolveDiagnostics;
    stats.requests += 1;
    stats.fullCacheHits += Number(missing === 0);
    stats.prefixHits += requested - missing;
    stats.prefixMisses += missing;
    stats.chunks += jobs.length;
    stats.sharedChunks += jobs.filter((job) => job.shared).length;
    stats.failedChunks += results.filter((result) => result.status === "rejected" || !result.value.ok).length;
    stats.slowRequests += Number(totalMs >= 1000);
    stats.maxTotalMs = Math.max(stats.maxTotalMs, Math.round(totalMs));
    for (const { timing } of jobs) {
      stats.maxQueueDepth = Math.max(stats.maxQueueDepth, timing.queueDepth);
      stats.maxQueueMs = Math.max(stats.maxQueueMs, Math.round(timing.queueMs));
      stats.maxUpstreamMs = Math.max(stats.maxUpstreamMs, Math.round(timing.upstreamMs));
    }
  }

  setInterval(() => {
    diagnostics?.flush();
    if (!resolveDiagnostics) return;
    console.info(`Resolve hops diagnostics: ${JSON.stringify(resolveDiagnostics)}`);
    resolveDiagnostics = null;
  }, 60_000).unref();

  const runResolveFetch = (task) => new Promise((resolve, reject) => {
    const run = () => {
      activeResolveFetches += 1;
      Promise.resolve().then(task).then(resolve, reject).finally(() => {
        activeResolveFetches -= 1;
        const next = resolveQueue.shift();
        if (next) next();
      });
    };
    if (activeResolveFetches < 16) run();
    else resolveQueue.push(run);
  });
  const fetchResolveShared = (cacheKey, target) => {
    const existing = resolveInflight.get(cacheKey);
    if (existing) return { ...existing, shared: true };
    const timing = { queueDepth: resolveQueue.length, queueMs: 0, upstreamMs: 0 };
    const queuedAt = performance.now();
    let startedAt = queuedAt;
    const pending = runResolveFetch(() => {
      startedAt = performance.now();
      timing.queueMs = startedAt - queuedAt;
      if (diagnostics) timing.begin = startedAt;
      return fetch(target, {
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(upstreamTimeoutMs),
      });
    }).then(async (response) => {
      if (diagnostics) timing.headers = performance.now();
      return {
        ok: response.ok,
        status: response.status,
        contentType: response.headers.get("content-type"),
        body: Buffer.from(await response.arrayBuffer()),
      };
    }).finally(() => {
      const end = performance.now();
      if (diagnostics) timing.end = end;
      timing.upstreamMs = end - startedAt;
      resolveInflight.delete(cacheKey);
    });
    const job = { pending, timing, shared: false };
    resolveInflight.set(cacheKey, job);
    return job;
  };

  return async function handleUpstream(request, response, url, { isNodes, nodesCache, statsCache, startedAt }) {
    if (isNodes && nodesCache && nodesCacheFresh()) {
      const stale = Date.now() - nodesCache.at > nodesSoftTtlMs;
      sendNodes(response, nodesResponse.current() ?? await nodesResponse.ready(), stale, startedAt);
      if (stale) void collectNodeMetrics();
      return;
    }

    if (url.pathname === "/api/stats" && !url.search) {
      const timing = statsDiagnostics ? startTiming("stats-http") : null;
      if (statsCache && statsCacheFresh()) {
        const stale = Date.now() - Number(statsCache.at || 0) > statsSoftTtlMs;
        sendStatsCache(response, stale);
        timing?.finish(stale ? "stale" : "fresh");
        if (stale) void refreshStatsCache();
        return;
      }
      // Bound the client wait even when a shared worker is busy with synchronous SQL.
      let timer;
      const deadline = new Promise(resolve => {
        timer = setTimeout(() => resolve(statsFailure(true)), statsTimeoutMs);
        timer.unref();
      });
      const result = await Promise.race([refreshStatsCache("cold"), deadline]);
      clearTimeout(timer);
      timing?.finish("cold-" + result.status);
      if (response.destroyed) return;
      if (result.status < 200 || result.status >= 300) {
        if (statsCacheFresh()) return sendStatsCache(response, true);
        if (sendStatsFallback(response)) return;
      }
      response.writeHead(result.status, {
        "Content-Type": result.contentType || "application/json",
        "Cache-Control": "no-store",
      });
      response.end(result.body);
      return;
    }

    const controller = new AbortController();
    let clientDisconnected = false;
    let timedOut = false;
    const timeout = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, upstreamTimeoutMs);
    timeout.unref();
    const disconnect = () => {
      if (!response.writableEnded) {
        clientDisconnected = true;
        controller.abort();
      }
    };
    response.once("close", disconnect);

    let trace;
    const isResolve = url.pathname === "/api/resolve-hops";
    const cacheKey = `${url.pathname}${url.search}`;
    try {
      if (isResolve) {
        const startedAt = performance.now();
        const now = Date.now();
        const requested = [...new Set(String(url.searchParams.get("hops") || "")
          .toUpperCase()
          .split(",")
          .map((hop) => hop.trim())
          .filter(Boolean))].slice(0, 200);
        if (requested.length) {
          trace = diagnostics?.start(startedAt);
          const merged = {};
          const missing = [];
          for (const hop of requested) {
            const cached = hopCache.get(hop);
            if (cached && now - cached.at < hopCacheTtl(cached.entry)) merged[hop] = cached.entry;
            else {
              hopCache.delete(hop);
              missing.push(hop);
            }
          }
          trace?.cache(requested.length, missing.length);
          if (!missing.length) {
            recordResolveDiagnostics({ requested: requested.length, missing: 0, totalMs: performance.now() - startedAt });
            clearTimeout(timeout);
            const body = JSON.stringify({ resolved: merged });
            trace?.finish("ok", response);
            response.writeHead(200, {
              "Content-Type": "application/json; charset=utf-8",
              "Cache-Control": "no-store",
            });
            response.end(body);
            return;
          }
          const chunkSize = 20;
          const chunks = [];
          for (let index = 0; index < missing.length; index += chunkSize) {
            chunks.push(missing.slice(index, index + chunkSize));
          }
          const jobs = chunks.map((chunk) => fetchResolveShared(
            `prefixes:${chunk.join(",")}`,
            `${upstream}/api/resolve-hops?hops=${encodeURIComponent(chunk.join(","))}`,
          ));
          const results = await Promise.allSettled(jobs.map(({ pending }) => pending));
          trace?.settled(jobs, results);
          recordResolveDiagnostics({
            requested: requested.length, missing: missing.length, jobs, results,
            totalMs: performance.now() - startedAt,
          });
          if (clientDisconnected || response.destroyed) {
            trace?.finish("disconnected");
            return;
          }
          let okCount = 0;
          let lastStatus = 502;
          let lastContentType = "application/json";
          let lastBody = null;
          for (const result of results) {
            if (result.status !== "fulfilled") continue;
            const shared = result.value;
            if (!shared.ok) {
              lastStatus = shared.status;
              lastContentType = shared.contentType || "application/json";
              lastBody = shared.body;
              continue;
            }
            okCount += 1;
            let data = null;
            try {
              data = JSON.parse(shared.body.toString("utf8"));
            } catch {}
            const resolved = data?.resolved && typeof data.resolved === "object" ? data.resolved : {};
            const normalized = {};
            for (const [prefix, entry] of Object.entries(resolved)) normalized[prefix.toUpperCase()] = entry;
            storeHops(normalized, Date.now());
            for (const hop of requested) {
              if (!merged[hop] && normalized[hop]) merged[hop] = normalized[hop];
            }
          }
          trace?.merged();
          if (okCount) {
            const body = Buffer.from(JSON.stringify({ resolved: merged }));
            resolveCacheSet(cacheKey, body, "application/json; charset=utf-8");
            const complete = requested.every((hop) => merged[hop]);
            trace?.finish(complete ? "ok" : "partial", response);
            response.writeHead(200, {
              "Content-Type": "application/json; charset=utf-8",
              "Cache-Control": "no-store",
              ...(complete ? {} : { "X-Data-Partial": "1" }),
            });
            response.end(body);
            return;
          }
          const stale = resolveCacheGet(cacheKey);
          if (stale) {
            trace?.finish("stale", response);
            response.writeHead(200, {
              "Content-Type": stale.contentType || "application/json; charset=utf-8",
              "Cache-Control": "no-store",
              "X-Data-Stale": "1",
            });
            response.end(stale.body);
            return;
          }
          if (Object.keys(merged).length) {
            const body = JSON.stringify({ resolved: merged });
            trace?.finish("stale-partial", response);
            response.writeHead(200, {
              "Content-Type": "application/json; charset=utf-8",
              "Cache-Control": "no-store",
              "X-Data-Stale": "1",
            });
            response.end(body);
            return;
          }
          trace?.finish("error", response);
          response.writeHead(lastStatus, {
            "Content-Type": lastContentType,
            "Cache-Control": "no-store",
          });
          response.end(lastBody || JSON.stringify({ error: "Resolver je nedostupný." }));
          return;
        }
      }
      const upstreamResponse = await fetch(`${upstream}${url.pathname}${url.search}`, {
        headers: { Accept: "application/json" },
        signal: controller.signal,
      });
      if (isNodes && upstreamResponse.ok) {
        const data = await upstreamResponse.json();
        storeNodesCache(data);
        sendNodes(response, await nodesResponse.ready());
        return;
      }
      const body = Buffer.from(await upstreamResponse.arrayBuffer());
      if (upstreamResponse.ok && isResolve) {
        resolveCacheSet(cacheKey, body, upstreamResponse.headers.get("content-type"));
      }
      if (!upstreamResponse.ok && isNodes && nodesCacheFresh()) {
        sendNodes(response, await nodesResponse.ready(), true);
        return;
      }
      if (!upstreamResponse.ok && isResolve) {
        const cached = resolveCacheGet(cacheKey);
        if (cached) {
          response.writeHead(200, {
            "Content-Type": cached.contentType || "application/json; charset=utf-8",
            "Cache-Control": "no-store",
            "X-Data-Stale": "1",
          });
          response.end(cached.body);
          return;
        }
      }
      response.writeHead(upstreamResponse.status, {
        "Content-Type": upstreamResponse.headers.get("content-type") || "application/json",
        "Cache-Control": "no-store",
      });
      response.end(body);
    } catch {
      trace?.finish(clientDisconnected || response.destroyed ? "disconnected" : "error", response);
      if (clientDisconnected || response.destroyed) return;
      if (isNodes && nodesCacheFresh()) {
        sendNodes(response, await nodesResponse.ready(), true);
        return;
      }
      if (isResolve) {
        const cached = resolveCacheGet(cacheKey);
        if (cached) {
          response.writeHead(200, {
            "Content-Type": cached.contentType || "application/json; charset=utf-8",
            "Cache-Control": "no-store",
            "X-Data-Stale": "1",
          });
          response.end(cached.body);
          return;
        }
      }
      response.writeHead(timedOut ? 504 : 502, { "Content-Type": "application/json" });
      response.end(JSON.stringify({
        error: timedOut ? "Analyzer API timed out" : "Analyzer API is unavailable",
      }));
    } finally {
      clearTimeout(timeout);
      response.off("close", disconnect);
    }
    return;
  };
}
