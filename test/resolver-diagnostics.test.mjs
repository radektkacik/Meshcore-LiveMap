import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import test from "node:test";
import { createResolverDiagnostics } from "../resolver-diagnostics.mjs";
import { createHopResolver } from "../src/hop-resolver.js";
import { createRouteMetrics } from "../src/perf.js";

test("critical chunk clips pre-existing work, does not sum overlapping fetches", () => {
  const events = [];
  let time = 10;
  const diagnostics = createResolverDiagnostics(line => events.push(JSON.parse(line)), () => time);
  const trace = diagnostics.start(5);
  trace.cache(40, 35);
  time = 1200;
  trace.settled([
    { timing: { begin: 11, headers: 700, end: 1000 } },
    { shared: true, timing: { begin: 1, headers: 8, end: 1199 } },
  ], [{ status: "fulfilled", value: { ok: true } }, { status: "rejected", reason: { name: "TimeoutError" } }]);
  time += 5;
  trace.merged();
  time += 2;
  const headers = new Headers();
  trace.finish("partial", { setHeader: (k, v) => headers.set(k, v) });
  trace.finish("error");
  assert.equal(events.length, 1);
  assert.deepEqual(events[0], {
    operation: "resolver-slow", component: "stats-diagnostics", outcome: "partial",
    requested: 40, missing: 35, chunks: 2, sharedChunks: 1, failedChunks: 1,
    criticalShared: true, timeout: true, cacheMs: 5, queueMs: 0, headersMs: 0,
    bodyMs: 1189, waitAllMs: 1190, mergeMs: 5, serializeMs: 2, totalMs: 1202,
  });
  assert.match(headers.get("Server-Timing"), /total;dur=1202.00/);
});

test("fast successes are quiet, slow and failed records are bounded per flush", () => {
  const events = [];
  const diagnostics = createResolverDiagnostics(line => events.push(JSON.parse(line)), () => 1000);
  for (let i = 0; i < 24; i++) {
    const trace = diagnostics.start(i === 0 ? 1 : 0);
    trace.cache(1, 0);
    trace.finish(i < 2 ? "ok" : "disconnected");
  }
  assert.equal(events.length, 20);
  assert.equal(events[0].outcome, "ok");
  diagnostics.flush();
  assert.equal(events.at(-1).count, 3);
  const next = diagnostics.start(1000);
  next.cache(1, 1);
  next.finish("error");
  assert.equal(events.at(-1).outcome, "error");
});

test("beta handler keeps partial, stale, shared, failed and cached response semantics", async t => {
  const prior = { ...process.env };
  process.env.STATS_DIAGNOSTICS = "1";
  process.env.PUBLIC_BASE_URL = "https://example.invalid/beta/";
  t.after(() => {
    for (const key of ["STATS_DIAGNOSTICS", "PUBLIC_BASE_URL"]) {
      if (prior[key] === undefined) delete process.env[key];
      else process.env[key] = prior[key];
    }
  });
  const { createUpstreamHandler } = await import("../upstream-handler.mjs");
  const logs = [];
  t.mock.method(console, "info", line => logs.push(JSON.parse(line)));
  const handle = createUpstreamHandler({
    upstream: "https://example.invalid", upstreamTimeoutMs: 2000,
    resolveCacheGet: () => null, resolveCacheSet() {},
  });
  const fetch = t.mock.method(globalThis, "fetch", async () =>
    Response.json({ resolved: { PRIVATE: { foo: 1 } } }));
  async function get(hops, disconnected = false) {
    const response = Object.assign(new EventEmitter(), {
      headers: {}, setHeader(k, v) { this.headers[k] = v; },
      writeHead(status, headers) { this.status = status; Object.assign(this.headers, headers); },
      end(body) { this.body = JSON.parse(body); },
    });
    const job = handle({}, response, new URL("https://example.invalid/api/resolve-hops?hops=" + hops), {});
    if (disconnected) response.emit("close");
    await job;
    return response;
  }
  const [a, b] = await Promise.all([get("PRIVATE"), get("PRIVATE")]);
  assert.equal(fetch.mock.callCount(), 1);
  assert.equal(a.status, 200);
  assert.deepEqual(a.body, b.body);
  assert.match(a.headers["Server-Timing"], /waitAll;dur=/);
  const cached = await get("PRIVATE");
  assert.deepEqual(cached.body, a.body);
  assert.doesNotMatch(cached.headers["Server-Timing"], /waitAll/);
  assert.equal(fetch.mock.callCount(), 1);
  assert.equal((await get("MISS")).headers["X-Data-Partial"], "1");
  fetch.mock.mockImplementation(async () => { throw new DOMException("PRIVATE", "TimeoutError"); });
  assert.equal((await get("PRIVATE,MISS")).headers["X-Data-Stale"], "1");
  assert.equal((await get("MISS")).status, 502);
  assert.equal((await get("MISS", true)).status, undefined);
  assert.deepEqual(logs.slice(-4).map(x => x.outcome), ["partial", "stale-partial", "error", "disconnected"]);
  assert.equal(logs.at(-2).timeout, true);
  assert.ok(!JSON.stringify(logs).includes("PRIVATE"));
});

