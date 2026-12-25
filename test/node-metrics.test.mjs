import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import Database from "better-sqlite3";
import { createNodeMetricsStore } from "../node-metrics.mjs";

test("stores hourly samples and decorates nodes with a seven-day average", () => {
  const directory = mkdtempSync(join(tmpdir(), "meshcore-metrics-"));
  const store = createNodeMetricsStore(join(directory, "metrics.sqlite"));
  const node = { public_key: "AABB", usefulness_score: 0.2, coverage_score: 0.4 };
  const start = Date.UTC(2026, 8, 1, 10);

  try {
    store.recordNodes([node], start);
    store.recordNodes([{ ...node, usefulness_score: 0.8, coverage_score: 0.6 }], start + 15 * 60 * 1000);
    store.recordNodes([{ ...node, usefulness_score: 0.4, coverage_score: 0.2 }], start + 60 * 60 * 1000);

    const [decorated] = store.decorateNodes([node]);
    assert.equal(decorated.long_term_sample_count, 2);
    assert.ok(Math.abs(decorated.long_term_usefulness_score - 0.6) < 1e-10);
    assert.equal(decorated.long_term_coverage_score, 0.4);
    assert.match(decorated.long_term_first_sample, /^2026-09-01T10:00:00/);
    const history = store.history("AABB", 7, start + 2 * 60 * 60 * 1000);
    assert.equal(history.length, 2);
    assert.equal(history[0].usefulness, 0.8);
    assert.equal(history[0].active, null);
    assert.equal(history[0].lastActivityAt, null);
    assert.match(history[0].sampledAt, /^2026-09-01T10:00:00/);
    const later = start + 10 * 24 * 60 * 60 * 1000;
    store.recordNodes([node], later);
    const [monthly] = store.decorateNodes([node], later);
    assert.ok(Math.abs(monthly.month_usefulness_score - (0.8 + 0.4 + 0.2) / 3) < 1e-10);
    assert.equal(monthly.long_term_usefulness_score, 0.2);
  } finally {
    store.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test("ranks the ten largest three-day repeater gains and drops from comparable samples", () => {
  const store = createNodeMetricsStore(":memory:");
  const now = Date.UTC(2026, 8, 8, 10);
  const hour = 60 * 60 * 1000;
  const reference = now - 72 * hour;
  const node = (key, score, role = "repeater") => ({ public_key: key, usefulness_score: score, role });
  const gains = Array.from({ length: 12 }, (_, index) => node(`gain-${index + 1}`, (index + 2) / 100));
  const drops = Array.from({ length: 12 }, (_, index) => node(`drop-${index + 1}`, 1 - (index + 1) / 100));
  const current = [
    ...gains, ...drops, node("same", 0.4), node("stale-current"), node("stale-reference", 1),
    node("missing-reference", 1), node("reference-too-recent", 1), node("room", 1, "room"),
  ];

  try {
    store.recordNodes([node("gain-12", 0.05)], now - 719 * hour);
    store.recordNodes([node("gain-12", 0.9)], now - 718 * hour);
    store.recordNodes([node("gain-12", 0.1)], now - 170 * hour);
    store.recordNodes([node("stale-reference", 0)], reference - 3 * hour);
    store.recordNodes([node("gain-12", 0.8), node("drop-12", 1)], reference - 2 * hour);
    store.recordNodes([
      ...gains.map((entry) => node(entry.public_key, 0.01)),
      ...drops.slice(0, -1).map((entry) => node(entry.public_key, 1)),
      node("same", 0.4), node("stale-current", 0), node("room", 0),
    ], reference);
    store.recordNodes([node("reference-too-recent", 0)], reference + hour);
    store.recordNodes([node("gain-12", 0.2)], now - 24 * hour);
    store.recordNodes([node("stale-current", 1)], now - 3 * hour);
    store.recordNodes([node("gain-11", 0.5)], now - 2 * hour);
    store.recordNodes([node("gain-12", 0.3)], now - hour);
    store.recordNodes(current, now);

    const rankings = store.usefulnessChanges([...current, node("GAIN-12", 1)], now);
    const result = rankings["3d"];
    assert.equal(result.days, 3);
    assert.equal(result.compared, 25);
    assert.deepEqual(result.rising.map(({ change }) => change), [12, 11, 10, 9, 8, 7, 6, 5, 4, 3]);
    assert.deepEqual(result.falling.map(({ change }) => change), [-12, -11, -10, -9, -8, -7, -6, -5, -4, -3]);
    assert.equal(result.rising[0].previousAt, new Date(reference).toISOString());
    assert.equal(result.falling[0].previousAt, new Date(reference - 2 * hour).toISOString());
    assert.equal(result.rising[0].currentAt, new Date(now).toISOString());
    assert.equal(rankings["1h"].compared, 1);
    assert.equal(rankings["1h"].falling[0].change, -17);
    assert.equal(rankings["24h"].falling[0].change, -7);
    assert.equal(rankings["7d"].rising[0].change, 3);
    assert.equal(rankings["30d"].rising[0].change, 8);
    assert.ok(Object.values(store.usefulnessChanges(current, now + 3 * hour)).every(({ compared }) => compared === 0));
  } finally {
    store.close();
  }
});

test("stores analyzer stats samples in five-minute buckets and prunes old ones", () => {
  const directory = mkdtempSync(join(tmpdir(), "meshcore-metrics-"));
  const store = createNodeMetricsStore(join(directory, "metrics.sqlite"), { statsHistoryDays: 30 });
  const start = Date.UTC(2026, 8, 1, 10, 0);
  try {
    store.recordStats({ packetsLast24h: 2_000, packetsLastHour: 100 }, start);
    store.recordStats({ packetsLast24h: 2_100, packetsLastHour: 120 }, start + 60_000);
    store.recordStats({ packetsLast24h: 3_000, packetsLastHour: 300 }, start + 5 * 60_000);
    assert.equal(store.recordStats({}), null);

    const series = store.statsSeries(0);
    assert.equal(series.length, 2);
    assert.equal(series[0].packetsLastHour, 120);
    assert.equal(series[0].packetsLast24h, 2_100);
    assert.equal(series[1].packetsLastHour, 300);

    store.recordStats({ packetsLastHour: 1 }, start + 31 * 24 * 60 * 60_000);
    const pruned = store.statsSeries(0);
    assert.equal(pruned.length, 1);
    assert.equal(pruned[0].packetsLastHour, 1);
  } finally {
    store.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test("aggregates five-minute stats into hourly and daily rollups", () => {
  const directory = mkdtempSync(join(tmpdir(), "meshcore-metrics-"));
  const store = createNodeMetricsStore(join(directory, "metrics.sqlite"));
  const start = Date.UTC(2026, 8, 1, 10, 0);
  try {
    for (let index = 0; index < 12; index += 1) {
      store.recordStats({ packetsLastHour: 100 + index }, start + index * 5 * 60_000);
    }
    store.recordStats({ packetsLastHour: 200 }, start + 60 * 60_000);
    const hourly = store.statsRollupSeries(start, "hour");
    assert.equal(hourly.length, 1);
    assert.equal(hourly[0].bucketAt, start);
    assert.equal(hourly[0].samples, 12);
    assert.equal(hourly[0].packetsLastHour, 105.5);
    assert.equal(hourly[0].peak, 111);

    const detail = {};
    store.recordStats({ packetsLastHour: 300 }, start + 24 * 60 * 60_000, detail);
    for (const field of ["upsertMs", "pruneMs", "hourlyMs", "dailyMs"]) assert.ok(detail[field] >= 0);
    const localDayStart = new Date(start);
    localDayStart.setHours(0, 0, 0, 0);
    const daily = store.statsRollupSeries(localDayStart.getTime(), "day");
    assert.equal(daily.length, 1);
    assert.equal(daily[0].bucketAt, localDayStart.getTime());
    assert.equal(daily[0].samples, 13);
    assert.equal(daily[0].peak, 200);
  } finally {
    store.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test("drops samples outside the seven-day scoring window", () => {
  const directory = mkdtempSync(join(tmpdir(), "meshcore-metrics-"));
  const store = createNodeMetricsStore(join(directory, "metrics.sqlite"));
  const start = Date.UTC(2026, 7, 1);

  try {
    store.recordNodes([{ public_key: "AABB", usefulness_score: 0.9 }], start);
    store.recordNodes([{ public_key: "AABB", usefulness_score: 0.3 }], start + 8 * 24 * 60 * 60 * 1000);
    const [decorated] = store.decorateNodes([{ public_key: "aabb" }]);
    assert.equal(decorated.long_term_sample_count, 1);
    assert.equal(decorated.long_term_usefulness_score, 0.3);
  } finally {
    store.close();
    rmSync(directory, { recursive: true, force: true });
  }
});


test("negligible previous usefulness never enters the top ten", () => {
  const store = createNodeMetricsStore(":memory:");
  const now = Date.UTC(2026, 8, 8, 10);
  const reference = now - 24 * 60 * 60 * 1000;
  const node = (key, score) => ({ public_key: key, role: "repeater", usefulness_score: score });
  try {
    store.recordNodes([
      node("fresh", 0), node("almost-fresh", 0.0099), node("threshold", 0.01),
      node("established", 0.2), node("drop", 0.5),
    ], reference);
    store.recordNodes([
      node("fresh", 0.15), node("almost-fresh", 0.15), node("threshold", 0.05),
      node("established", 0.25), node("drop", 0),
    ], now);
    const result = store.usefulnessChanges([
      node("fresh", 0.15), node("almost-fresh", 0.15), node("threshold", 0.05),
      node("established", 0.25), node("drop", 0),
    ], now)["24h"];
    assert.equal(result.compared, 5);
    assert.deepEqual(result.rising.map(({ key }) => key), ["established", "threshold"]);
    assert.deepEqual(result.falling.map(({ key }) => key), ["drop"]);
    assert.ok(result.rising.every(({ previous }) => previous >= 0.01));
  } finally {
    store.close();
  }
});

test("incremental rollups match full rebuilds across retention, DST, gaps and late samples", () => {
  const dir = mkdtempSync(join(tmpdir(), "meshcore-rollups-"));
  const options = { statsHistoryDays: 2, statsHourlyRetentionDays: 5 };
  const path = join(dir, "current.sqlite");
  const reference = join(dir, "reference.sqlite");
  let store = createNodeMetricsStore(path, options);
  let full = createNodeMetricsStore(reference, { ...options, incrementalRollups: false });
  const hour = 3600000;
  try {
    for (const start of [Date.UTC(2026, 2, 26), Date.UTC(2026, 9, 22)]) {
      for (let i = 0; i < 180; i++) {
        if (i >= 57 && i < 84) continue;
        for (const minute of [7, 42]) {
          const now = start + i * hour + minute * 60000;
          const sample = { packetsLastHour: i + minute, totalNodes: 10 + i };
          store.recordStats(sample, now);
          full.recordStats(sample, now);
          if (i === 95 && minute === 42) {
            store.recordStats({ packetsLastHour: 999 }, now - 36 * hour);
            full.recordStats({ packetsLastHour: 999 }, now - 36 * hour);
          }
        }
        for (const unit of ["hour", "day"]) {
          assert.deepEqual(store.statsRollupSeries(0, unit), full.statsRollupSeries(0, unit));
        }
        if (i === 110) {
          full.close();
          full = createNodeMetricsStore(reference, { ...options, incrementalRollups: false });
          store.close();
          store = createNodeMetricsStore(path, options);
        }
      }
    }
  } finally {
    store.close();
    full.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("history tracks last node activity and marks samples after a day of silence", () => {
  const store = createNodeMetricsStore(":memory:");
  const hour = 60 * 60 * 1000;
  const start = Date.UTC(2026, 11, 20, 10);
  try {
    store.recordNodes([{
      public_key: "AABB", usefulness_score: 0.5, last_seen: new Date(start).toISOString(),
    }], start);
    store.recordNodes([{
      public_key: "AABB", usefulness_score: 0.45,
      last_seen: new Date(start).toISOString(),
      last_heard: new Date(start + 10 * hour).toISOString(),
    }], start + 25 * hour);
    store.recordNodes([{
      public_key: "AABB", usefulness_score: 0.4, last_seen: new Date(start + 10 * hour).toISOString(),
    }], start + 50 * hour);

    const history = store.history("AABB", 7, start + 51 * hour);
    assert.equal(history.length, 3);
    assert.equal(history[0].active, true);
    assert.equal(history[0].lastActivityAt, new Date(start).toISOString());
    assert.equal(history[1].active, true);
    assert.equal(history[1].lastActivityAt, new Date(start + 10 * hour).toISOString());
    assert.equal(history[2].active, false);
    assert.equal(history[2].lastActivityAt, new Date(start + 10 * hour).toISOString());
  } finally {
    store.close();
  }
});

test("migrates existing sample databases and keeps legacy rows readable", () => {
  const directory = mkdtempSync(join(tmpdir(), "meshcore-metrics-"));
  const dbPath = join(directory, "metrics.sqlite");
  const legacy = new Database(dbPath);
  const start = Date.UTC(2026, 11, 20, 10);
  try {
    legacy.exec(`
      CREATE TABLE node_score_samples (
        public_key TEXT NOT NULL,
        sampled_at INTEGER NOT NULL,
        usefulness_score REAL,
        coverage_score REAL,
        traffic_share_score REAL,
        bridge_score REAL,
        redundancy_score REAL,
        PRIMARY KEY (public_key, sampled_at)
      );
    `);
    legacy.prepare("INSERT INTO node_score_samples (public_key, sampled_at, usefulness_score) VALUES (?, ?, ?)")
      .run("ccdd", start, 0.7);
  } finally {
    legacy.close();
  }
  const store = createNodeMetricsStore(dbPath);
  try {
    const history = store.history("CCDD", 7, start + 2 * 60 * 60 * 1000);
    assert.equal(history.length, 1);
    assert.equal(history[0].usefulness, 0.7);
    assert.equal(history[0].active, null);
    assert.equal(history[0].lastActivityAt, null);
    store.recordNodes([{
      public_key: "CCDD", usefulness_score: 0.6, last_seen: new Date(start).toISOString(),
    }], start + 25 * 60 * 60 * 1000);
    const updated = store.history("CCDD", 7, start + 26 * 60 * 60 * 1000);
    assert.equal(updated.length, 2);
    assert.equal(updated[0].active, true);
    assert.equal(updated[0].lastActivityAt, new Date(start).toISOString());
    assert.equal(updated[1].active, false);
  } finally {
    store.close();
    rmSync(directory, { recursive: true, force: true });
  }
});
