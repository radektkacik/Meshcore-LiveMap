import assert from "node:assert/strict";
import test from "node:test";
import {
  ACTIVITY_DROP_MIN_BASELINE,
  analyzeNodeAttention,
  attentionReasonSignature,
  buildAttentionOverview,
  normalizeNodeKey,
  parseAttentionAcknowledgements,
  parseFirmwareBaseline,
  parseFirmwareChanges,
  parseWatchedNodes,
  recordFirmwareChanges,
  serializeAttentionAcknowledgements,
  serializeFirmwareBaseline,
  serializeFirmwareChanges,
  serializeWatchedNodes,
} from "../src/node-attention.js";

const now = Date.UTC(2026, 11, 19, 12);
const hour = 60 * 60 * 1000;
const key = suffix => suffix.repeat(64).slice(0, 64).toUpperCase();

test("attention acknowledgements round-trip and keep distinct findings apart", () => {
  const nodeKey = key("a");
  const warn = { code: "battery_warn", severity: "warning" };
  assert.equal(
    attentionReasonSignature(nodeKey.toLowerCase(), warn),
    attentionReasonSignature(nodeKey, warn),
  );
  assert.notEqual(
    attentionReasonSignature(nodeKey, warn),
    attentionReasonSignature(nodeKey, { code: "battery_critical", severity: "critical" }),
  );
  assert.notEqual(
    attentionReasonSignature(nodeKey, { code: "inactivity", severity: "info", lastActivity: 1 }),
    attentionReasonSignature(nodeKey, { code: "inactivity", severity: "info", lastActivity: 2 }),
  );
  const acknowledged = new Set([
    attentionReasonSignature(nodeKey, warn),
    attentionReasonSignature(nodeKey, { code: "firmware_changed", severity: "info", from: "v1", to: "v2", at: 5 }),
  ]);
  const restored = parseAttentionAcknowledgements(serializeAttentionAcknowledgements(acknowledged));
  assert.deepEqual([...restored].sort(), [...acknowledged].sort());
  assert.equal(parseAttentionAcknowledgements("{bad").size, 0);
  assert.deepEqual([...parseAttentionAcknowledgements('["", 4, "ok"]')], ["ok"]);
});

test("watchlist storage accepts valid keys and ignores damaged values", () => {
  const first = key("a");
  const second = key("b");
  assert.deepEqual([...parseWatchedNodes(JSON.stringify([first.toLowerCase(), "short", second, first]))], [first, second]);
  assert.deepEqual([...parseWatchedNodes(`${first.toLowerCase()}, ${second.toLowerCase()}`)], [first, second]);
  assert.deepEqual([...parseWatchedNodes("{not json")], []);
  assert.equal(normalizeNodeKey("short"), null);
  assert.equal(serializeWatchedNodes(new Set([second, first])), JSON.stringify([first, second].sort()));
});

test("firmware changes are detected after a stored baseline and expire from the overview", () => {
  const nodeKey = key("a");
  const first = recordFirmwareChanges([
    { public_key: nodeKey, health: { firmware: "v1.18.0" } },
  ], new Map(), new Map(), now);
  assert.equal(first.baselineChanged, true);
  assert.equal(first.changes.size, 0);
  assert.equal(serializeFirmwareBaseline(first.baseline), JSON.stringify({ [nodeKey]: "v1.18.0" }));

  const unchanged = recordFirmwareChanges([
    { public_key: nodeKey, health: { firmware: "v1.18.0" } },
  ], first.baseline, first.changes, now + hour);
  assert.equal(unchanged.baselineChanged, false);
  assert.equal(unchanged.changesChanged, false);

  const changed = recordFirmwareChanges([
    { public_key: nodeKey, health: { firmware: "v1.19.0" } },
  ], unchanged.baseline, unchanged.changes, now + 2 * hour);
  assert.equal(changed.baseline.get(nodeKey), "v1.19.0");
  assert.deepEqual(changed.changes.get(nodeKey), { from: "v1.18.0", to: "v1.19.0", at: now + 2 * hour });
  const restoredBaseline = parseFirmwareBaseline(serializeFirmwareBaseline(changed.baseline));
  const restoredChanges = parseFirmwareChanges(serializeFirmwareChanges(changed.changes));
  assert.equal(restoredBaseline.get(nodeKey), "v1.19.0");
  assert.deepEqual(restoredChanges.get(nodeKey), { from: "v1.18.0", to: "v1.19.0", at: now + 2 * hour });

  const expired = recordFirmwareChanges([], changed.baseline, changed.changes, now + 15 * 24 * hour);
  assert.equal(expired.changes.size, 0);
});

