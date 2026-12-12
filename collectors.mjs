export function createCollectors({
  metricsCollectionMs,
  metricsStore,
  mqttIngest,
  packetCollectionMs,
  packetStore,
  statsCollectMs,
  statsTimeoutMs,
  storeNodesCache,
  storeStatsCache,
  storeUsefulnessChanges,
  toStoreRow,
  upstream,
  upstreamTimeoutMs,
  collectMetrics = true,
}) {
  let metricsActive = false;
  let packetsActive = false;
  let statsActive = false;

  async function collectNodeMetrics() {
    if (metricsActive) return;
    metricsActive = true;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), upstreamTimeoutMs);
    timeout.unref();
    try {
      const response = await fetch(`${upstream}/api/nodes?limit=2000`, {
        headers: { Accept: "application/json" },
        signal: controller.signal,
      });
      if (!response.ok) throw new Error(`CoreScope returned HTTP ${response.status}`);
      const data = await response.json();
      storeNodesCache(data);
      const writeStartedAt = Date.now();
      const nodes = Array.isArray(data.nodes) ? data.nodes : [];
      const recorded = metricsStore.recordNodes(nodes, writeStartedAt);
      const writeMs = Date.now() - writeStartedAt;
      storeUsefulnessChanges?.(metricsStore.usefulnessChanges(nodes, writeStartedAt));
      console.log(`Node metrics updated: ${recorded} hourly samples (SQLite ${writeMs} ms)`);
    } catch (error) {
      console.error(`Node metrics update failed: ${error.message}`);
    } finally {
      clearTimeout(timeout);
      metricsActive = false;
    }
  }

  async function collectStats() {
    if (statsActive) return;
    statsActive = true;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), statsTimeoutMs);
    timeout.unref();
    const startedAt = Date.now();
    try {
      const response = await fetch(`${upstream}/api/stats`, {
        headers: { Accept: "application/json" },
        signal: controller.signal,
      });
      if (!response.ok) throw new Error(`CoreScope returned HTTP ${response.status}`);
      const body = Buffer.from(await response.arrayBuffer());
      const data = JSON.parse(body.toString("utf8"));
      const writeStartedAt = Date.now();
      metricsStore.recordStats(data);
      const writeMs = Date.now() - writeStartedAt;
      storeStatsCache(body, response.headers.get("content-type"));
      if (writeMs > 500) console.warn(`Stats SQLite write took ${writeMs} ms`);
    } catch (error) {
      const context = error.name === "AbortError"
        ? `timeout after ${Math.round(statsTimeoutMs / 1000)} s`
        : String(error.cause?.code || error.message);
      console.error(`Stats collection failed: ${context} (${upstream})`);
    } finally {
      clearTimeout(timeout);
      statsActive = false;
    }
  }

  function mergeStoreRows(resolvedPackets, scopedPackets, now) {
    const rows = new Map();
    for (const packet of resolvedPackets) {
      const row = toStoreRow(packet, now);
      if (row) rows.set(`${row.hash}:${row.observer_id}`, row);
    }
    for (const packet of scopedPackets) {
      const scope = packet.scope_name;
      if (!scope) continue;
      const key = `${String(packet.hash || "")}:${String(packet.observer_id || "")}`;
      const existing = rows.get(key);
      if (existing) {
        existing.scope_name = scope;
        continue;
      }
      const row = toStoreRow(packet, now);
      if (row) {
        row.scope_name = scope;
        rows.set(key, row);
      }
    }
    return [...rows.values()];
  }

  async function collectPackets() {
    if (packetsActive) return;
    packetsActive = true;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), upstreamTimeoutMs);
    timeout.unref();
    try {
      const headers = { Accept: "application/json" };
      const scopeSince = new Date(Date.now() - 26 * 60 * 60 * 1000).toISOString();
      const [resolvedResponse, scopedResponse] = await Promise.all([
        fetch(`${upstream}/api/packets?limit=2000`, { headers, signal: controller.signal }),
        fetch(`${upstream}/api/packets?limit=4000&since=${encodeURIComponent(scopeSince)}`, { headers, signal: controller.signal }),
      ]);
      if (!resolvedResponse.ok) throw new Error(`CoreScope returned HTTP ${resolvedResponse.status}`);
      const resolvedData = await resolvedResponse.json();
      const scopedData = scopedResponse.ok ? await scopedResponse.json() : { packets: [] };
      const now = Date.now();
      const rows = mergeStoreRows(
        Array.isArray(resolvedData.packets) ? resolvedData.packets : [],
        Array.isArray(scopedData.packets) ? scopedData.packets : [],
        now,
      );
      for (const row of rows) {
        if (Number(row.payload_type) !== 6) continue;
        const observedAt = Number(row.observed_at)
          || Date.parse(row.timestamp || row.first_seen || "")
          || now;
        mqttIngest.ingestHealth(row.raw_hex, observedAt, row.hash);
      }
      const writeStartedAt = Date.now();
      const stored = packetStore.record(rows);
      const writeMs = Date.now() - writeStartedAt;
      const pruneStartedAt = Date.now();
      packetStore.prune(now);
      const pruneMs = Date.now() - pruneStartedAt;
      console.log(`Packet routes updated: ${stored} stored, ${packetStore.count()} total (write ${writeMs} ms, prune ${pruneMs} ms)`);
    } catch (error) {
      console.error(`Packet route update failed: ${error.message}`);
    } finally {
      clearTimeout(timeout);
      packetsActive = false;
    }
  }

  function start() {
    if (collectMetrics) {
      void collectNodeMetrics();
      setInterval(collectNodeMetrics, metricsCollectionMs).unref();
    }

    if (statsCollectMs > 0) {
      void collectStats();
      setInterval(collectStats, statsCollectMs).unref();
    }

    if (packetCollectionMs > 0) {
      void collectPackets();
      setInterval(collectPackets, packetCollectionMs).unref();
    }
  }

  return {
    collectNodeMetrics,
    collectPackets,
    refreshStatsCache: collectStats,
    start,
  };
}
