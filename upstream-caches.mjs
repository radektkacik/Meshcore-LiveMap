export function createUpstreamCaches({
  upstream, resolveCacheLimit, resolveCacheTtlMs,
  nodeDetailCacheLimit, nodeDetailTtlMs, nodeDetailTimeoutMs,
}) {
  const nodeDetailCache = new Map();
  const resolveCache = new Map();

  function resolveCacheGet(key) {
    const entry = resolveCache.get(key);
    if (!entry) return null;
    if (Date.now() - entry.at > resolveCacheTtlMs) {
      resolveCache.delete(key);
      return null;
    }
    return entry;
  }

  function resolveCacheSet(key, body, contentType) {
    resolveCache.delete(key);
    resolveCache.set(key, { at: Date.now(), body, contentType });
    while (resolveCache.size > resolveCacheLimit) {
      resolveCache.delete(resolveCache.keys().next().value);
    }
  }

  const NODE_DETAIL_PARTS = {
    clockSkew: "/clock-skew",
    detail: "",
    health: "/health",
    neighbors: "/neighbors",
    paths: "/paths",
  };

  async function fetchNodeDetail(key) {
    const cached = nodeDetailCache.get(key);
    if (cached && Date.now() - cached.at <= cached.ttlMs) {
      return { data: cached.data, stale: false };
    }
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), nodeDetailTimeoutMs);
    timeout.unref();
    try {
      const results = await Promise.allSettled(Object.entries(NODE_DETAIL_PARTS).map(async ([field, suffix]) => {
        const response = await fetch(`${upstream}/api/nodes/${key}${suffix}`, {
          headers: { Accept: "application/json" },
          signal: controller.signal,
        });
        if (!response.ok) throw new Error(`node ${suffix || "detail"} HTTP ${response.status}`);
        return [field, await response.json()];
      }));
      const data = { fetchedAt: Date.now(), key, partial: false };
      let loaded = 0;
      for (const result of results) {
        if (result.status === "fulfilled") {
          data[result.value[0]] = result.value[1];
          loaded += 1;
        } else {
          data.partial = true;
        }
      }
      if (!loaded) throw new Error("node detail unavailable");
      const ttlMs = data.partial ? Math.min(nodeDetailTtlMs, 60_000) : nodeDetailTtlMs;
      nodeDetailCache.delete(key);
      nodeDetailCache.set(key, { at: Date.now(), data, ttlMs });
      while (nodeDetailCache.size > nodeDetailCacheLimit) {
        nodeDetailCache.delete(nodeDetailCache.keys().next().value);
      }
      return { data, stale: false };
    } catch (error) {
      if (cached) return { data: cached.data, stale: true };
      throw error;
    } finally {
      clearTimeout(timeout);
    }
  }

  return {
    resolveCacheGet, resolveCacheSet, fetchNodeDetail,
    get resolveSize() { return resolveCache.size; },
  };
}
