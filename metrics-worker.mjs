import { parentPort, workerData } from "node:worker_threads";
import Database from "better-sqlite3";
import { createNodeMetricsStore } from "./node-metrics.mjs";
import { createAdvertCountsQuery } from "./packet-store.mjs";

const {
  nodesEveryMs = 15 * 60_000,
  packetDbPath,
  scoreDbPath,
  statsEveryMs = 5 * 60_000,
  statsTimeoutMs = 5_000,
  storeOptions = {},
  upstream,
  upstreamTimeoutMs = 15_000,
} = workerData;

const store = createNodeMetricsStore(scoreDbPath, storeOptions);
let packetDb = null;
let distinctStmt = null;
let advertCountsSince = null;
try {
  if (packetDbPath) {
    packetDb = new Database(packetDbPath, { readonly: true });
    distinctStmt = packetDb.prepare("SELECT COUNT(DISTINCT hash) AS total FROM packet_routes WHERE observed_at >= ?");
    advertCountsSince = createAdvertCountsQuery(packetDb);
  }
} catch (error) {
  console.error(`Packet counts unavailable: ${error.message}`);
}

function collectAdvertCounts() {
  if (!advertCountsSince) return;
  const now = Date.now();
  try {
    const counts = advertCountsSince(now - 86_400_000);
    parentPort.postMessage({ type: "advert-counts", counts });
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
    const dayTotal = distinctStmt.get(daySince).total;
    const hourTotal = distinctStmt.get(hourSince).total;
    parentPort.postMessage({ type: "distinct", dayTotal, hourTotal, at: now });
    const duration = Date.now() - startedAt;
    if (duration > 500) console.warn(`Distinct packet counts took ${duration} ms`);
  } catch (error) {
    console.error(`Distinct packet counts failed: ${error.message}`);
  }
}
let nodesActive = false;
let statsActive = false;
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
  const startedAt = Date.now();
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
    const writeStartedAt = Date.now();
    if (!Array.isArray(data?.nodes)) throw new Error("Missing nodes array");
    const nodes = data.nodes;
    const recorded = store.recordNodes(nodes, writeStartedAt);
    const writeMs = Date.now() - writeStartedAt;
    parentPort.postMessage({ type: "nodes", body: JSON.stringify(data) });
    parentPort.postMessage({ type: "usefulness-changes", data: store.usefulnessChanges(nodes, writeStartedAt) });
    nodesRetryMs = 30_000;
    clearTimeout(nodesRetryTimer);
    nodesRetryTimer = null;
    console.log(`Node metrics updated: ${recorded} hourly samples (SQLite ${writeMs} ms, total ${Date.now() - startedAt} ms)`);
  } catch (error) {
    console.error(`Node metrics update failed: ${error.message}`);
    scheduleNodesRetry();
  } finally {
    clearTimeout(timeout);
    nodesActive = false;
  }
}

async function collectStats() {
  if (statsActive) return;
  statsActive = true;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), statsTimeoutMs);
  timeout.unref();
  try {
    const response = await fetch(`${upstream}/api/stats`, {
      headers: { Accept: "application/json" },
      signal: controller.signal,
    });
    if (!response.ok) throw new Error(`CoreScope returned HTTP ${response.status}`);
    const body = Buffer.from(await response.arrayBuffer());
    const data = JSON.parse(body.toString("utf8"));
    const startedAt = Date.now();
    store.recordStats(data);
    const writeMs = Date.now() - startedAt;
    parentPort.postMessage({ type: "stats", body, contentType: response.headers.get("content-type") });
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

parentPort.on("message", (message) => {
  if (message?.type === "nodes") void collectNodes();
  else if (message?.type === "stats") void collectStats();
});

collectDistinctCounts();
setInterval(collectDistinctCounts, 60_000).unref();
collectAdvertCounts();
setInterval(collectAdvertCounts, 60_000).unref();

if (nodesEveryMs > 0) {
  void collectNodes();
  setInterval(() => void collectNodes(), nodesEveryMs).unref();
}
if (statsEveryMs > 0) {
  void collectStats();
  setInterval(() => void collectStats(), statsEveryMs).unref();
}
