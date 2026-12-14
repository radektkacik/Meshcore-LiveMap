import assert from "node:assert/strict";
import test from "node:test";

test("stats diagnostics separate concurrent refresh, success and timeout without logging payloads", async t => {
  const priorBase = process.env.PUBLIC_BASE_URL;
  process.env.PUBLIC_BASE_URL = "https://test.invalid/beta/";
  const prior = process.env.STATS_DIAGNOSTICS;
  process.env.STATS_DIAGNOSTICS = "1";
  t.after(() => {
    if (priorBase === undefined) delete process.env.PUBLIC_BASE_URL;
    else process.env.PUBLIC_BASE_URL = priorBase;
    if (prior === undefined) delete process.env.STATS_DIAGNOSTICS;
    else process.env.STATS_DIAGNOSTICS = prior;
  });
  const { createCollectors } = await import("../collectors.mjs");
  const logs = [];
  t.mock.method(console, "log", line => logs.push(JSON.parse(line)));
  t.mock.method(console, "error", () => {});
  const data = { packetsLastHour: 17, marker: "synthetic-only" };
  const saved = [];
  const published = [];
  const collectors = createCollectors({
    upstream: "mock:", statsTimeoutMs: 5000,
    metricsStore: { recordStats: value => saved.push(value) },
    storeStatsCache: body => published.push(JSON.parse(body)),
  });
  const fetchMock = t.mock.method(globalThis, "fetch", async () => Response.json(data));
  await Promise.all([collectors.refreshStatsCache(), collectors.refreshStatsCache()]);
  fetchMock.mock.mockImplementation(async () => { throw new DOMException("mock", "AbortError"); });
  await collectors.refreshStatsCache();
  assert.deepEqual(saved, [data]);
  assert.deepEqual(published, [data]);
  assert.deepEqual(logs.map(record => record.outcome), ["busy", "ok", "timeout-headers"]);
  for (const field of ["headersMs", "bodyMs", "parseMs", "sqliteMs", "publishMs", "totalMs"]) {
    assert.ok(logs[1][field] >= 0);
  }
  assert.ok(!JSON.stringify(logs).includes(data.marker));
});

test("stats diagnostics require explicit opt-in and the exact beta base path", async () => {
  const { betaStatsDiagnostics } = await import("../stats-diagnostics.mjs");
  const enabled = PUBLIC_BASE_URL => betaStatsDiagnostics({ STATS_DIAGNOSTICS: "1", PUBLIC_BASE_URL });
  for (const base of [undefined, "", "broken", "https://test.invalid/", "https://test.invalid/beta2",
    "https://test.invalid/beta/other", "https://test.invalid/?path=/beta"]) {
    assert.equal(enabled(base), false);
  }
  for (const base of ["https://test.invalid/beta", "https://test.invalid/beta/"]) {
    assert.equal(enabled(base), true);
    assert.equal(betaStatsDiagnostics({ PUBLIC_BASE_URL: base }), false);
    assert.equal(betaStatsDiagnostics({ STATS_DIAGNOSTICS: "0", PUBLIC_BASE_URL: base }), false);
  }
});
