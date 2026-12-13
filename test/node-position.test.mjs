import assert from "node:assert/strict";
import test from "node:test";
import { applyAdvertPosition, LIVE_POSITION_TTL_MS, mergeNodeSnapshot } from "../src/node-position.js";

const now = Date.UTC(2026, 11, 13, 16, 0);
const node = (overrides = {}) => ({
  public_key: "A".repeat(64),
  lat: 50,
  lon: 14,
  last_seen: "2026-12-13T15:00:00Z",
  last_heard: "2026-12-13T15:00:00Z",
  ...overrides,
});

test("a fresh live position wins over a stale API snapshot", () => {
  const existing = node({ livePositionAt: now, positionPacketAt: now - 60_000 });
  const stale = node({ lat: 49, lon: 13, last_seen: "2026-12-13T16:00:00Z" });
  const merged = mergeNodeSnapshot(existing, stale, { now });
  assert.equal(merged.lat, 50);
  assert.equal(merged.lon, 14);
  assert.equal(merged.livePositionAt, now);
  assert.equal(merged.positionPacketAt, now - 60_000);
  assert.equal(merged.last_seen, stale.last_seen, "newer API timestamps still apply");
});

test("an expired live position accepts the API snapshot and clears its guard", () => {
  const existing = node({ livePositionAt: now - LIVE_POSITION_TTL_MS - 1 });
  const merged = mergeNodeSnapshot(existing, node({ lat: 49, lon: 15 }), { now });
  assert.equal(merged.lat, 49);
  assert.equal(merged.lon, 15);
  assert.equal(merged.livePositionAt, 0);
  assert.equal(merged.positionPacketAt, 0);
});

test("matching API positions do not drop a fresh live guard", () => {
  const existing = node({ livePositionAt: now });
  const merged = mergeNodeSnapshot(existing, node({ lat: 50, lon: 14 }), { now });
  assert.equal(merged.livePositionAt, now);
  assert.equal(mergeNodeSnapshot(existing, node({ lat: 50, lon: 14 }), {
    now: now + LIVE_POSITION_TTL_MS + 1,
  }).livePositionAt, 0);
});

test("missing API coordinates and older timestamps do not erase known data", () => {
  const existing = node({
    lat: 50, lon: 14, livePositionAt: now,
    last_seen: "2026-12-13T16:00:00Z", last_heard: "2026-12-13T16:00:00Z",
  });
  const merged = mergeNodeSnapshot(existing, node({
    lat: undefined, lon: undefined, last_seen: "2026-12-13T15:30:00Z", last_heard: "2026-12-13T15:30:00Z",
  }), { now });
  assert.equal(merged.lat, 50);
  assert.equal(merged.lon, 14);
  assert.equal(merged.last_seen, existing.last_seen);
  assert.equal(merged.last_heard, existing.last_heard);
});

test("only live adverts move an existing node, and old packets are ignored", () => {
  const existing = node();
  assert.equal(applyAdvertPosition(existing, { lat: 49, lon: 13, live: false }), false);
  assert.equal(existing.lat, 50);
  assert.equal(applyAdvertPosition(existing, {
    lat: 49.5, lon: 13.5, packetAt: now, live: true, now,
  }), true);
  assert.equal(existing.lat, 49.5);
  assert.equal(existing.livePositionAt, now);
  assert.equal(applyAdvertPosition(existing, {
    lat: 48, lon: 12, packetAt: now - 60_000, live: true, now: now + 1,
  }), false);
  assert.equal(existing.lat, 49.5);
});

test("a snapshot may seed a node that has no position yet", () => {
  const created = { public_key: "B".repeat(64) };
  assert.equal(applyAdvertPosition(created, { lat: 49, lon: 16, packetAt: now - 1_000 }), true);
  assert.equal(created.lat, 49);
  assert.equal(created.lon, 16);
  assert.equal(created.livePositionAt, undefined);
  assert.equal(created.positionPacketAt, now - 1_000);
  assert.equal(applyAdvertPosition(created, { lat: 0, lon: 0, live: true }), false);
});
