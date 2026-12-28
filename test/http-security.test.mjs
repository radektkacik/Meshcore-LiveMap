import { createStatsRefresh, statsFailure } from "../stats-refresh.mjs";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import test from "node:test";
import { createHttpRequestHandler } from "../http-server.mjs";
import { createTurnstile } from "../turnstile.mjs";

async function withServer(runtime, run) {
  const handler = createHttpRequestHandler({
    getNodesCache: () => null,
    getStatsCache: () => null,
    securityHeaders: {},
    requestBase: "http://localhost",
    writeAllowedHosts: new Set(["127.0.0.1"]),
    writeAllowedOrigins: new Set(["https://mapa.meshcore.cz"]),
    clientIp: (request) => request.socket.remoteAddress,
    sendJson: (response, status, body, headers = {}) => {
      response.writeHead(status, { "Content-Type": "application/json", ...headers });
      response.end(JSON.stringify(body));
    },
    ...runtime,
  });
  const server = createServer((request, response) => {
    void handler(request, response).catch(() => response.writeHead(500).end());
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    await run(`http://127.0.0.1:${server.address().port}`);
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
}

test("enabled Turnstile rejects spoofed-origin writes without touching the data store", async () => {
  let writes = 0;
  const turnstile = createTurnstile({
    enabled: true, siteKey: "site", secretKey: "secret", hostname: "mapa.meshcore.cz",
    fetchImpl: async () => ({ ok: true, json: async () => ({ success: true, hostname: "mapa.meshcore.cz", action: "map_write" }) }),
  });
  await withServer({
    turnstile,
    checkNodeInfo: () => ({ ok: true }),
    readBody: async () => JSON.stringify({ key: "a".repeat(64), text: "Testovací info" }),
    nodeInfoStore: { submit: () => { writes += 1; return { status: "published", info: {} }; } },
    notifyNodeInfo: () => {},
  }, async (base) => {
    const rejected = await fetch(`${base}/api/node-info`, { method: "POST", headers: { Origin: "https://mapa.meshcore.cz" } });
    assert.equal(rejected.status, 403);
    assert.equal(writes, 0);
    const accepted = await fetch(`${base}/api/node-info`, {
      method: "POST", headers: { Origin: "https://mapa.meshcore.cz", "X-Turnstile-Token": "verified-once" },
    });
    assert.equal(accepted.status, 200);
    assert.equal(writes, 1);
    const config = await fetch(`${base}/api/security/config`).then((response) => response.json());
    assert.deepEqual(config, { enabled: true, siteKey: "site" });
  });
});

test("SSE per-IP capacity rejects an extra connection and releases it after disconnect", async () => {
  const streams = new Set();
  await withServer({
    turnstile: createTurnstile(),
    checkLiveRead: () => ({ ok: true }),
    packetStreams: streams,
    maxPacketStreams: 100,
    maxPacketStreamsPerIp: 1,
    visitStore: { recordVisit: () => {}, updatePeak: () => {} },
    broadcastStatus: () => { for (const stream of streams) stream.response.write("event: status\ndata: {}\n\n"); },
  }, async (base) => {
    const headers = { Origin: "https://mapa.meshcore.cz" };
    const first = await fetch(`${base}/events/packets?replay=0`, { headers });
    assert.equal(first.status, 200);
    assert.equal(streams.size, 1);
    const second = await fetch(`${base}/events/packets?replay=0`, { headers });
    assert.equal(second.status, 429);
    assert.equal(second.headers.get("retry-after"), "60");
    await first.body.cancel();
    for (let tries = 0; streams.size && tries < 50; tries += 1) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    assert.equal(streams.size, 0);
    const third = await fetch(`${base}/events/packets?replay=0`, { headers });
    assert.equal(third.status, 200);
    await third.body.cancel();
  });
});

test("concurrent stats readers share the cold fetch and retain local and stale fallbacks", async () => {
  let now = 0;
  let cache;
  let calls = 0;
  let local = true;
  const refresh = createStatsRefresh({
    periodicMs: 0, random: () => 0, now: () => now,
    collect: async () => {
      calls++;
      if (calls === 1) return statsFailure(true);
      await new Promise(resolve => setTimeout(resolve, 50));
      cache = { at: Date.now(), body: '{"packetsLastHour":42}' };
      return { status: 200, body: cache.body, contentType: "application/json" };
    },
  });
  await withServer({
    turnstile: createTurnstile(),
    allowedApiPaths: ["/api/stats"],
    statsTimeoutMs: 1000, statsSoftTtlMs: 60000,
    getStatsCache: () => cache, statsCacheFresh: () => Boolean(cache),
    refreshStatsCache: refresh.refresh,
    sendStatsCache: (res, stale) => {
      if (stale) res.setHeader("X-Data-Stale", "1");
      res.end(cache.body);
    },
    sendStatsFallback: res => {
      if (!local) return false;
      res.writeHead(200, { "X-Data-Stale": "1", "X-Data-Source": "local" });
      res.end('{"partial":true,"packetsLastHour":17}');
      return true;
    },
  }, async base => {
    const get = () => fetch(base + "/api/stats");
    const fallback = await get();
    assert.equal(fallback.headers.get("X-Data-Source"), "local");
    assert.equal(fallback.headers.get("X-Data-Stale"), "1");
    assert.equal((await fallback.json()).partial, true);
    local = false;
    const timeout = await get();
    assert.equal(timeout.status, 504);
    assert.deepEqual(await timeout.json(), { error: "Analyzer API timed out" });
    assert.equal(calls, 1);
    now = 15000;
    const readers = await Promise.all(Array.from({ length: 20 }, get));
    for (const response of readers) {
      assert.equal(response.status, 200);
      assert.equal((await response.json()).packetsLastHour, 42);
    }
    assert.equal(calls, 2);
    cache.at = Date.now() - 61000;
    const stale = await get();
    assert.equal(stale.headers.get("X-Data-Stale"), "1");
    assert.equal((await stale.json()).packetsLastHour, 42);
    assert.equal(calls, 3);
    await refresh.refresh();
    refresh.stop();
  });
});

test("public API dispatch preserves exact paths, method checks and response headers", async () => {
  await withServer({
    turnstile: { enabled: false },
    allowedApiPaths: [],
    securityHeaders: { "X-Content-Type-Options": "nosniff" },
    photoAutoApprove: false,
    visitStore: { report: (_at, days) => ({ days }) },
  }, async base => {
    for (const [path, method, status] of [
      ["/api/node-info", "GET", 400],
      ["/api/node-info/delete", "GET", 405],
      ["/api/node-info/delete-request", "GET", 405],
      ["/api/comments/count", "POST", 405],
      ["/api/feedback/public", "POST", 405],
      ["/api/packet-history", "POST", 405],
      ["/api/terrain/2/4/0.png", "GET", 400],
      ["/api/terrain/2/1/1.png", "POST", 405],
      ["/api/photos/config", "HEAD", 200],
      ["/api/photos/config/extra", "GET", 404],
      ["/api/photos-other", "GET", 404],
      ["/api/node-health/", "GET", 404],
      ["/api/feedback/unknown", "GET", 404],
      ["/api/unknown", "GET", 404],
    ]) {
      const response = await fetch(base + path, { method });
      assert.equal(response.status, status, method + " " + path);
      assert.equal(response.headers.get("x-content-type-options"), "nosniff");
      if (method === "HEAD") assert.equal(await response.text(), "");
      else await response.arrayBuffer();
    }
    const report = await fetch(base + "/api/visit-stats?days=999");
    assert.deepEqual(await report.json(), { days: 365 });
  });
});

test("origin checks precede dispatch and each read uses its own limiter", async () => {
  const calls = [];
  const block = name => () => {
    calls.push(name);
    return { ok: false, retryAfter: 17 };
  };
  await withServer({
    turnstile: { enabled: false },
    checkLiveRead: block("live"), checkPacketHistory: block("history"),
    checkNodeDetail: block("detail"), checkElevation: block("elevation"),
    checkPhotoList: block("photos"),
  }, async base => {
    const rejected = await fetch(base + "/api/recent", { headers: { Origin: "https://foreign.invalid" } });
    assert.equal(rejected.status, 403);
    assert.deepEqual(calls, []);
    for (const path of ["recent", "packet-history", "node-detail", "elevation", "photos/all"]) {
      const response = await fetch(base + "/api/" + path);
      assert.equal(response.status, 429, path);
      assert.equal(response.headers.get("retry-after"), "17");
      await response.arrayBuffer();
    }
    assert.deepEqual(calls, ["live", "history", "detail", "elevation", "photos"]);
  });
});
