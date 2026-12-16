import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import { createInterface } from "node:readline";
import { Worker } from "node:worker_threads";
import test from "node:test";
import { startTiming } from "../stats-diagnostics.mjs";
import { createNodeMetricsStore } from "../node-metrics.mjs";

test("timing preserves monthly and ordinary transactions and rollback", () => {
  const plain = createNodeMetricsStore(":memory:");
  const measured = createNodeMetricsStore(":memory:");
  const nodes = [{ public_key: "PRIVATE", usefulness_score: 1 }];
  const time = Date.UTC(2026, 11, 12);
  try {
    for (const minute of [0, 15, 30]) {
      const now = time + minute * 60000;
      const timing = startTiming("node-collection");
      assert.equal(measured.recordNodes(nodes, now, timing), plain.recordNodes(nodes, now));
      assert.deepEqual(measured.decorateNodes(nodes, now), plain.decorateNodes(nodes, now));
      assert.equal(timing.fields.monthRollupRan, minute !== 15);
      assert.equal("monthRollupMs" in timing.fields, minute !== 15);
      for (const key of ["samplesMs", "purgeMs", "clearRollupsMs", "rebuildRollupsMs", "transactionMs"]) {
        assert.ok(timing.fields[key] >= 0);
      }
    }
    const timing = startTiming("node-collection");
    assert.throws(() => measured.recordNodes([...nodes, null], time + 3600000, timing));
    assert.ok(timing.fields.transactionMs >= 0);
    assert.deepEqual(measured.history("PRIVATE", 7, time + 3600000), plain.history("PRIVATE", 7, time + 3600000));
  } finally {
    plain.close();
    measured.close();
  }
});

test("worker reports successful and timed out node requests without payloads", { timeout: 10000 }, async t => {
  let stall = false;
  const server = createServer((req, res) => {
    if (!stall) res.end(JSON.stringify({ nodes: [{ public_key: "PRIVATE", usefulness_score: 1 }] }));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const worker = new Worker(new URL("../metrics-worker.mjs", import.meta.url), {
    workerData: { upstream: "http://127.0.0.1:" + server.address().port, nodesEveryMs: 0,
      scoreDbPath: ":memory:", upstreamTimeoutMs: 1000 },
    env: { STATS_DIAGNOSTICS: "1", PUBLIC_BASE_URL: "https://example.invalid/beta/" },
    stdout: true, stderr: true,
  });
  t.after(async () => {
    await worker.terminate();
    server.closeAllConnections();
    server.close();
  });
  const lines = createInterface({ input: worker.stdout });
  async function collect() {
    const result = new Promise((resolve, reject) => {
      worker.once("error", reject);
      function onLine(line) {
        if (!line.includes("node-collection")) return;
        lines.off("line", onLine);
        resolve(JSON.parse(line));
      }
      lines.on("line", onLine);
    });
    worker.postMessage({ type: "nodes" });
    return result;
  }
  const success = await collect();
  assert.equal(success.outcome, "ok");
  assert.equal(success.recordedCount, 1);
  assert.ok(success.usefulnessMs >= 0 && success.serializeMs >= 0 && success.headersMs >= 0);
  assert.ok(!JSON.stringify(success).includes("PRIVATE"));
  stall = true;
  assert.equal((await collect()).outcome, "timeout");
});
