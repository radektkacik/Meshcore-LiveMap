import test from "node:test";
import assert from "node:assert/strict";
import { createUpstreamCaches } from "../upstream-caches.mjs";

function setup(t) {
  t.mock.timers.enable({ apis: ["Date"], now: 1_800_000_000_000 });
  return createUpstreamCaches({
    upstream: "https://example.invalid",
    resolveCacheLimit: 2, resolveCacheTtlMs: 1000,
    nodeDetailCacheLimit: 2, nodeDetailTtlMs: 300_000, nodeDetailTimeoutMs: 1000,
  });
}

test("resolver counts live entries and evicts by last write", t => {
  const cache = setup(t);
  for (const key of ["A", "B", "A", "C"]) cache.resolveCacheSet(key, key, "text/plain");
  assert.equal(cache.resolveSize, 2);
  assert.equal(cache.resolveCacheGet("B"), null);
  t.mock.timers.tick(1000);
  assert.equal(cache.resolveCacheGet("A").body, "A");
  t.mock.timers.tick(1);
  assert.equal(cache.resolveCacheGet("A"), null);
  assert.equal(cache.resolveSize, 1);
});

test("partial node details expire early and survive an upstream outage", async t => {
  const cache = setup(t);
  let offline = false;
  const fetchMock = t.mock.method(globalThis, "fetch", async url => {
    if (offline || url.endsWith("/paths")) throw new Error("offline");
    return Response.json({ ok: true });
  });
  const first = await cache.fetchNodeDetail("A");
  assert.equal(first.data.partial, true);
  assert.equal(first.stale, false);
  offline = true;
  t.mock.timers.tick(60_000);
  assert.deepEqual(await cache.fetchNodeDetail("A"), first);
  assert.equal(fetchMock.mock.callCount(), 5);
  t.mock.timers.tick(1);
  assert.deepEqual(await cache.fetchNodeDetail("A"), { data: first.data, stale: true });
  assert.equal(fetchMock.mock.callCount(), 10);
  await assert.rejects(cache.fetchNodeDetail("B"), /unavailable/);
});
