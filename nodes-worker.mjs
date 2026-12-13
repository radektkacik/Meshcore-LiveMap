import { parentPort, workerData } from "node:worker_threads";
import { mkdirSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { createNodeMetricsStore } from "./node-metrics.mjs";
import { createCzHealthStore } from "./cz-health-store.mjs";
import { createCzHealthHubStore } from "./czhealth-hub-store.mjs";
import { createAdvertCountsQuery } from "./packet-store.mjs";
import { openSqliteStore } from "./sqlite-store.mjs";

const { scoreDbPath, healthPath, hubHealth, healthRetention, packetDbPath } = workerData;
const { nodesCachePath, nodesCacheWriteMs } = workerData;
const metrics = createNodeMetricsStore(scoreDbPath, { readonly: true });
const health = (hubHealth ? createCzHealthHubStore : createCzHealthStore)(
  healthPath, { readonly: true, retentionMs: healthRetention },
);
// With METRICS_MODE=worker the existing collector already computes these counts.
const readCounts = packetDbPath
  ? createAdvertCountsQuery(openSqliteStore(packetDbPath, { readonly: true }))
  : null;
let counts = new Map();
let countsAt = 0;
let source;
let sourceAt;
let usefulnessSent = false;
let pendingWrite;
let writtenAt = 0;

function persistSource({ at, body }) {
  if (at - writtenAt < nodesCacheWriteMs) return;
  try {
    mkdirSync(dirname(nodesCachePath), { recursive: true });
    writeFileSync(`${nodesCachePath}.tmp`, JSON.stringify({ at, body }));
    renameSync(`${nodesCachePath}.tmp`, nodesCachePath);
    writtenAt = at;
  } catch (error) {
    console.error(`Nodes cache write failed: ${error.message}`);
  }
}

function rebuild() {
  if (!source) return;
  const at = Date.now();
  try {
    if (readCounts && at - countsAt >= 60_000) {
      counts = readCounts(at - 86_400_000);
      countsAt = at;
    }
    const nodes = metrics.decorateNodes(source.nodes, at).map((node) => ({
      ...node,
      advert_count_24h: counts.get(String(node.public_key || "").toLowerCase()) || 0,
    }));
    const body = new TextEncoder().encode(JSON.stringify({
      ...source,
      nodes: health.decorateNodes(nodes, at),
      scoreHistory: { collectionMinutes: 15, historyDays: 30, windowDays: 7 },
    }));
    parentPort.postMessage({ sourceAt, at, body }, [body.buffer]);
    if (pendingWrite) {
      persistSource(pendingWrite);
      pendingWrite = null;
    }
  } catch (error) {
    parentPort.postMessage({ error: error.message });
  }
}

parentPort.on("message", (message) => {
  if (message.counts) {
    counts = message.counts;
    return;
  }
  try {
    const data = JSON.parse(message.body);
    if (!Array.isArray(data?.nodes)) throw new Error("Missing nodes array");
    source = data;
    sourceAt = message.at;
    pendingWrite = message.persist ? message : null;
    // The persisted cache makes rankings available right after a restart,
    // before the slow upstream collector succeeds for the first time.
    if (!usefulnessSent) {
      usefulnessSent = true;
      parentPort.postMessage({ usefulness: metrics.usefulnessChanges(data.nodes, sourceAt) });
    }
    rebuild();
  } catch (error) {
    parentPort.postMessage({ error: error.message });
  }
});
setInterval(rebuild, 5_000).unref();
