import assert from "node:assert/strict";
import test from "node:test";
import { createPacketRoutes } from "../packet-routes.mjs";
import { mapStatusKey } from "../src/app-state.js";

test("history reports truncation only when another row exists", async () => {
  for (const available of [1, 2, 3]) {
    const rows = Array.from({ length: available }, (_, id) => ({ id }));
    let body;
    const routes = createPacketRoutes({
      packetStore: { querySince(since, limit) {
        assert.equal(since, 123);
        assert.equal(limit, 3);
        return rows.slice(0, limit);
      } },
      historyRowToPacket: row => row,
    }, () => true);
    await routes["/api/history"]({ method: "GET" }, {
      writeHead(status) { assert.equal(status, 200); },
      end(value) { body = JSON.parse(value); },
    }, new URL("https://example.invalid/api/history?since=123&limit=2"));
    assert.deepEqual(body.packets, rows.slice(0, 2));
    assert.equal(body.count, Math.min(available, 2));
    assert.equal(body.truncated, available > 2);
  }
});

test("history applies the end of a custom period before its limit", async () => {
  let received;
  const routes = createPacketRoutes({
    packetStore: { querySince(...args) { received = args; return []; } },
    historyRowToPacket: row => row,
  }, () => true);
  await routes["/api/history"]({ method: "GET" }, {
    writeHead(status) { assert.equal(status, 200); },
    end() {},
  }, new URL("https://example.invalid/api/history?since=123&until=456&limit=2"));
  assert.deepEqual(received, [123, 3, 456]);
});

test("network overview validates the window and returns packet and resource summaries", async () => {
  let received;
  let body;
  const routes = createPacketRoutes({
    packetStore: {
      overview(since, until) {
        received = [since, until];
        return { total: 3, uniqueHashes: 2, observers: 1, byType: [{ type: 5, count: 3 }], snr: { samples: 1, avg: 5, min: 5, max: 5 }, hops: { samples: 1, avg: 2, min: 2, max: 2 } };
      },
    },
    healthPayload: () => ({
      mqtt: { enabled: true, connected: true },
      caches: { nodes: { ageSec: 1, present: true, stale: false }, stats: { ageSec: 2, present: true, stale: false } },
      packets: { stored: 42 },
    }),
    sendJson(response, status, payload) {
      response.writeHead(status);
      response.end(JSON.stringify(payload));
    },
  }, () => true);
  await routes["/api/network-overview"]({ method: "GET" }, {
    writeHead(status) { assert.equal(status, 200); return this; },
    end(value) { body = JSON.parse(value); },
  }, new URL("https://example.invalid/api/network-overview?hours=6&until=5000"));
  assert.equal(received[1], 5000);
  assert.equal(received[1] - received[0], 6 * 3_600_000);
  assert.equal(body.hours, 6);
  assert.equal(body.packets.total, 3);
  assert.equal(body.resources.mqtt.connected, true);
  assert.equal(body.resources.storedPackets, 42);
});

test("network overview accepts fractional hours for short comparison windows", async () => {
  let received;
  const routes = createPacketRoutes({
    packetStore: {
      overview(since, until) {
        received = [since, until];
        return { total: 0, uniqueHashes: 0, observers: 0, byType: [], snr: {}, hops: {} };
      },
    },
    sendJson(response, status, payload) {
      response.writeHead(status);
      response.end(JSON.stringify(payload));
    },
  }, () => true);
  await routes["/api/network-overview"]({ method: "GET" }, {
    writeHead() { return this; },
    end() {},
  }, new URL("https://example.invalid/api/network-overview?hours=0.25&until=5000"));
  assert.equal(received[1], 5000);
  assert.equal(received[1] - received[0], 15 * 60_000);
});

test("network overview rejects unsupported methods", async () => {
  let status;
  const routes = createPacketRoutes({ packetStore: { overview() { throw new Error("must not run"); } } }, () => true);
  await routes["/api/network-overview"]({ method: "POST" }, {
    writeHead(code) { status = code; return this; },
    end() {},
  }, new URL("https://example.invalid/api/network-overview"));
  assert.equal(status, 405);
});

test("archive truncation status clears outside the archive and respects loading", () => {
  assert.equal(mapStatusKey({ routeWindowMs: 900000, archiveTruncated: true }), "map.archiveLimited");
  assert.equal(mapStatusKey({ routeWindowMs: 900000, archiveTruncated: true, archiveLoading: true }), "map.preparingArchive");
  assert.equal(mapStatusKey({ routeWindowMs: 0, archiveTruncated: true }), null);
});
