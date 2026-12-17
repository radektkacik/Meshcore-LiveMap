import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createPacketStore, summarizeSnrSamples } from "../packet-store.mjs";

function row(overrides = {}) {
  return {
    hash: "h1",
    observer_id: "o1",
    observed_at: 1_000,
    payload_type: 5,
    route_type: 1,
    path_hash_bytes: 2,
    path_json: '["AAAA"]',
    resolved_path: '["AAAA"]',
    observer_name: "obs",
    observer_iata: "PRG",
    scope_name: "#cz",
    snr: 5,
    rssi: -80,
    decoded_json: "{}",
    raw_hex: "1141",
    ...overrides,
  };
}

test("packet store dedupes by hash and observer and returns resolved paths", () => {
  const directory = mkdtempSync(join(tmpdir(), "meshcore-packets-"));
  const store = createPacketStore(join(directory, "packets.sqlite"), { retentionMs: 60_000 });
  try {
    assert.equal(store.record([row(), row({ resolved_path: '["AAAA","BBBB"]' })]), 2);
    assert.equal(store.count(), 1);

    const rows = store.querySince(0);
    assert.equal(rows.length, 1);
    assert.deepEqual(rows[0].resolved_path, ["AAAA", "BBBB"]);
    assert.equal(rows[0].scope_name, "#cz");
  } finally {
    store.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test("packet store counts distinct packets since a time and exposes the newest row", () => {
  const directory = mkdtempSync(join(tmpdir(), "meshcore-packets-"));
  const store = createPacketStore(join(directory, "packets.sqlite"), { retentionMs: 60_000 });
  try {
    store.record([
      row({ hash: "a", observer_id: "o1", observed_at: 1_000 }),
      row({ hash: "a", observer_id: "o2", observed_at: 1_000 }),
      row({ hash: "b", observer_id: "o1", observed_at: 2_000 }),
      row({ hash: "c", observer_id: "o1", observed_at: 500 }),
    ]);
    assert.equal(store.newest(), 2_000);
    assert.equal(store.countDistinctSince(900), 2);
    assert.equal(store.countDistinctSince(0), 3);
  } finally {
    store.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test("packet store filters by time, orders newest first and honors the limit", () => {
  const directory = mkdtempSync(join(tmpdir(), "meshcore-packets-"));
  const store = createPacketStore(join(directory, "packets.sqlite"), { retentionMs: 60_000 });
  try {
    store.record([
      row({ hash: "a", observed_at: 1_000 }),
      row({ hash: "b", observed_at: 2_000 }),
      row({ hash: "c", observed_at: 3_000 }),
    ]);
    const rows = store.querySince(1_500, 10);
    assert.deepEqual(rows.map((entry) => entry.hash), ["c", "b"]);
    assert.deepEqual(store.querySince(0, 1).map((entry) => entry.hash), ["c"]);
    assert.deepEqual(store.querySince(1_000, 10, 2_000).map((entry) => entry.hash), ["b", "a"]);
    assert.deepEqual(store.querySince(1_000, 1, 2_000).map((entry) => entry.hash), ["b"]);
  } finally {
    store.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test("packet store aggregates per-node activity over a time window", () => {
  const directory = mkdtempSync(join(tmpdir(), "meshcore-packets-"));
  const store = createPacketStore(join(directory, "packets.sqlite"), { retentionMs: 60_000 });
  const key = "a".repeat(64);
  const other = "b".repeat(64);
  try {
    store.record([
      row({ hash: "p1", observer_id: "o1", observed_at: 2_000, payload_type: 5, snr: 6, path_json: '["AAAA","BBBB"]', resolved_path: JSON.stringify([other, key.toUpperCase()]) }),
      row({ hash: "p2", observer_id: "o2", observed_at: 3_000, payload_type: 2, snr: 9, path_json: '["AAAA","BBBB"]', resolved_path: JSON.stringify([key, other, key.toUpperCase()]) }),
      row({ hash: "adv", observer_id: "o1", observed_at: 2_500, payload_type: 4, snr: 4, path_json: '["AAAA"]', resolved_path: "[]", decoded_json: JSON.stringify({ pubKey: key }) }),
      row({ hash: "old", observer_id: "o1", observed_at: 1_000, payload_type: 5, snr: 1, path_json: '["AAAA"]', resolved_path: JSON.stringify([key]), decoded_json: "{}" }),
    ]);
    assert.deepEqual(store.nodeActivity(key, 1_500, 3_500), {
      observations: 2,
      uniqueHashes: 2,
      observers: 2,
      adverts: 1,
      snr: { samples: 2, avg: 7.5, min: 6, max: 9 },
      firstAt: 2_000,
      lastAt: 3_000,
    });
    assert.equal(store.nodeActivity("short", 0, 5_000), null);
    assert.equal(store.nodeActivity(other, 1_500, 3_500).observations, 2);
  } finally {
    store.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test("packet store summarizes SNR samples and directional link analytics", () => {
  assert.deepEqual(summarizeSnrSamples([4, 6, 8]), {
    samples: 3,
    median: 6,
    variance: 8 / 3,
    stdDev: Math.sqrt(8 / 3),
    mean: 6,
    min: 4,
    max: 8,
  });
  assert.equal(summarizeSnrSamples([]).median, null);

  const directory = mkdtempSync(join(tmpdir(), "meshcore-packets-"));
  const store = createPacketStore(join(directory, "packets.sqlite"), { retentionMs: 60_000 });
  const a = "a".repeat(64);
  const b = "b".repeat(64);
  const c = "c".repeat(64);
  const path = (...keys) => JSON.stringify(keys.map((key) => key.toUpperCase()));
  try {
    store.record([
      row({ hash: "h1", observer_id: "o1", observed_at: 2_000, snr: 77, payload_type: 9, decoded_json: JSON.stringify({ snrValues: [null, 4, 3] }), resolved_path: path(a, b, c) }),
      row({ hash: "h2", observer_id: "o2", observed_at: 3_000, snr: 77, payload_type: 9, decoded_json: JSON.stringify({ snrValues: [null, 2, 6] }), resolved_path: path(c, b, a) }),
      row({ hash: "h3", observer_id: "o1", observed_at: 4_000, snr: 8, resolved_path: path(a, c, b) }),
      row({ hash: "h4", observer_id: "o1", observed_at: 5_000, payload_type: 9, decoded_json: '{"snrValues":[null,8]}', resolved_path: path(a, b) }),
      row({ hash: "old", observer_id: "o1", observed_at: 500, snr: 1, resolved_path: path(a, b) }),
    ]);
    assert.deepEqual(store.linkAnalytics(a, b, 1_500, 5_500), {
      observations: 3,
      uniqueHashes: 3,
      directions: { forward: 2, backward: 1 },
      snr: {
        samples: 3,
        median: 6,
        variance: 8 / 3,
        stdDev: Math.sqrt(8 / 3),
        mean: 6,
        min: 4,
        max: 8,
      },
      firstAt: 2_000,
      lastAt: 5_000,
    });
    assert.equal(store.linkAnalytics(a, a, 0, 6_000), null);
    assert.equal(store.linkAnalytics("short", b, 0, 6_000), null);
  } finally {
    store.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test("packet store aggregates network overview by type, SNR and hops", () => {
  const directory = mkdtempSync(join(tmpdir(), "meshcore-packets-"));
  const store = createPacketStore(join(directory, "packets.sqlite"), { retentionMs: 60_000 });
  try {
    store.record([
      row({
        hash: "a", observer_id: "o1", observed_at: 1_000, payload_type: 5, snr: 4,
        path_json: '["A","B"]', resolved_path: '["A","B"]',
      }),
      row({
        hash: "b", observer_id: "o2", observed_at: 2_000, payload_type: 5, snr: 6,
        path_json: '["A","B","C"]', resolved_path: '["A","B","C"]',
      }),
      row({
        hash: "c", observer_id: "o1", observed_at: 3_000, payload_type: 4, snr: null,
        path_json: '["C","D"]', resolved_path: '["C","D"]',
      }),
      row({
        hash: "d", observer_id: "o1", observed_at: 4_000, payload_type: 2, snr: 10,
        path_json: "[]", resolved_path: "[]",
      }),
      row({
        hash: "old", observer_id: "o1", observed_at: 500, payload_type: 4, snr: 1,
        path_json: '["X"]', resolved_path: '["X"]',
      }),
    ]);
    assert.deepEqual(store.overview(1_000, 4_001), {
      total: 4,
      uniqueHashes: 4,
      observers: 2,
      byType: [
        { type: 5, count: 2 },
        { type: 2, count: 1 },
        { type: 4, count: 1 },
      ],
      snr: { samples: 3, avg: 20 / 3, min: 4, max: 10 },
      hops: { samples: 3, avg: 4 / 3, min: 1, max: 2 },
    });
  } finally {
    store.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test("packet store returns every observer for a packet hash", () => {
  const directory = mkdtempSync(join(tmpdir(), "meshcore-packets-"));
  const store = createPacketStore(join(directory, "packets.sqlite"), { retentionMs: 60_000 });
  try {
    store.record([
      row({ hash: "abcd", observer_id: "o1", observed_at: 2_000 }),
      row({ hash: "abcd", observer_id: "o2", observed_at: 3_000 }),
      row({ hash: "abce", observer_id: "o3", observed_at: 4_000 }),
    ]);
    const rows = store.queryHash("ABCD");
    assert.deepEqual(rows.map((entry) => entry.observer_id), ["o2", "o1"]);
    assert.deepEqual(store.queryHash("abce").map((entry) => entry.observer_id), ["o3"]);
    assert.equal(store.queryHash("ffff").length, 0);
  } finally {
    store.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test("packet store searches hash prefixes and groups observers", () => {
  const directory = mkdtempSync(join(tmpdir(), "meshcore-packets-"));
  const store = createPacketStore(join(directory, "packets.sqlite"), { retentionMs: 60_000 });
  try {
    store.record([
      row({ hash: "ab12cd", observer_id: "o1", observed_at: 1_000 }),
      row({ hash: "ab12cd", observer_id: "o2", observed_at: 2_000 }),
      row({ hash: "ab34ef", observer_id: "o1", observed_at: 3_000 }),
      row({ hash: "cd56aa", observer_id: "o1", observed_at: 4_000 }),
    ]);
    const rows = store.searchHashPrefix("AB12");
    assert.equal(rows.length, 1);
    assert.equal(rows[0].hash, "ab12cd");
    assert.equal(rows[0].observed_at, 2_000);
    assert.equal(rows[0].observer_name, "obs");
    assert.deepEqual(store.searchHashPrefix("ab").map((entry) => entry.hash), ["ab34ef", "ab12cd"]);
    assert.equal(store.searchHashPrefix("cd56aa").length, 1);
    assert.deepEqual(store.searchHashPrefix("zz"), []);
    assert.deepEqual(store.searchHashPrefix("a"), []);
  } finally {
    store.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test("packet store prunes expired rows and overflow beyond the cap", () => {
  const directory = mkdtempSync(join(tmpdir(), "meshcore-packets-"));
  const store = createPacketStore(join(directory, "packets.sqlite"), { retentionMs: 5_000, maxRows: 2 });
  try {
    store.record([
      row({ hash: "a", observed_at: 1_000 }),
      row({ hash: "b", observed_at: 8_000 }),
      row({ hash: "c", observed_at: 9_000 }),
      row({ hash: "d", observed_at: 9_500 }),
    ]);
    store.prune(10_000);
    assert.equal(store.count(), 2);
    assert.deepEqual(store.querySince(0).map((entry) => entry.hash), ["d", "c"]);
  } finally {
    store.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test("relay stats count only paths with at least two hash bytes", () => {
  const directory = mkdtempSync(join(tmpdir(), "meshcore-packets-"));
  const store = createPacketStore(join(directory, "packets.sqlite"), { retentionMs: 60_000 });
  const now = Date.UTC(2026, 10, 1, 12);
  try {
    store.record([
      row({ hash: "2b", observer_id: "o1", observed_at: now - 30 * 60 * 1000, path_hash_bytes: 2, path_json: '["BD75"]', scope_name: "#cz" }),
      row({ hash: "3b", observer_id: "o2", observed_at: now - 20 * 60 * 1000, path_hash_bytes: 3, path_json: '["BD75AA"]', scope_name: "" }),
      row({ hash: "1b", observer_id: "o3", observed_at: now - 10 * 60 * 1000, path_hash_bytes: 1, path_json: '["BD"]', scope_name: "#cz" }),
    ]);
    assert.deepEqual(store.relayStats("BD75", 2, now), {
      hashBytes: 2,
      lastRelayed: now - 20 * 60 * 1000,
      prefix: "BD75",
      relayActive: true,
      relayCount1h: 2,
      relayCount24h: 2,
      unscopedRelay24h: 1,
    });
  } finally {
    store.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test("keeps a resolved path when a newer unresolved live row arrives", () => {
  const directory = mkdtempSync(join(tmpdir(), "meshcore-packets-"));
  const store = createPacketStore(join(directory, "packets.sqlite"), { retentionMs: 60_000 });
  try {
    store.record([row({ resolved_path: '["AAAA","BBBB"]', observed_at: 1_000 })]);
    store.record([row({ resolved_path: "[]", observed_at: 2_000 })]);
    assert.deepEqual(store.querySince(0)[0].resolved_path, ["AAAA", "BBBB"]);
  } finally {
    store.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test("packet store counts distinct adverts per node in a time window", () => {
  const directory = mkdtempSync(join(tmpdir(), "meshcore-packets-"));
  const store = createPacketStore(join(directory, "packets.sqlite"), { retentionMs: 2 * 24 * 60 * 60 * 1000 });
  const keyA = "a".repeat(64);
  const keyB = "b".repeat(64);
  try {
    store.record([
      row({ hash: "a1", observer_id: "o1", observed_at: 10_000, payload_type: 4, decoded_json: JSON.stringify({ pubKey: keyA }) }),
      row({ hash: "a1", observer_id: "o2", observed_at: 10_000, payload_type: 4, decoded_json: JSON.stringify({ pubKey: keyA }) }),
      row({ hash: "a2", observer_id: "o1", observed_at: 20_000, payload_type: 4, decoded_json: JSON.stringify({ publicKey: keyA }) }),
      row({ hash: "b1", observer_id: "o1", observed_at: 30_000, payload_type: 4, decoded_json: JSON.stringify({ public_key: keyB }) }),
      row({ hash: "old", observer_id: "o1", observed_at: 1_000, payload_type: 4, decoded_json: JSON.stringify({ pubKey: keyB }) }),
      row({ hash: "not-advert", observer_id: "o1", observed_at: 30_000, payload_type: 5, decoded_json: JSON.stringify({ pubKey: keyB }) }),
    ]);
    const counts = store.advertCountsSince(5_000);
    const detail = {};
    assert.deepEqual(store.advertCountsSince(5_000, detail), counts);
    assert.equal(detail.rows, 3);
    assert.ok(detail.jsonMs >= 0);
    assert.equal(counts.get(keyA), 2);
    assert.equal(counts.get(keyB), 1);
  } finally {
    store.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test("packet store computes documented network health, outages and unusual changes", () => {
  const directory = mkdtempSync(join(tmpdir(), "meshcore-packets-"));
  const store = createPacketStore(join(directory, "packets.sqlite"), { retentionMs: 600_000 });
  const a = "a".repeat(64);
  const b = "b".repeat(64);
  const c = "c".repeat(64);
  const since = 1_000_000;
  const minute = 60_000;
  const until = since + 4 * minute;
  const path = (...keys) => JSON.stringify(keys.map((key) => key.toUpperCase()));
  let sequence = 0;
  const packet = (overrides) => {
    sequence += 1;
    return row({
      decoded_json: JSON.stringify({ snrValues: [null, overrides.snr] }),
      hash: `health-${sequence}`,
      observer_id: `observer-${sequence}`,
      path_hash_bytes: 2,
      payload_type: 9,
      path_json: '["AAAA","BBBB"]',
      ...overrides,
    });
  };
  try {
    store.record([
      // A-B: observed in buckets 0, 1 and 3; bucket 2 is a 1-minute gap.
      // First half SNR is 5 dB, second half is 12 dB (+7 dB) once one-byte rows are included.
      packet({ observed_at: since + 10_000, snr: 5, resolved_path: path(a, b) }),
      packet({ observed_at: since + 20_000, snr: 5, resolved_path: path(a, b) }),
      packet({ observed_at: since + 70_000, snr: 5, resolved_path: path(a, b) }),
      packet({ observed_at: since + 80_000, snr: 5, resolved_path: path(a, b) }),
      packet({ observed_at: since + 190_000, snr: 12, path_hash_bytes: 1, resolved_path: path(a, b) }),
      packet({ observed_at: since + 200_000, snr: 12, path_hash_bytes: 1, resolved_path: path(a, b) }),
      packet({ observed_at: since + 210_000, snr: 12, path_hash_bytes: 1, resolved_path: path(a, b) }),
      packet({ observed_at: since + 220_000, snr: 12, path_hash_bytes: 1, resolved_path: path(a, b) }),
      // B-C: 2 observations in the first half, 6 in the second half, then a trailing 1-minute gap.
      packet({ observed_at: since + 10_000, snr: 6, resolved_path: path(b, c) }),
      packet({ observed_at: since + 30_000, snr: 6, resolved_path: path(b, c) }),
      packet({ observed_at: since + 130_000, snr: 6, resolved_path: path(b, c) }),
      packet({ observed_at: since + 140_000, snr: 6, resolved_path: path(b, c) }),
      packet({ observed_at: since + 150_000, snr: 6, resolved_path: path(b, c) }),
      packet({ observed_at: since + 160_000, snr: 6, resolved_path: path(b, c) }),
      packet({ observed_at: since + 170_000, snr: 6, resolved_path: path(b, c) }),
      packet({ observed_at: since + 175_000, snr: 6, resolved_path: path(b, c) }),
      // Too little data: must not be reported as a considered link.
      packet({ observed_at: since + 10_000, snr: 4, resolved_path: path(c, a) }),
    ]);
    const health = store.networkHealth(since, until, { bucketMs: minute, minObservations: 5, limit: 10 });
    assert.equal(health.bucketMs, minute);
    assert.equal(health.bucketCount, 4);
    assert.deepEqual(health.filters, { types: "all", minHashBytes: 1 });
    assert.equal(health.summary.packets, 17);
    assert.equal(health.summary.links, 2);
    assert.equal(health.summary.linksWithGaps, 2);
    assert.equal(health.summary.outages, 3);
    assert.equal(health.summary.anomalies, 2);
    assert.equal(health.summary.snrChanges, 1);
    assert.equal(health.summary.activityChanges, 1);
    assert.equal(health.summary.averageContinuity, 0.625);
    assert.match(health.method.rules.continuity, /observed_buckets/);

    const [unstable, altered] = health.links;
    assert.deepEqual([unstable.a, unstable.b], [b.toUpperCase(), c.toUpperCase()]);
    assert.equal(unstable.continuity, 0.5);
    assert.equal(unstable.gapCount, 2);
    assert.equal(unstable.maxGapMs, minute);
    assert.deepEqual([altered.a, altered.b], [a.toUpperCase(), b.toUpperCase()]);
    assert.equal(altered.continuity, 0.75);
    assert.equal(altered.snr.deltaDb, 7);
    assert.equal(health.outages[0].durationMs, minute);
    assert.deepEqual(health.anomalies.map((entry) => entry.type).sort(), ["activity_change", "snr_shift"]);
    const snrAnomaly = health.anomalies.find((entry) => entry.type === "snr_shift");
    assert.equal(snrAnomaly.deltaDb, 7);
    const activityAnomaly = health.anomalies.find((entry) => entry.type === "activity_change");
    assert.equal(activityAnomaly.ratio, 3);

    const primary = store.networkHealth(since, until, { bucketMs: minute, minObservations: 5, types: "primary", minHashBytes: 2 });
    assert.equal(primary.summary.links, 1);
    assert.equal(primary.links[0].a, b.toUpperCase());
    assert.equal(primary.summary.snrChanges, 0);
    assert.equal(primary.summary.activityChanges, 1);

    const strictHash = store.networkHealth(since, until, { bucketMs: minute, minObservations: 5, minHashBytes: 3 });
    assert.equal(strictHash.summary.links, 0);
    assert.deepEqual(strictHash.links, []);
    assert.equal(store.networkHealth(until, until, { bucketMs: minute }), null);
  } finally {
    store.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test("2.1 measures only TRACE hops, limits after ordering and excludes unavailable buckets", () => {
  const store = createPacketStore(":memory:");
  const [a,b,c] = ["A","B","C"].map(x => x.repeat(64));
  try {
    store.record([
      row({ hash: "a", observed_at: 3000, payload_type: 9, snr: 7, decoded_json: '{"snrValues":[null,-8,2]}', resolved_path: JSON.stringify([a,b,c]) }),
      row({ hash: "b", observed_at: 3000, snr: 12, resolved_path: JSON.stringify([a,b]) }),
      row({ hash: "c", observed_at: 4000, snr: 13, resolved_path: JSON.stringify([a,b]) }),
    ]);
    const result = store.networkHealth(0,5000,{bucketMs:1000, order:"traffic", limit:1, minObservations:1});
    assert.equal(result.coveredBuckets,2);
    assert.equal(result.links[0].continuity,1);
    assert.equal(result.links[0].snr.avg,-8);
    assert.equal(result.links[0].snr.samples,1);
    assert.equal(store.linkAnalytics(b,c,0,5000).snr.median,2);
    assert.equal(store.networkHealth(0,5000,{sizes:[1,3], minObservations:1}).summary.links,0);
    assert.equal(store.overview(0,3000).total,0);
    assert.equal(store.overview(3000,5000).total,3);
    const page = store.querySince(0,2,5000);
    assert.deepEqual(store.querySince(0,2,3000,page[1].cursor_id-1).map(r=>r.hash),["a"]);
  } finally { store.close(); }
});
