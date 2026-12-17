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

test("archive truncation status clears outside the archive and respects loading", () => {
  assert.equal(mapStatusKey({ routeWindowMs: 900000, archiveTruncated: true }), "map.archiveLimited");
  assert.equal(mapStatusKey({ routeWindowMs: 900000, archiveTruncated: true, archiveLoading: true }), "map.preparingArchive");
  assert.equal(mapStatusKey({ routeWindowMs: 0, archiveTruncated: true }), null);
});
