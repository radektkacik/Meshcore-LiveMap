import assert from "node:assert/strict";
import test from "node:test";
import { createHopResolver } from "../src/hop-resolver.js";
import { createRouteMetrics } from "../src/perf.js";

const live = { live: true };
const prefixes = count => Array.from({ length: count }, (_, i) => i.toString(16).padStart(4, "0"));

function setup(t, routes) {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 1_800_000_000_000 });
  const state = { prefixCache: new Map(), prefixCacheAt: new Map() };
  const calls = [];
  const hits = {};
  const resolve = createHopResolver(state, url => new Promise((reply, reject) => {
    const hops = new URL(url, "http://localhost").searchParams.get("hops").split(",");
    calls.push({ hops, reply, reject, ok: (resolved = {}) => reply(Response.json({ resolved })) });
  }), { routes, hit(key) { hits[key] = (hits[key] ?? 0) + 1; } });
  return { ...state, calls, hits, resolve, tick: ms => t.mock.timers.tick(ms) };
}

test("overlapping live packets share a deadline, in-flight request and warm cache", async t => {
  const { calls, hits, resolve, tick } = setup(t);
  const a = resolve(["AA", "BB", "AA"], live);
  tick(49);
  const b = resolve(["BB", "CC"], live);
  assert.equal(calls.length, 0);
  tick(1);
  assert.deepEqual(calls[0].hops, ["AA", "BB", "CC"]);
  const c = resolve(["AA"], live);
  calls[0].ok({ AA: { candidates: [] } });
  await Promise.all([a, b, c]);
  await resolve(["AA", "BB", "CC"], live);
  assert.equal(calls.length, 1);
  assert.equal(hits["resolver shared"], 2);
  assert.equal(hits["resolver cache"], 3);
});

test("full live batches skip the timer and partial tails retain the deadline", async t => {
  const { calls, resolve, tick } = setup(t);
  const result = resolve(prefixes(81), live);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].hops.length, 80);
  calls[0].ok();
  tick(50);
  assert.deepEqual(calls[1].hops, ["0050"]);
  calls[1].ok();
  await result;
});

test("archive begins immediately, live hops take priority when a slot opens", async t => {
  const { calls, resolve } = setup(t);
  const archive = resolve(prefixes(321));
  const packet = resolve(["0140", "FFFF"], live);
  assert.equal(calls.length, 2);
  const first = resolve(["0000"]);
  calls[0].ok();
  await first;
  assert.equal(calls.length, 3);
  assert.deepEqual(calls[2].hops.slice(0, 2), ["0140", "FFFF"]);
  calls[2].ok();
  await packet;
  calls[1].ok();
  calls[3].ok();
  await new Promise(done => setImmediate(done));
  calls[4].ok();
  await archive;
  assert.deepEqual(calls.map(c => c.hops.length), [80, 80, 80, 80, 2]);
  assert.equal(new Set(calls.flatMap(c => c.hops)).size, 322);
});

test("429 releases unsent work, preserves active joins and honors the longest Retry-After", async t => {
  const { calls, resolve, tick, hits, prefixCache } = setup(t);
  const archive = resolve(prefixes(201));
  const queued = resolve(["FFFF"], live);
  calls[0].reply(new Response(null, { status: 429, headers: { "Retry-After": "9" } }));
  await queued;
  const joined = resolve(["0050"], live);
  assert.equal(hits["resolver shared"], 1);
  calls[1].reply(new Response(null, { status: 503, headers: { "Retry-After": "1" } }));
  await Promise.all([joined, archive]);
  assert.equal(prefixCache.size, 0);
  assert.equal(hits["resolver 429"], 1);
  tick(8999);
  await resolve(["FFFF"]);
  assert.equal(calls.length, 2);
  tick(1);
  const retry = resolve(["FFFF"]);
  calls[2].ok();
  await retry;
});

test("failed requests do not poison cache or keep pending entries", async t => {
  const { calls, resolve, tick, prefixCache } = setup(t);
  const first = resolve(["AA"]);
  calls[0].reject(new Error("offline"));
  await first;
  tick(4999);
  await resolve(["AA"]);
  assert.equal(calls.length, 1);
  tick(1);
  const next = resolve(["AA"]);
  calls[1].reply(new Response("invalid"));
  await next;
  assert.equal(prefixCache.size, 0);
  tick(5000);
  const last = resolve(["AA"]);
  calls[2].ok();
  await last;
});

test("only negative entries expire after 120 seconds, eviction removes both keys", async t => {
  const { calls, resolve, tick, prefixCache, prefixCacheAt } = setup(t);
  const initial = resolve(["AA", "BB"]);
  calls[0].ok({ AA: { candidates: [{ pubkey: "AA", lat: 50, lon: 14 }] } });
  await initial;
  tick(120000);
  await resolve(["AA", "BB"]);
  tick(1);
  const retry = resolve(["AA", "BB"]);
  assert.deepEqual(calls[1].hops, ["BB"]);
  calls[1].ok();
  await retry;
  for (const prefix of prefixes(4998)) {
    prefixCache.set(prefix, {});
    prefixCacheAt.set(prefix, Date.now());
  }
  const last = resolve(["CC"]);
  calls[2].ok();
  await last;
  assert.equal(prefixCache.size, 5000);
  assert.equal(prefixCache.has("AA"), false);
  assert.equal(prefixCacheAt.has("AA"), false);
});

test("empty no_match answers use the negative TTL and allow later resolution", async t => {
  const { calls, resolve, tick, prefixCache } = setup(t);
  const first = resolve(["AA", "BB"]);
  calls[0].ok({
    AA: { name: null, candidates: [], confidence: "no_match" },
    BB: { name: "X", candidates: [{ pubkey: "BB", lat: 50, lon: 14 }], confidence: "unique_prefix" },
  });
  await first;
  assert.equal(prefixCache.get("AA"), null);
  tick(120001);
  const second = resolve(["AA", "BB"]);
  assert.deepEqual(calls[1].hops, ["AA"]);
  calls[1].ok({ AA: { name: "Nový", candidates: [{ pubkey: "AA", lat: 49.7, lon: 18.3 }], confidence: "unique_prefix" } });
  await second;
  assert.equal(prefixCache.get("AA").name, "Nový");
});

test("mixed HTTP attribution freezes at dispatch while prefix hits follow the caller", async t => {
  const routes = createRouteMetrics(new EventTarget(), () => {});
  const { live: stream, archive, mixed, other } = routes.counters;
  const { calls, resolve } = setup(t, routes);
  const a = resolve(["AA", "BB", "AA"], live);
  const b = resolve(["AA", "CC"], { archive: true });
  assert.equal(mixed.requests, 1);
  assert.equal(stream.prefixes, 2);
  assert.equal(archive.shared, 1);
  calls[0].ok();
  await Promise.all([a, b]);
  await resolve(["AA"], { archive: true });
  assert.equal(archive.cache, 1);
  const c = resolve(["DD"]);
  const d = resolve(["DD"], live);
  calls[1].reply(new Response(null, { status: 429 }));
  await Promise.all([c, d]);
  await resolve(["EE"], live);
  assert.equal(other.requests, 1);
  assert.equal(other.limited, 1);
  assert.equal(stream.shared, 1);
  assert.equal(stream.skipped, 1);
  assert.equal(stream.requests + archive.requests, 0);
  assert.match(routes.lines().join("\n"), /other\s+1 \/ 1 \(100.0%\)/);
  assert.equal(mixed.requests, 1);
});
