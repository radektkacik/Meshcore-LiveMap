import { createStatsCollector } from "./stats-collector.mjs";
import { monitorEventLoopDelay } from "node:perf_hooks";
import { statsDiagnostics, startTiming } from "./stats-diagnostics.mjs";
import { parentPort, workerData } from "node:worker_threads";
import Database from "better-sqlite3";
import { createNodeMetricsStore } from "./node-metrics.mjs";
import { createAdvertCountsQuery, distinctPacketSql } from "./packet-store.mjs";

const {
  nodesEveryMs = 15 * 60_000,
  packetDbPath,
  scoreDbPath,
  statsTimeoutMs = 5_000,
  storeOptions = {},
  upstream,
  upstreamTimeoutMs = 15_000,
} = workerData;

if (statsDiagnostics) {
  const lag = monitorEventLoopDelay({ resolution: 20 });
  lag.enable();
  setInterval(() => {
    console.log(JSON.stringify({
      component: "stats-diagnostics", operation: "worker-loop",
      p95Ms: lag.percentile(95) / 1e6, maxMs: lag.max / 1e6,
    }));
    lag.reset();
  }, 60_000).unref();
}

const store = createNodeMetricsStore(scoreDbPath, storeOptions);
let packetDb = null;
let distinctStmt = null;
let advertCountsSince = null;
try {
  if (packetDbPath) {
    packetDb = new Database(packetDbPath, { readonly: true });
    distinctStmt = packetDb.prepare(distinctPacketSql);
    advertCountsSince = createAdvertCountsQuery(packetDb);
  }
} catch (error) {
  console.error(`Packet counts unavailable: ${error.message}`);
}

function collectAdvertCounts() {
  if (!advertCountsSince) return;
  const now = Date.now();
  try {
    const timing = statsDiagnostics ? startTiming("adverts") : null;
    const counts = advertCountsSince(now - 86_400_000, timing?.fields);
    timing?.mark("queryAndDecodeMs");
    parentPort.postMessage({ type: "advert-counts", counts });
    timing?.mark("postMs");
    timing?.finish();
    const duration = Date.now() - now;
    if (duration > 250) console.warn(`Advert 24h counts took ${duration} ms`);
  } catch (error) {
    console.error(`Advert 24h count failed: ${error.message}`);
  }
}

function collectDistinctCounts() {
  if (!distinctStmt) return;
  const startedAt = Date.now();
  const now = Date.now();
  const daySince = Math.floor((now - 86_400_000) / 300_000) * 300_000;
  const hourSince = Math.floor((now - 3_600_000) / 60_000) * 60_000;
  try {
    const timing = statsDiagnostics ? startTiming("distinct") : null;
    const dayTotal = distinctStmt.get(daySince).total;
    timing?.mark("dayMs");
    const hourTotal = distinctStmt.get(hourSince).total;
    timing?.mark("hourMs");
    timing?.finish();
    parentPort.postMessage({ type: "distinct", dayTotal, hourTotal, at: now });
    const duration = Date.now() - startedAt;
    if (duration > 500) console.warn(`Distinct packet counts took ${duration} ms`);
  } catch (error) {
    console.error(`Distinct packet counts failed: ${error.message}`);
  }
}
let nodesActive = false;
const collectStats = createStatsCollector({
  upstream,
  statsTimeoutMs,
  store,
  operation: "metrics-worker",
  publish: (body, contentType, status) => parentPort.postMessage({ type: "stats", body, contentType, status }),
});
let nodesRetryMs = 30_000;
let nodesRetryTimer = null;

// A failed first fetch after a restart must not leave rankings empty for the
// whole 15-minute interval.
function scheduleNodesRetry() {
  if (nodesRetryTimer) return;
  nodesRetryTimer = setTimeout(() => {
    nodesRetryTimer = null;
    void collectNodes();
  }, nodesRetryMs);
  nodesRetryTimer.unref();
  nodesRetryMs = Math.min(5 * 60_000, nodesRetryMs * 2);
}

async function collectNodes() {
  if (nodesActive) return;
  nodesActive = true;
  const timing = statsDiagnostics ? startTiming("node-collection") : null;
  let outcome = "error";
  const startedAt = Date.now();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), upstreamTimeoutMs);
  timeout.unref();
  try {
    const response = await fetch(`${upstream}/api/nodes?limit=2000`, {
      headers: { Accept: "application/json" },
      signal: controller.signal,
    });
    timing?.mark("headersMs");
    if (!response.ok) throw new Error(`CoreScope returned HTTP ${response.status}`);
    const data = await response.json();
    timing?.mark("bodyAndParseMs");
    const writeStartedAt = Date.now();
    if (!Array.isArray(data?.nodes)) throw new Error("Missing nodes array");
    const nodes = data.nodes;
    if (timing) timing.fields.nodeCount = nodes.length;
    const recorded = store.recordNodes(nodes, writeStartedAt, timing);
    if (timing) timing.fields.recordedCount = recorded;
    const writeMs = Date.now() - writeStartedAt;
    const body = JSON.stringify(data);
    timing?.mark("serializeMs");
    parentPort.postMessage({ type: "nodes", body });
    timing?.mark("nodesPublishMs");
    const changes = store.usefulnessChanges(nodes, writeStartedAt);
    timing?.mark("usefulnessMs");
    parentPort.postMessage({ type: "usefulness-changes", data: changes });
    timing?.mark("changesPublishMs");
    outcome = "ok";
    nodesRetryMs = 30_000;
    clearTimeout(nodesRetryTimer);
    nodesRetryTimer = null;
    console.log(`Node metrics updated: ${recorded} hourly samples (SQLite ${writeMs} ms, total ${Date.now() - startedAt} ms)`);
  } catch (error) {
    if (controller.signal.aborted) outcome = "timeout";
    console.error(`Node metrics update failed: ${error.message}`);
    scheduleNodesRetry();
  } finally {
    clearTimeout(timeout);
    nodesActive = false;
    timing?.finish(outcome);
  }
}

parentPort.on("message", (message) => {
  if (message?.type === "nodes") void collectNodes();
  else if (message?.type === "stats") {
    void collectStats(message.trigger, message.sentAt).then(result => {
      // Successful collections already sent the snapshot via publish().
      if (result.status >= 300 || result.status < 200) parentPort.postMessage({ type: "stats-error", ...result });
    });
  }
});

collectDistinctCounts();
setInterval(collectDistinctCounts, 60_000).unref();
collectAdvertCounts();
setInterval(collectAdvertCounts, 60_000).unref();

if (nodesEveryMs > 0) {
  void collectNodes();
  setInterval(() => void collectNodes(), nodesEveryMs).unref();
}