test("late join shares the batch, visible route retains its own resolver wait", async () => {
  const routes = createRouteMetrics(new EventTarget(), fn => fn());
  let reply;
  const get = () => new Promise(resolve => { reply = resolve; });
  const resolve = createHopResolver({ prefixCache: new Map(), prefixCacheAt: new Map() }, get, { routes, hit() {} });
  const first = routes.start();
  const second = routes.start();
  const a = resolve(["AA"], { archive: true, token: first });
  const b = resolve(["AA"], { live: true, token: second });
  reply(Response.json({ resolved: {} }, { headers: {
    "Server-Timing": "queue;dur=1.5, total;dur=12, secret;dur=66, body;dur=NaN",
    "X-Data-Partial": "1",
  } }));
  await Promise.all([a, b]);
  assert.equal(first.batch, second.batch);
  assert.equal(second.batch.source, "archive");
  assert.equal(second.batch.total, 12);
  assert.ok(second.resolverWait >= 0);
  routes.presented("live", second, () => true);
  const text = routes.lines().join("\n");
  assert.match(text, /queue\s+1 \/ 1.5/);
  assert.match(text, /live max .*12.0/);
  assert.match(text, /partial 1/);
  assert.doesNotMatch(text, /secret|NaN/);
});

test("capacity time only accrues while both client slots are occupied", async t => {
  let clock = 0;
  t.mock.method(performance, "now", () => clock);
  const routes = createRouteMetrics(new EventTarget(), fn => fn());
  const replies = [];
  const get = () => new Promise(resolve => replies.push(() => resolve(Response.json({ resolved: {} }))));
  const resolve = createHopResolver({ prefixCache: new Map(), prefixCacheAt: new Map() }, get, { routes, hit() {} });
  const first = resolve(["A"]);
  const second = resolve(["B"]);
  clock = 10;
  const token = routes.start();
  const last = resolve(["C"], { token });
  assert.equal(replies.length, 2);
  clock = 25;
  replies[0]();
  await first;
  assert.equal(replies.length, 3);
  replies[1]();
  replies[2]();
  await Promise.all([second, last]);
  assert.equal(token.batch.capacity, 15);
  assert.equal(token.batch.batch, 15);
});

test("resolver samples roll over and timeout counts survive", () => {
  const { resolver } = createRouteMetrics(new EventTarget(), () => {});
  for (let i = 0; i <= 1000; i++) {
    resolver.record({ start: 0, queued: 0, received: i, end: i,
      error: i ? null : { name: "TimeoutError" }, response: i ? { ok: true } : null });
  }
  const text = resolver.lines().join("\n");
  assert.match(text, /http\s+1000 \/ 500.0 \/ 950.0 \/ 1000.0/);
  assert.match(text, /Slow 1 · errors 1 · timeout 1/);
});