test("node attention reports battery, stale telemetry, restart, activity drop and inactivity", () => {
  const node = {
    public_key: key("c"),
    name: "Attention Node",
    last_seen: new Date(now - 80 * hour).toISOString(),
    long_term_usefulness_score: 0.25,
    usefulness_score: 0.08,
    health: {
      batteryStatus: "critical",
      batteryMv: 3290,
      stale: false,
      resetReason: "brownout",
      firmware: "v1.19.0",
      observedAt: new Date(now - hour).toISOString(),
    },
  };
  const result = analyzeNodeAttention(node, { now });
  assert.equal(result.severity, "critical");
  assert.deepEqual(result.reasons.map((entry) => entry.code), [
    "battery_critical",
    "power_loss",
    "activity_drop",
    "inactivity",
  ]);
  assert.equal(result.reasons[0].battery, 3290);
  assert.equal(result.reasons[3].ageMs, 80 * hour);
});

test("stale telemetry, warn battery, watchdog and firmware changes have expected severity", () => {
  const node = {
    public_key: key("d"),
    last_seen: new Date(now - hour).toISOString(),
    health: {
      batteryStatus: "stale",
      stale: true,
      resetReason: "watchdog",
      firmware: "v2.0.0",
    },
  };
  const result = analyzeNodeAttention(node, {
    now,
    firmwareChange: { from: "v1.0.0", to: "v2.0.0", at: now - hour },
  });
  assert.equal(result.severity, "warning");
  assert.deepEqual(result.reasons.map((entry) => entry.code), [
    "telemetry_stale",
    "unexpected_restart",
    "firmware_changed",
  ]);
  const warn = analyzeNodeAttention({
    public_key: key("e"),
    last_seen: new Date(now - hour).toISOString(),
    health: { batteryStatus: "warn", batteryMv: 3500 },
  }, { now });
  assert.equal(warn.severity, "warning");
  assert.equal(warn.reasons[0].code, "battery_warn");

  const smallDrop = analyzeNodeAttention({
    public_key: key("f"),
    last_seen: new Date(now - hour).toISOString(),
    long_term_usefulness_score: ACTIVITY_DROP_MIN_BASELINE - 0.01,
    usefulness_score: 0,
  }, { now });
  assert.equal(smallDrop.reasons.some((entry) => entry.code === "activity_drop"), false);
});

test("overview separates watched nodes from other nodes needing attention", () => {
  const watchedHealthy = {
    public_key: key("1"),
    name: "Watched Healthy",
    last_seen: new Date(now - hour).toISOString(),
    health: { batteryStatus: "ok", batteryMv: 4100 },
  };
  const watchedCritical = {
    public_key: key("2"),
    name: "Watched Critical",
    last_seen: new Date(now - hour).toISOString(),
    health: { batteryStatus: "critical", batteryMv: 3200 },
  };
  const otherStale = {
    public_key: key("3"),
    name: "Other Stale",
    last_seen: new Date(now - hour).toISOString(),
    health: { batteryStatus: "stale", stale: true },
  };
  const inactive = {
    public_key: key("4"),
    name: "Inactive",
    last_seen: new Date(now - 100 * hour).toISOString(),
  };
  const overview = buildAttentionOverview([
    watchedHealthy,
    otherStale,
    watchedCritical,
    inactive,
  ], {
    now,
    watched: new Set([watchedHealthy.public_key, watchedCritical.public_key]),
  });
  assert.equal(overview.watchedEntries.length, 2);
  assert.equal(overview.watchedEntries[0].node.name, "Watched Critical");
  assert.equal(overview.watchedEntries[0].severity, "critical");
  assert.equal(overview.watchedEntries[1].node.name, "Watched Healthy");
  assert.equal(overview.watchedEntries[1].severity, "ok");
  assert.equal(overview.attentionEntries.length, 2);
  assert.equal(overview.counts.flagged, 3);
  assert.equal(overview.counts.critical, 1);
  assert.equal(overview.counts.warning, 1);
  assert.equal(overview.counts.info, 1);
});
