import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  buildWatchAlertMessages,
  createWatchAlertStore,
  createWatchedNodeAlerts,
} from "../watch-alerts.mjs";

const KEY_A = "a".repeat(64).toUpperCase();
const KEY_B = "b".repeat(64).toUpperCase();
const KEY_C = "c".repeat(64).toUpperCase();

test("watch alert store persists watched keys and their alert state", () => {
  const directory = mkdtempSync(join(tmpdir(), "meshcore-watch-"));
  const store = createWatchAlertStore(join(directory, "watch.sqlite"));
  try {
    assert.equal(store.initialized(), false);
    assert.deepEqual(store.replace([KEY_B.toLowerCase(), "invalid", KEY_A, KEY_A], 100), [KEY_A, KEY_B]);
    assert.equal(store.initialized(), true);
    assert.equal(store.count(), 2);
    store.saveStates([{
      nodeKey: KEY_B,
      firmware: "v1.2.3",
      firmwareFrom: "v1.2.2",
      firmwareAt: 110,
      alertSignature: "warning:battery_warn",
      alertSince: 120,
      notifiedAt: 130,
      alertSeverity: "warning",
      reasonsJson: JSON.stringify([{ code: "battery_warn" }]),
    }]);
    store.replace([KEY_B], 200);
    assert.deepEqual(store.list(), [KEY_B]);
    const state = store.states().get(KEY_B);
    assert.equal(state.firmware, "v1.2.3");
    assert.equal(state.firmwareFrom, "v1.2.2");
    assert.equal(state.alertSignature, "warning:battery_warn");
    assert.equal(state.notifiedAt, 130);
    assert.equal(store.states().has(KEY_A), false);
  } finally {
    store.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test("watched node alerts fire once, repeat, update and recover", async () => {
  let clock = Date.UTC(2026, 11, 20, 8, 0);
  const store = createWatchAlertStore(":memory:");
  store.replace([KEY_A], clock);
  const messages = [];
  const node = (health) => ({
    public_key: KEY_A.toLowerCase(),
    name: "Rip 5",
    role: "repeater",
    last_seen: new Date(clock - 60_000).toISOString(),
    health: { firmware: "v1.0.0", stale: false, ...health },
  });
  let nodes = [node({ batteryStatus: "critical", batteryMv: 3290 })];
  const alerts = createWatchedNodeAlerts({
    store,
    getNodes: async () => nodes,
    notify: async (message) => { messages.push(message); return true; },
    repeatMs: 60_000,
    now: () => clock,
  });
  try {
    assert.deepEqual(await alerts.check(), { checked: 1, alerts: 1, recoveries: 0, sent: 1 });
    assert.equal(messages.length, 1);
    assert.match(messages[0], /Hlídaný nod vyžaduje pozornost/);
    assert.match(messages[0], /Rip 5 \[AAAAAAAA\]/);
    assert.match(messages[0], /Kritická baterie \(3,29 V\)/);

    assert.equal((await alerts.check()).alerts, 0);
    assert.equal(messages.length, 1, "unchanged alert is not sent again");

    clock += 60_000;
    assert.equal((await alerts.check()).alerts, 1);
    assert.equal(messages.length, 2);
    assert.match(messages[1], /\(připomenutí\)/);

    nodes = [node({ batteryStatus: "critical", batteryMv: 3290, resetReason: "watchdog" })];
    clock += 1_000;
    assert.equal((await alerts.check()).alerts, 1);
    assert.equal(messages.length, 3);
    assert.match(messages[2], /Restart watchdogem/);
    assert.doesNotMatch(messages[2], /připomenutí/);

    nodes = [node({ batteryStatus: "ok", batteryMv: 4100 })];
    clock += 1_000;
    assert.deepEqual(await alerts.check(), { checked: 1, alerts: 0, recoveries: 1, sent: 1 });
    assert.equal(messages.length, 4);
    assert.match(messages[3], /Hlídaný nod je opět v pořádku/);

    assert.equal((await alerts.check()).sent, 0);
    assert.equal(messages.length, 4);
  } finally {
    store.close();
  }
});

test("watched node alerts detect firmware changes and expire them", async () => {
  let clock = Date.UTC(2026, 11, 20, 8, 0);
  const store = createWatchAlertStore(":memory:");
  store.replace([KEY_A], clock);
  const messages = [];
  let firmware = "v1.0.0";
  const nodes = [{
    public_key: KEY_A,
    name: "Rip 6",
    role: "repeater",
    last_seen: new Date(clock - 60_000).toISOString(),
    health: { firmware, batteryStatus: "ok", batteryMv: 4100, stale: false },
  }];
  const alerts = createWatchedNodeAlerts({
    store,
    getNodes: async () => nodes,
    notify: async (message) => { messages.push(message); return true; },
    firmwareTtlMs: 120_000,
    now: () => clock,
  });
  try {
    assert.equal((await alerts.check()).sent, 0, "first observation only stores the baseline");
    clock += 60_000;
    firmware = "v2.0.0";
    nodes[0].health.firmware = firmware;
    nodes[0].last_seen = new Date(clock - 60_000).toISOString();
    assert.equal((await alerts.check()).alerts, 1);
    assert.match(messages[0], /Změna firmware: v1\.0\.0 → v2\.0\.0/);
    assert.equal((await alerts.check()).alerts, 0);
    clock += 120_001;
    nodes[0].last_seen = new Date(clock - 60_000).toISOString();
    assert.equal((await alerts.check()).recoveries, 1);
    assert.match(messages[1], /opět v pořádku/);
  } finally {
    store.close();
  }
});

test("watched node alerts group multiple nodes and ignore unwatched or disabled alerts", async () => {
  let clock = Date.UTC(2026, 11, 20, 8, 0);
  const store = createWatchAlertStore(":memory:");
  store.replace([KEY_A, KEY_B], clock);
  const messages = [];
  const critical = (key, name) => ({
    public_key: key.toLowerCase(),
    name,
    role: "repeater",
    last_seen: new Date(clock - 60_000).toISOString(),
    health: { batteryStatus: "critical", batteryMv: 3200, stale: false },
  });
  const nodes = [critical(KEY_A, "První"), critical(KEY_B, "Druhý"), critical(KEY_C, "Nehlídaný")];
  const alerts = createWatchedNodeAlerts({
    store,
    getNodes: async () => nodes,
    notify: async (message) => { messages.push(message); return true; },
    now: () => clock,
  });
  try {
    const result = await alerts.check();
    assert.equal(result.alerts, 2);
    assert.equal(messages.length, 1);
    assert.match(messages[0], /Hlídané nody vyžadují pozornost/);
    assert.match(messages[0], /První/);
    assert.match(messages[0], /Druhý/);
    assert.doesNotMatch(messages[0], /Nehlídaný/);
    const disabled = createWatchedNodeAlerts({
      store,
      getNodes: async () => nodes,
      notify: async (message) => { messages.push(message); return true; },
      enabled: false,
      now: () => clock,
    });
    assert.deepEqual(await disabled.check(), { skipped: true });
    assert.equal(messages.length, 1);
  } finally {
    store.close();
  }
});

test("watch alert messages are chunked below the Telegram size limit", () => {
  const alerts = Array.from({ length: 80 }, (_, index) => ({
    key: String(index).padStart(8, "0").padEnd(64, "0"),
    node: { name: `Repeater ${index}` },
    severity: "critical",
    reasons: [{ code: "battery_critical", severity: "critical", battery: 3200 }],
  }));
  const messages = buildWatchAlertMessages({ alerts });
  assert.ok(messages.length > 1);
  for (const message of messages) {
    assert.ok(message.length <= 3800);
    assert.match(message, /Hlídané nody vyžadují pozornost/);
  }
  assert.ok(messages.some((message) => message.includes("(pokračování)")));
});

test("failed Telegram delivery is retried on the next check", async () => {
  const clock = Date.UTC(2026, 11, 20, 8, 0);
  const store = createWatchAlertStore(":memory:");
  store.replace([KEY_A], clock);
  let attempts = 0;
  const alerts = createWatchedNodeAlerts({
    store,
    getNodes: async () => [{
      public_key: KEY_A,
      name: "Rip 7",
      role: "repeater",
      last_seen: new Date(clock - 60_000).toISOString(),
      health: { batteryStatus: "critical", batteryMv: 3200, stale: false },
    }],
    notify: async () => {
      attempts += 1;
      return attempts > 1;
    },
    now: () => clock,
  });
  try {
    const first = await alerts.check();
    assert.equal(first.failed, 1);
    assert.equal(first.sent, 0);
    const second = await alerts.check();
    assert.equal(second.failed, undefined);
    assert.equal(second.sent, 1);
    const third = await alerts.check();
    assert.equal(third.sent, 0, "successful retry stores the notified state");
  } finally {
    store.close();
  }
});
