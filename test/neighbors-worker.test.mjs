import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createPacketStore } from "../packet-store.mjs";
import { createNeighborsClient } from "../neighbors-client.mjs";

test("neighbors worker reads the archive and shares concurrent lookups", async (t) => {
  const directory = mkdtempSync(join(tmpdir(), "meshcore-neighbors-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const path = join(directory, "packets.sqlite");
  const key = "a".repeat(64);
  const neighbor = "b".repeat(64);
  const now = Date.now();
  const store = createPacketStore(path);
  const row = {
    hash: "packet", observer_id: "observer", observed_at: now,
    payload_type: null, route_type: null, path_hash_bytes: null, path_json: "[]",
    resolved_path: JSON.stringify([key, neighbor]), observer_name: null,
    observer_iata: null, scope_name: null, snr: null, rssi: null,
    decoded_json: null, raw_hex: null,
  };
  store.record([row, { ...row, hash: "old", observed_at: now - 90_000_000 }]);
  store.close();
  const getNeighbors = createNeighborsClient(path);
  const lookup = getNeighbors(key);
  assert.equal(getNeighbors(key), lookup);
  assert.deepEqual(await lookup, [{ key: neighbor, count: 1, lastAt: now }]);
});
