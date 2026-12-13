import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { createNodeMetricsStore } from "../node-metrics.mjs";
import { createCzHealthHubStore } from "../czhealth-hub-store.mjs";
import { createNodesResponse } from "../nodes-response.mjs";

async function until(check, timeout = 8_000) {
  const end = Date.now() + timeout;
  while (!check()) {
    if (Date.now() > end) assert.fail("Nodes snapshot did not update");
    await delay(25);
  }
}

test("background snapshot matches the original enrichment, refreshes telemetry and survives failed builds", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "nodes-payload-"));
  const scoreDbPath = join(dir, "scores.sqlite");
  const healthPath = join(dir, "hub.sqlite");
  const scores = createNodeMetricsStore(scoreDbPath);
  const health = createCzHealthHubStore(healthPath);
  let usefulness;
  const cache = createNodesResponse({ scoreDbPath, healthPath, hubHealth: true },
    { softTtlMs: 60_000, ttlMs: 120_000, onUsefulness: (data) => { usefulness = data; } });
  t.after(async () => {
    await cache.close();
    scores.close();
    health.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const key = "a".repeat(64);
  const data = { total: 2, nodes: [
    { public_key: key.toUpperCase(), name: "Žluťoučký", usefulness_score: 0.3 },
    { public_key: "b".repeat(64), name: "Other" },
  ] };
  const at = Date.now();
  function record(id, battery) {
    const time = new Date(at + id).toISOString();
    health.applyPage({ next_cursor: id, more: false, changes: [{
      id, trusted: true, repeater: key.slice(0, 16), received_at: time, msg_type: "day",
      decoded: {}, samples: [{ time, battery_mv: battery }],
    }] });
  }
  scores.recordNodes(data.nodes, at);
  record(1, 3800);
  cache.setCounts(new Map([[key, 42]]));
  cache.update({ at, body: JSON.stringify(data) });
  const [first, second] = await Promise.all([cache.ready(), cache.ready()]);
  assert.equal(first.body, second.body);
  // The persisted nodes cache seeds rankings while the upstream collector is down.
  assert.ok(usefulness);
  for (const period of ["1h", "24h", "3d", "7d", "30d"]) assert.ok(Array.isArray(usefulness[period].rising));
  const expected = health.decorateNodes(scores.decorateNodes(data.nodes).map((node, i) => ({
    ...node, advert_count_24h: i ? 0 : 42,
  })), at);
  const actual = JSON.parse(first.body);
  const age = actual.nodes[0].health.ageSec;
  assert.ok(age >= 0 && age <= Math.ceil((Date.now() - at) / 1000));
  expected[0].health.ageSec = age;
  assert.deepEqual(actual, { ...data, nodes: expected, scoreHistory: { collectionMinutes: 15, historyDays: 30, windowDays: 7 } });
  assert.equal(cache.current(at + 61_000).stale, true);
  assert.equal(cache.current(at + 121_000), null);

  record(2, 3900);
  await until(() => JSON.parse(cache.current().body).nodes[0].health.batteryMv === 3900);
  const valid = cache.current().body;
  cache.update({ at: at + 1, body: '{"nodes":[null]}' });
  await until(() => cache.current().stale);
  assert.equal(cache.current().body, valid);
  cache.update({ at: at + 2, body: JSON.stringify(data) });
  await until(() => !cache.current().stale);
  assert.equal(JSON.parse(cache.current().body).nodes[0].health.batteryMv, 3900);
});
