import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { setTimeout as delay } from "node:timers/promises";
import { Worker, isMainThread } from "node:worker_threads";
import Database from "better-sqlite3";
import { createPacketStore, createAdvertCountsQuery, distinctPacketSql } from "../packet-store.mjs";
import { createNodeMetricsStore } from "../node-metrics.mjs";

const hour = 3600000;
const day = 24 * hour;
const now = Date.UTC(2026, 11, 14);
const stats = { packetsLastHour: 123, packetsLast24h: 456, totalNodes: 1200, totalObservers: 15 };
const profiles = { small: 50000, medium: 250000, large: 1000000 };
const referenceSql = "SELECT COUNT(DISTINCT hash) AS total FROM packet_routes WHERE observed_at >= ?";
const chronological = process.argv[4] === "week";

function seed(path, rows) {
  const store = createPacketStore(path);
  const expected = new Map();
  let hourCount = 0;
  let dayCount = 0;
  let batch = [];
  try {
    // Two observers per hash. A deterministic permutation spreads arrivals over 48 hours.
    for (let i = 0; i < rows / 2; i++) {
      const age = chronological ? Math.floor((1 - i / (rows / 2)) * 7 * day) : Math.floor((i * 7919 % (rows / 2)) * (2 * day) / (rows / 2));
      const key = (i % 1200).toString(16).padStart(64, "0");
      const advert = (i * 37 % 101) < 5;
      if (age <= hour) hourCount++;
      if (age <= day) {
        dayCount++;
        if (advert) expected.set(key, (expected.get(key) || 0) + 1);
      }
      for (let observer = 0; observer < 2; observer++) {
        batch.push({
          hash: (chronological ? (i * 2654435761) >>> 0 : i).toString(16).padStart(16, "0"), observer_id: String((i + observer) % 15),
          observed_at: now - age, payload_type: advert ? 4 : 5, route_type: 1,
          path_hash_bytes: 2, path_json: "[]", resolved_path: "[]", observer_name: "test",
          observer_iata: "TST", scope_name: "synthetic", snr: 5, rssi: -80,
          decoded_json: JSON.stringify({ pubKey: key, padding: "x".repeat(80) }), raw_hex: "00",
        });
      }
      if (batch.length === 5000) {
        store.record(batch);
        batch = [];
      }
    }
    assert.equal(store.count(), rows);
    return { expected, hourCount, dayCount };
  } finally {
    store.close();
  }
}

function report(samples) {
  for (const key of Object.keys(samples[0])) {
    const values = samples.map(s => s[key]).sort((a, b) => a - b);
    const quantile = p => values[Math.ceil(values.length * p) - 1].toFixed(3);
    console.log(key, "p50", quantile(0.5), "p95", quantile(0.95), "max", quantile(1));
  }
}

function benchmarkPackets(path, rows, runs) {
  const { expected, hourCount, dayCount } = seed(path, rows);
  const db = new Database(path, { readonly: true });
  try {
    const plan = sql => db.prepare("EXPLAIN QUERY PLAN " + sql).all(now - day).map(r => r.detail);
    const distinct = db.prepare(distinctPacketSql);
    console.log("SQLite", db.prepare("SELECT sqlite_version()").pluck().get(), "distinct", plan(distinctPacketSql));
    const adverts = createAdvertCountsQuery({
      prepare(sql) {
        console.log("adverts", plan(sql));
        return db.prepare(sql);
      },
    });
    const original = db.prepare(referenceSql);
    const originalAdverts = createAdvertCountsQuery({
      prepare: sql => db.prepare(sql.replace(" NOT INDEXED", "")),
    });
    const baseline = [];
    function measureReference(i) {
      const start = performance.now();
      const d = original.get(now - day).total;
      const afterDay = performance.now();
      const h = original.get(now - hour).total;
      const afterHour = performance.now();
      const counts = originalAdverts(now - day, {});
      const end = performance.now();
      assert.equal(d, dayCount);
      assert.equal(h, hourCount);
      assert.deepEqual(counts, expected);
      if (i >= 0) baseline.push({ dayMs: afterDay - start, hourMs: afterHour - afterDay,
        advertsMs: end - afterHour, combinedMs: end - start });
    }
    const samples = [];
    for (let i = -3; i < runs; i++) {
      if (i % 2 === 0) measureReference(i);
      const start = performance.now();
      const d = distinct.get(now - day).total;
      const afterDay = performance.now();
      const h = distinct.get(now - hour).total;
      const afterHour = performance.now();
      const detail = {};
      const counts = adverts(now - day, detail);
      const end = performance.now();
      assert.equal(d, dayCount);
      assert.equal(h, hourCount);
      assert.deepEqual(counts, expected);
      if (i >= 0) samples.push({
        dayMs: afterDay - start, hourMs: afterHour - afterDay,
        advertsMs: end - afterHour, jsonMs: detail.jsonMs, combinedMs: end - start,
      });
      if (i % 2 !== 0) measureReference(i);
    }
    console.log({ chronological, dayCount, hourCount, nodesWithAdverts: expected.size });
    console.log("5B SQL");
    report(baseline);
    console.log("current SQL");
    report(samples);
  } finally {
    db.close();
  }
}

