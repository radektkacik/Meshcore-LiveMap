import assert from "node:assert/strict";
import { once } from "node:events";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { Worker } from "node:worker_threads";
import { createCollectors } from "../collectors.mjs";

const raw = ' { "packetsLastHour": 23, "label": "síť" }\n';
const type = "application/json; charset=utf-8";
const reply = () => new Response(raw, { headers: { "content-type": type } });

test("inline and worker collectors deliver identical bytes and content type", async t => {
  const calls = [];
  t.mock.method(globalThis, "fetch", async () => reply());
  const inline = createCollectors({
    upstream: "mock:", statsTimeoutMs: 5000,
    metricsStore: { recordStats: data => calls.push(data) },
    storeStatsCache: (body, contentType) => calls.push({ body, contentType }),
  });
  await inline.refreshStatsCache();
  assert.deepEqual(calls, [JSON.parse(raw), { body: Buffer.from(raw), contentType: type }]);

  const moduleUrl = new URL("../metrics-worker.mjs", import.meta.url);
  const bootstrap = `
    globalThis.fetch = async () => new Response(${JSON.stringify(raw)}, {
      headers: { "content-type": ${JSON.stringify(type)} }
    });
    await import(${JSON.stringify(moduleUrl.href)});
  `;
  const worker = new Worker(new URL("data:text/javascript," + encodeURIComponent(bootstrap)), {
    workerData: { upstream: "mock:", scoreDbPath: ":memory:", nodesEveryMs: 0, statsEveryMs: 0 },
  });
  t.after(() => worker.terminate());
  const message = once(worker, "message", { signal: AbortSignal.timeout(5000) });
  worker.postMessage({ type: "stats" });
  const [result] = await message;
  assert.equal(result.type, "stats");
  assert.deepEqual(Buffer.from(result.body), calls[1].body);
  assert.equal(result.contentType, calls[1].contentType);
});

test("failed refresh never publishes and releases the collector for the next attempt", async t => {
  const errors = t.mock.method(console, "error", () => {});
  const published = [];
  let writes = 0;
  let aborted = false;
  const responses = [
    async () => new Response("", { status: 503 }),
    async () => new Response("{"),
    async (_, { signal }) => {
      signal.addEventListener("abort", () => { aborted = true; });
      await delay(1000, null, { signal });
      return reply();
    },
    async () => reply(),
    async () => reply(),
  ];
  t.mock.method(globalThis, "fetch", (...args) => responses.shift()(...args));
  const inline = createCollectors({
    upstream: "mock:", statsTimeoutMs: 20,
    metricsStore: { recordStats() { if (++writes === 1) throw new Error("test write failure"); } },
    storeStatsCache: body => published.push(body),
  });
  for (let i = 0; i < 4; i++) await inline.refreshStatsCache();
  assert.equal(aborted, true);
  assert.equal(errors.mock.callCount(), 4);
  assert.deepEqual(published, []);
  await inline.refreshStatsCache();
  assert.equal(writes, 2);
  assert.deepEqual(published, [Buffer.from(raw)]);
});

test("joined refresh keeps the history requirement even during body transfer", async t => {
  const { createStatsRefresh } = await import("../stats-refresh.mjs");
  const fetchMock = t.mock.method(globalThis, "fetch", async () => reply());
  for (const [first, second, expected] of [
    ["cold", "interval", 1], ["interval", "cold", 1],
    ["cold", "refresh", 1], ["cold", "cold", 0],
  ]) {
    const saved = [];
    const published = [];
    let release, reading;
    const ready = new Promise(resolve => { reading = resolve; });
    const body = new Promise(resolve => { release = resolve; });
    fetchMock.mock.resetCalls();
    fetchMock.mock.mockImplementation(async () => ({
      ok: true, status: 200, headers: new Headers({ "content-type": type }),
      arrayBuffer() { reading(); return body; },
    }));
    const inline = createCollectors({
      upstream: "mock:", statsTimeoutMs: 5000,
      metricsStore: { recordStats: data => saved.push(data) },
      storeStatsCache: bytes => published.push(bytes),
    });
    const { refresh } = createStatsRefresh({
      collect: (trigger, request) => inline.refreshStatsCache(trigger, undefined, request),
    });
    const start = refresh(first);
    await ready;
    const joined = [refresh(second), refresh(second)];
    release(Buffer.from(raw));
    const results = await Promise.all([start, ...joined]);
    assert.ok(results.every(result => result.status === 200));
    assert.equal(fetchMock.mock.callCount(), 1);
    assert.deepEqual(published, [Buffer.from(raw)]);
    assert.deepEqual(saved, expected ? [JSON.parse(raw)] : []);
  }
});

test("cold invalid JSON leaves cache intact, backs off and recovers without a history write", async t => {
  const { createStatsRefresh } = await import("../stats-refresh.mjs");
  const errors = t.mock.method(console, "error", () => {});
  let time = 0;
  let writes = 0;
  let cache = "previous";
  const request = t.mock.method(globalThis, "fetch", async () => new Response("synthetic-marker", { status: 200 }));
  const inline = createCollectors({
    upstream: "mock:", statsTimeoutMs: 5000,
    metricsStore: { recordStats() { writes++; } },
    storeStatsCache(body) { cache = body.toString(); },
  });
  const { refresh } = createStatsRefresh({
    collect: trigger => inline.refreshStatsCache(trigger), now: () => time, random: () => 0,
  });
  assert.equal((await refresh("cold")).status, 502);
  assert.equal(cache, "previous");
  assert.ok(!errors.mock.calls[0].arguments.join(" ").includes("synthetic"));
  request.mock.mockImplementation(async () => reply());
  assert.equal((await refresh("cold")).status, 502);
  assert.equal(request.mock.callCount(), 1);
  time = 15000;
  const result = await refresh("cold");
  assert.equal(result.status, 200);
  assert.equal(result.contentType, type);
  assert.equal(cache, raw);
  assert.equal(writes, 0);
});
