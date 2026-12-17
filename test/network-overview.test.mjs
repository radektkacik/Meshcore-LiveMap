import assert from "node:assert/strict";
import test from "node:test";
import {
  packetTypeLabel,
  summarizeNodes,
  summarizeObservers,
} from "../src/network-overview.js";

test("network overview summaries count active nodes by role and observer availability", () => {
  const now = Date.parse("2026-12-17T12:00:00Z");
  const recent = "2026-12-17T11:30:00Z";
  const old = "2026-12-15T12:00:00Z";
  const nodes = [
    { role: "repeater", last_seen: recent },
    { role: "repeater", last_heard: recent },
    { role: "companion", last_seen: old },
    { role: "room", last_seen: recent },
    { role: "sensor", last_seen: old },
    { role: "unknown", last_seen: recent },
  ];
  const summary = summarizeNodes(nodes, now);
  assert.equal(summary.total, 6);
  assert.equal(summary.active, 4);
  assert.deepEqual(summary.activeRoles, { repeater: 2, companion: 0, room: 1, sensor: 0, unknown: 1 });
  assert.deepEqual(summary.roles, { repeater: 2, companion: 1, room: 1, sensor: 1, unknown: 1 });
  const observers = summarizeObservers([
    { id: "a" },
    { id: "b" },
    { id: "c" },
    { id: "d" },
  ], observer => ({ a: "online", b: "stale", c: "offline", d: "online" }[observer.id]));
  assert.deepEqual(observers, { total: 4, online: 2, stale: 1, offline: 1 });
  assert.equal(packetTypeLabel(5), "CHANNEL");
  assert.equal(packetTypeLabel("4"), "ADVERT");
  assert.equal(packetTypeLabel(42), "TYPE 42");
  assert.equal(packetTypeLabel(null), "—");
});