function benchmarkHistory(path, runs) {
  function prepare(file, incrementalRollups) {
    const store = createNodeMetricsStore(file, { incrementalRollups });
    const db = new Database(file);
    try {
      const insert = db.prepare(`
        INSERT INTO stats_hourly (bucket_at, avg_packets_hour, max_packets_hour, samples, last_sampled_at)
        VALUES (?, ?, ?, 12, ?)
      `);
      db.transaction(() => {
        for (let i = 730 * 24; i > 0; i--) {
          const time = now - i * hour;
          insert.run(time, i % 100, i % 100 + 5, time);
        }
      })();
    } finally {
      db.close();
    }
    for (let i = 8640; i > 0; i--) store.recordStats(stats, now - i * 300000);
    return store;
  }
  const current = prepare(path, true);
  const full = prepare(path + ".reference", false);
  const sample = (store, i) => {
    const detail = {};
    store.recordStats(stats, now + i * day, detail);
    assert.ok(detail.hourlyMs >= 0 && detail.dailyMs >= 0);
    return detail;
  };
  try {
    const baseline = [], samples = [];
    for (let i = 0; i < runs; i++) {
      if (i % 2 === 0) baseline.push(sample(full, i));
      samples.push(sample(current, i));
      if (i % 2 !== 0) baseline.push(sample(full, i));
      assert.deepEqual(current.statsRollupSeries(0, "day"), full.statsRollupSeries(0, "day"));
      for (let j = 1; j < 288; j++) {
        const time = now + i * day + j * 300000;
        current.recordStats(stats, time);
        full.recordStats(stats, time);
      }
    }
    assert.deepEqual(current.statsRollupSeries(0, "hour"), full.statsRollupSeries(0, "hour"));
    console.log("full history");
    report(baseline);
    console.log("incremental history");
    report(samples);
  } finally {
    current.close();
    full.close();
  }
}

async function benchmarkWorker(path, runs) {
  const worker = new Worker(new URL(import.meta.url), {
    workerData: { scoreDbPath: path, nodesEveryMs: 0, statsEveryMs: 0, upstream: "mock:" },
    env: { STATS_DIAGNOSTICS: "1", PUBLIC_BASE_URL: "https://benchmark.invalid/beta/" }, stdout: true,
  });
  const lines = createInterface({ input: worker.stdout });
  const samples = [];
  const timeout = setTimeout(() => void worker.terminate(), 30000);
  try {
    const request = () => worker.postMessage({ type: "stats", sentAt: performance.now() });
    request();
    for await (const line of lines) {
      const record = JSON.parse(line);
      if (record.operation !== "metrics-worker") continue;
      assert.equal(record.outcome, "ok");
      assert.ok(record.upsertMs >= 0 && record.pruneMs >= 0);
      const { queueMs, headersMs, bodyMs, parseMs, sqliteMs, publishMs, totalMs } = record;
      samples.push({ queueMs, headersMs, bodyMs, parseMs, sqliteMs, publishMs, totalMs });
      if (samples.length === runs + 1) break;
      request();
    }
    assert.equal(samples.length, runs + 1);
    console.log("mock worker (10 ms delay, no packet DB), excluding startup");
    report(samples.slice(1));
  } finally {
    clearTimeout(timeout);
    lines.close();
    await worker.terminate();
  }
}

if (isMainThread) {
  const profile = process.argv[2] ?? "medium";
  const runs = Number(process.argv[3] ?? 30);
  assert.ok(Object.hasOwn(profiles, profile) && Number.isSafeInteger(runs) && runs > 0 && runs <= 500);
  const dir = mkdtempSync(join(tmpdir(), "meshcore-bench-"));
  try {
    console.log({ node: process.version, profile, rows: profiles[profile], runs });
    benchmarkPackets(join(dir, "packets.sqlite"), profiles[profile], runs);
    benchmarkHistory(join(dir, "history.sqlite"), runs);
    await benchmarkWorker(join(dir, "mock.sqlite"), runs);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
} else {
  globalThis.fetch = async (url, { signal }) => {
    assert.equal(url, "mock:/api/stats");
    await delay(10, undefined, { signal });
    return Response.json(stats);
  };
  await import("../metrics-worker.mjs");
}
