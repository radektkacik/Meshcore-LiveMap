import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import test from "node:test";

function responseHarness() {
  return Object.assign(new EventEmitter(), {
    headers: {},
    setHeader(key, value) { this.headers[key] = value; },
    writeHead(status, headers) {
      this.status = status;
      Object.assign(this.headers, headers);
    },
    end(body) { this.body = JSON.parse(body.toString("utf8")); },
  });
}

test("negative hop cache expires after a minute while resolved hops stay cached", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: 1_800_000_000_000 });
  const { createUpstreamHandler } = await import("../upstream-handler.mjs");
  const fetchCalls = [];
  t.mock.method(globalThis, "fetch", async (url) => {
    fetchCalls.push(String(url));
    if (fetchCalls.length === 1) {
      return Response.json({ resolved: {
        "24F4": { name: null, candidates: [], confidence: "no_match" },
        "B1B5": { name: null, ambiguous: true, candidates: [
          { name: "Y-Repeater", pubkey: "b1b5b7", lat: 49.52, lon: 17.57 },
          { name: "ledhuj.repeater", pubkey: "b1b5c0", lat: 50.53, lon: 16.23 },
        ], confidence: "ambiguous" },
        "C170": { name: "panoramka", candidates: [{ name: "panoramka", pubkey: "c17067", lat: 49.83, lon: 18.16 }], confidence: "unique_prefix" },
      } });
    }
    return Response.json({ resolved: {
      "24F4": { name: "Yagi_z_tiskarny", candidates: [{ name: "Yagi_z_tiskarny", pubkey: "24f4d0", lat: 49.700748, lon: 18.35388 }], confidence: "unique_prefix" },
    } });
  });
  const handle = createUpstreamHandler({
    upstream: "https://example.invalid", upstreamTimeoutMs: 2000,
    resolveCacheGet: () => null, resolveCacheSet() {},
  });
  async function get(hops) {
    const response = responseHarness();
    await handle({}, response, new URL(`https://example.invalid/api/resolve-hops?hops=${hops}`), {});
    return response;
  }

  const first = await get("24F4,B1B5,C170");
  assert.equal(first.status, 200);
  assert.equal(first.body.resolved["24F4"].confidence, "no_match");
  assert.equal(fetchCalls.length, 1);

  t.mock.timers.tick(59_999);
  const cached = await get("24F4,B1B5,C170");
  assert.equal(fetchCalls.length, 1);
  assert.equal(cached.body.resolved["24F4"].confidence, "no_match");
  assert.equal(cached.body.resolved.B1B5.candidates.length, 2);
  assert.equal(cached.body.resolved.C170.name, "panoramka");

  t.mock.timers.tick(1);
  const refreshed = await get("24F4,B1B5,C170");
  assert.equal(fetchCalls.length, 2);
  assert.equal(new URL(fetchCalls[1]).searchParams.get("hops"), "24F4");
  assert.equal(refreshed.body.resolved["24F4"].name, "Yagi_z_tiskarny");
  assert.equal(refreshed.body.resolved.B1B5.candidates.length, 2);
  assert.equal(refreshed.body.resolved.C170.name, "panoramka");
  assert.equal(refreshed.headers["X-Data-Partial"], undefined);

  t.mock.timers.tick(60_001);
  const stillCached = await get("24F4,B1B5,C170");
  assert.equal(fetchCalls.length, 2);
  assert.equal(stillCached.body.resolved["24F4"].name, "Yagi_z_tiskarny");
});
