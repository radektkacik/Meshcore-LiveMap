import { openSqliteStore } from "./sqlite-store.mjs";

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const STATS_BUCKET_MS = 5 * 60 * 1000;
const USEFULNESS_PERIOD_HOURS = { "1h": 1, "24h": 24, "3d": 72, "7d": 168, "30d": 720 };
const USEFULNESS_SAMPLE_TOLERANCE_MS = 2 * HOUR_MS;
// Keep alignment with frontend node activity: silence longer than a day is an outage.
const OUTAGE_AFTER_MS = 24 * HOUR_MS;
// A negligible baseline means the node effectively just appeared. Its first
// score is not a meaningful change and would otherwise dominate the rankings.
const USEFULNESS_MIN_BASELINE = 0.01;
const METRIC_FIELDS = [
  "usefulness_score",
  "coverage_score",
  "traffic_share_score",
  "bridge_score",
  "redundancy_score",
];

function finiteNumber(value) {
  if (value == null) return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function timestampMs(value) {
  if (value instanceof Date) return value.getTime();
  if (typeof value === "number" && Number.isFinite(value)) {
    return Math.abs(value) < 1e12 ? value * 1000 : value;
  }
  if (typeof value !== "string" || !value.trim()) return NaN;
  const text = value.trim();
  if (/^-?\d+(?:\.\d+)?$/.test(text)) return timestampMs(Number(text));
  const normalized = /^\d{4}-\d\d-\d\d[ T]\d\d:\d\d:\d\d(?:\.\d+)?$/.test(text)
    ? `${text.replace(" ", "T")}Z`
    : text;
  return Date.parse(normalized);
}

function nodeActivityAt(node) {
  const timestamps = [node?.last_seen, node?.last_heard]
    .map(timestampMs)
    .filter(Number.isFinite);
  return timestamps.length ? Math.max(...timestamps) : null;
}

function initializeSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS node_score_samples (
      public_key TEXT NOT NULL,
      sampled_at INTEGER NOT NULL,
      usefulness_score REAL,
      coverage_score REAL,
      traffic_share_score REAL,
      bridge_score REAL,
      redundancy_score REAL,
      last_activity_at INTEGER,
      PRIMARY KEY (public_key, sampled_at)
    );
    CREATE INDEX IF NOT EXISTS node_score_samples_time
      ON node_score_samples (sampled_at);
    CREATE TABLE IF NOT EXISTS node_score_month (
      public_key TEXT PRIMARY KEY,
      usefulness_score REAL,
      coverage_score REAL,
      traffic_share_score REAL,
      bridge_score REAL,
      redundancy_score REAL,
      sample_count INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS node_score_rollups (
      public_key TEXT PRIMARY KEY,
      usefulness_score REAL,
      coverage_score REAL,
      traffic_share_score REAL,
      bridge_score REAL,
      redundancy_score REAL,
      sample_count INTEGER NOT NULL,
      first_sample_at INTEGER NOT NULL,
      last_sample_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS stats_samples (
      bucket_at INTEGER PRIMARY KEY,
      sampled_at INTEGER NOT NULL,
      packets_last_hour INTEGER,
      packets_last_24h INTEGER,
      total_observations INTEGER,
      total_nodes INTEGER,
      total_observers INTEGER
    );
    CREATE INDEX IF NOT EXISTS stats_samples_bucket
      ON stats_samples (bucket_at);
    CREATE TABLE IF NOT EXISTS stats_hourly (
      bucket_at INTEGER PRIMARY KEY,
      avg_packets_hour REAL,
      max_packets_hour INTEGER,
      samples INTEGER NOT NULL,
      avg_packets_24h REAL,
      avg_nodes REAL,
      avg_observers REAL,
      avg_observations REAL,
      last_sampled_at INTEGER
    );
    CREATE TABLE IF NOT EXISTS stats_daily (
      bucket_at INTEGER PRIMARY KEY,
      avg_packets_hour REAL,
      max_packets_hour INTEGER,
      samples INTEGER NOT NULL,
      avg_packets_24h REAL,
      avg_nodes REAL,
      avg_observers REAL,
      avg_observations REAL,
      last_sampled_at INTEGER
    );
    CREATE TABLE IF NOT EXISTS stats_rollup_meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `);

  // Older databases predate per-sample activity tracking.
  const sampleColumns = db.prepare("PRAGMA table_info(node_score_samples)").all();
  if (!sampleColumns.some((column) => column.name === "last_activity_at")) {
    db.exec("ALTER TABLE node_score_samples ADD COLUMN last_activity_at INTEGER");
  }

  // Daily buckets are local-midnight based; rebuild older UTC-day rows once.
  const statsRollupVersion = "2026-10-26-local-day";
  const storedRollupVersion = db
    .prepare("SELECT value FROM stats_rollup_meta WHERE key = 'version'")
    .get();
  if (storedRollupVersion?.value !== statsRollupVersion) {
    db.transaction(() => {
      db.prepare("DELETE FROM stats_daily").run();
      db.prepare("INSERT OR REPLACE INTO stats_rollup_meta (key, value) VALUES ('version', ?)")
        .run(statsRollupVersion);
    })();
  }
}

export function createNodeMetricsStore(dbPath, {
  historyDays = 30,
  windowDays = 7,
  statsHistoryDays = 30,
  statsHourlyRetentionDays = 730,
  statsDailyRetentionDays = 1825,
  statsBucketMs = STATS_BUCKET_MS,
  incrementalRollups = true,
  readonly = false,
} = {}) {
  const db = openSqliteStore(dbPath, { readonly });
  if (!readonly) initializeSchema(db);
  const upsertSample = db.prepare(`
    INSERT INTO node_score_samples (
      public_key, sampled_at, usefulness_score, coverage_score,
      traffic_share_score, bridge_score, redundancy_score, last_activity_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(public_key, sampled_at) DO UPDATE SET
      usefulness_score = excluded.usefulness_score,
      coverage_score = excluded.coverage_score,
      traffic_share_score = excluded.traffic_share_score,
      bridge_score = excluded.bridge_score,
      redundancy_score = excluded.redundancy_score,
      last_activity_at = COALESCE(excluded.last_activity_at, node_score_samples.last_activity_at)
  `);
  const purgeSamples = db.prepare("DELETE FROM node_score_samples WHERE sampled_at < ?");
  const clearRollups = db.prepare("DELETE FROM node_score_rollups");
  const rebuildRollups = db.prepare(`
    INSERT INTO node_score_rollups (
      public_key, usefulness_score, coverage_score, traffic_share_score,
      bridge_score, redundancy_score, sample_count, first_sample_at, last_sample_at
    )
    SELECT
      public_key,
      AVG(usefulness_score),
      AVG(coverage_score),
      AVG(traffic_share_score),
      AVG(bridge_score),
      AVG(redundancy_score),
      COUNT(usefulness_score),
      MIN(sampled_at),
      MAX(sampled_at)
    FROM node_score_samples
    WHERE sampled_at >= ? AND usefulness_score IS NOT NULL
    GROUP BY public_key
  `);
  const readRollups = db.prepare("SELECT * FROM node_score_rollups");
  const clearMonth = db.prepare("DELETE FROM node_score_month");
  const rebuildMonth = db.prepare(`
    INSERT INTO node_score_month (
      public_key, usefulness_score, coverage_score, traffic_share_score,
      bridge_score, redundancy_score, sample_count
    )
    SELECT public_key, ${METRIC_FIELDS.map((field) => `AVG(${field})`).join(", ")}, COUNT(usefulness_score)
    FROM node_score_samples
    WHERE sampled_at >= ? AND sampled_at <= ?
    GROUP BY public_key
  `);
  const readMonth = db.prepare("SELECT * FROM node_score_month");
  const rebuildMonthTx = db.transaction((now) => {
    clearMonth.run();
    rebuildMonth.run(now - 30 * DAY_MS, now);
  });
  let lastMonthRollup = 0;
  const readSamples = db.prepare(`
    SELECT sampled_at, usefulness_score, coverage_score, traffic_share_score,
      bridge_score, redundancy_score, last_activity_at
    FROM node_score_samples
    WHERE public_key = ? AND sampled_at >= ?
    ORDER BY sampled_at
  `);
  const readUsefulnessSample = db.prepare(`
    SELECT sampled_at, usefulness_score
    FROM node_score_samples
    WHERE public_key = ? AND sampled_at BETWEEN ? AND ? AND usefulness_score IS NOT NULL
    ORDER BY sampled_at DESC
    LIMIT 1
  `);
  const readOldestUsefulnessSample = db.prepare(`
    SELECT sampled_at, usefulness_score
    FROM node_score_samples
    WHERE public_key = ? AND sampled_at BETWEEN ? AND ? AND usefulness_score IS NOT NULL
    ORDER BY sampled_at
    LIMIT 1
  `);
  const upsertStats = db.prepare(`
    INSERT INTO stats_samples (
      bucket_at, sampled_at, packets_last_hour, packets_last_24h,
      total_observations, total_nodes, total_observers
    ) VALUES (
      @bucket_at, @sampled_at, @packets_last_hour, @packets_last_24h,
      @total_observations, @total_nodes, @total_observers
    )
    ON CONFLICT(bucket_at) DO UPDATE SET
      sampled_at = excluded.sampled_at,
      packets_last_hour = excluded.packets_last_hour,
      packets_last_24h = excluded.packets_last_24h,
      total_observations = excluded.total_observations,
      total_nodes = excluded.total_nodes,
      total_observers = excluded.total_observers
  `);
  const purgeStats = db.prepare("DELETE FROM stats_samples WHERE bucket_at < ?");
  const readStats = db.prepare(`
    SELECT bucket_at, sampled_at, packets_last_hour, packets_last_24h,
      total_observations, total_nodes, total_observers
    FROM stats_samples
    WHERE bucket_at >= ?
    ORDER BY bucket_at
  `);
  const rollupHourly = db.prepare(`
    INSERT OR REPLACE INTO stats_hourly (
      bucket_at, avg_packets_hour, max_packets_hour, samples,
      avg_packets_24h, avg_nodes, avg_observers, avg_observations, last_sampled_at
    )
    SELECT
      CAST(bucket_at / 3600000 AS INTEGER) * 3600000,
      AVG(packets_last_hour),
      MAX(packets_last_hour),
      COUNT(packets_last_hour),
      AVG(packets_last_24h),
      AVG(total_nodes),
      AVG(total_observers),
      AVG(total_observations),
      MAX(sampled_at)
    FROM stats_samples
    WHERE bucket_at >= ? AND bucket_at < ?
    GROUP BY CAST(bucket_at / 3600000 AS INTEGER)
  `);
  const rollupDaily = db.prepare(`
    INSERT OR REPLACE INTO stats_daily (
      bucket_at, avg_packets_hour, max_packets_hour, samples,
      avg_packets_24h, avg_nodes, avg_observers, avg_observations, last_sampled_at
    )
    SELECT
      CAST(strftime('%s', datetime(bucket_at / 1000, 'unixepoch', 'localtime', 'start of day'), 'utc') AS INTEGER) * 1000,
      SUM(avg_packets_hour * samples) / NULLIF(SUM(samples), 0),
      MAX(max_packets_hour),
      SUM(samples),
      SUM(avg_packets_24h * samples) / NULLIF(SUM(samples), 0),
      SUM(avg_nodes * samples) / NULLIF(SUM(samples), 0),
      SUM(avg_observers * samples) / NULLIF(SUM(samples), 0),
      SUM(avg_observations * samples) / NULLIF(SUM(samples), 0),
      MAX(last_sampled_at)
    FROM stats_hourly
    WHERE bucket_at >= ? AND bucket_at < ?
    GROUP BY CAST(strftime('%s', datetime(bucket_at / 1000, 'unixepoch', 'localtime', 'start of day'), 'utc') AS INTEGER)
  `);
  const purgeHourly = db.prepare("DELETE FROM stats_hourly WHERE bucket_at < ?");
  const purgeDaily = db.prepare("DELETE FROM stats_daily WHERE bucket_at < ?");
  const readHourly = db.prepare(`
    SELECT bucket_at, avg_packets_hour, max_packets_hour, samples, last_sampled_at
    FROM stats_hourly WHERE bucket_at >= ? ORDER BY bucket_at
  `);
  const readDaily = db.prepare(`
    SELECT bucket_at, avg_packets_hour, max_packets_hour, samples, last_sampled_at
    FROM stats_daily WHERE bucket_at >= ? ORDER BY bucket_at
  `);

  // Use SQLite's local calendar just like rollupDaily, including 23/25 hour days.
  const dayBounds = db.prepare(`
    SELECT
      strftime('%s', @time / 1000, 'unixepoch', 'localtime', 'start of day', 'utc') * 1000 AS start,
      strftime('%s', @time / 1000, 'unixepoch', 'localtime', 'start of day', '+1 day', 'utc') * 1000 AS end
  `);
  let lastHourlyRollup = 0;
  let lastDailyRollup = 0;
  let changedHour = Infinity;
  let changedDay = Infinity;

  // Keep the original partial oldest bucket when retention advances. Rebuild
  // all retained buckets on first use, then only this edge and the changed tail.
  function rollupRange(statement, cutoff, end, tail, firstEnd) {
    if (incrementalRollups && tail > firstEnd && firstEnd < end) {
      statement.run(cutoff, firstEnd);
      statement.run(tail, end);
    } else {
      statement.run(cutoff, end);
    }
  }

  function rollupStats(now = Date.now(), diagnostics) {
    const hourEnd = Math.floor(now / HOUR_MS) * HOUR_MS;
    if (hourEnd > lastHourlyRollup) {
      const started = diagnostics && performance.now();
      const cutoff = now - statsHistoryDays * DAY_MS;
      const tail = Math.min(lastHourlyRollup, changedHour);
      rollupRange(rollupHourly, cutoff, hourEnd, tail, (Math.floor(cutoff / HOUR_MS) + 1) * HOUR_MS);
      // The leading partial hour can affect a past daily average.
      changedDay = Math.min(changedDay, tail, Math.floor(cutoff / HOUR_MS) * HOUR_MS);
      changedHour = Infinity;
      purgeHourly.run(now - statsHourlyRetentionDays * DAY_MS);
      if (diagnostics) diagnostics.hourlyMs = performance.now() - started;
      lastHourlyRollup = hourEnd;
    }
    const dayEnd = Math.floor(now / DAY_MS) * DAY_MS;
    if (dayEnd > lastDailyRollup) {
      const started = diagnostics && performance.now();
      const cutoff = now - statsHourlyRetentionDays * DAY_MS;
      const tail = dayBounds.get({ time: Math.min(lastDailyRollup, changedDay) }).start;
      rollupRange(rollupDaily, cutoff, dayEnd, tail, dayBounds.get({ time: cutoff }).end);
      purgeDaily.run(now - statsDailyRetentionDays * DAY_MS);
      if (diagnostics) diagnostics.dailyMs = performance.now() - started;
      changedDay = Infinity;
      lastDailyRollup = dayEnd;
    }
  }

  const recordNodes = db.transaction((nodes, now, timing) => {
    timing?.mark("beginMs");
    const sampledAt = Math.floor(now / HOUR_MS) * HOUR_MS;
    let recorded = 0;
    for (const node of nodes) {
      const publicKey = String(node.public_key || "").toLowerCase();
      if (!publicKey) continue;
      const metrics = METRIC_FIELDS.map((field) => finiteNumber(node[field]));
      if (metrics.every((value) => value == null)) continue;
      upsertSample.run(publicKey, sampledAt, ...metrics, nodeActivityAt(node));
      recorded += 1;
    }
    timing?.mark("samplesMs");
    purgeSamples.run(now - historyDays * DAY_MS);
    timing?.mark("purgeMs");
    clearRollups.run();
    timing?.mark("clearRollupsMs");
    rebuildRollups.run(now - windowDays * DAY_MS);
    timing?.mark("rebuildRollupsMs");
    const monthDue = now - lastMonthRollup >= 30 * 60_000;
    if (timing) timing.fields.monthRollupRan = monthDue;
    if (monthDue) {
      const startedAt = Date.now();
      rebuildMonthTx(now);
      timing?.mark("monthRollupMs");
      lastMonthRollup = now;
      const duration = Date.now() - startedAt;
      if (duration > 500) console.warn(`Monthly score rollup took ${duration} ms`);
    }
    return recorded;
  });

  function decorateNodes(nodes, now = Date.now()) {
    const startedAt = Date.now();
    const rollups = new Map(readRollups.all().map((row) => [row.public_key, row]));
    const monthRollups = new Map(readMonth.all().map((row) => [row.public_key, row]));
    const decoratedNodes = nodes.map((node) => {
      const key = String(node.public_key || "").toLowerCase();
      const rollup = rollups.get(key);
      const month = monthRollups.get(key);
      if (!rollup && !month) return node;
      const decorated = { ...node };
      if (month) for (const field of METRIC_FIELDS) decorated[`month_${field}`] = month[field];
      if (!rollup) return decorated;
      for (const field of METRIC_FIELDS) decorated[`long_term_${field}`] = rollup[field];
      decorated.long_term_sample_count = rollup.sample_count;
      decorated.long_term_first_sample = new Date(rollup.first_sample_at).toISOString();
      decorated.long_term_last_sample = new Date(rollup.last_sample_at).toISOString();
      return decorated;
    });
    const duration = Date.now() - startedAt;
    if (duration > 250) console.warn(`Node decoration took ${duration} ms`);
    return decoratedNodes;
  }

  function history(publicKey, days = 7, now = Date.now()) {
    const key = String(publicKey || "").toLowerCase();
    if (!key) return [];
    const rows = readSamples.all(key, now - Math.max(1, days) * DAY_MS);
    const activities = rows.map((row) => finiteNumber(row.last_activity_at));
    // Legacy rows have no activity timestamp. Propagate the first known value
    // backwards so an ongoing outage is visible in the existing history too.
    let nextActivity = null;
    for (let index = rows.length - 1; index >= 0; index -= 1) {
      if (activities[index] != null) nextActivity = activities[index];
      else if (nextActivity != null) activities[index] = nextActivity;
    }
    return rows.map((row, index) => {
      const activityAt = activities[index];
      return {
        sampledAt: new Date(row.sampled_at).toISOString(),
        usefulness: row.usefulness_score,
        coverage: row.coverage_score,
        trafficShare: row.traffic_share_score,
        bridge: row.bridge_score,
        redundancy: row.redundancy_score,
        lastActivityAt: activityAt == null ? null : new Date(activityAt).toISOString(),
        active: activityAt == null ? null : row.sampled_at - activityAt <= OUTAGE_AFTER_MS,
      };
    });
  }

  function usefulnessChanges(nodes, now = Date.now()) {
    const seen = new Set();
    const capturedAt = new Date(now).toISOString();
    const rankings = Object.fromEntries(Object.entries(USEFULNESS_PERIOD_HOURS).map(([period, hours]) => [
      period, { period, hours, days: hours / 24, capturedAt, compared: 0, rising: [], falling: [] },
    ]));
    const periods = Object.values(rankings);
    for (const node of nodes) {
      if (node.role !== "repeater") continue;
      const key = String(node.public_key || "").toLowerCase();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      const current = readUsefulnessSample.get(key, now - USEFULNESS_SAMPLE_TOLERANCE_MS, now);
      if (!current) continue;
      for (const ranking of periods) {
        const target = current.sampled_at - ranking.hours * HOUR_MS;
        const tolerance = ranking.hours === 1 ? 0 : USEFULNESS_SAMPLE_TOLERANCE_MS;
        // The 30-day history may already have pruned the exact reference hour.
        const previous = ranking.period === "30d"
          ? readOldestUsefulnessSample.get(key, target, target + tolerance)
          : readUsefulnessSample.get(key, target - tolerance, target);
        if (!previous) continue;
        if (!Number.isFinite(previous.usefulness_score) || !Number.isFinite(current.usefulness_score)) continue;
        ranking.compared += 1;
        if (previous.usefulness_score < USEFULNESS_MIN_BASELINE) continue;
        const change = Math.round((current.usefulness_score - previous.usefulness_score) * 1000) / 10;
        if (change === 0) continue;
        (change > 0 ? ranking.rising : ranking.falling).push({
          key,
          name: String(node.name || ""),
          previous: previous.usefulness_score,
          current: current.usefulness_score,
          previousAt: new Date(previous.sampled_at).toISOString(),
          currentAt: new Date(current.sampled_at).toISOString(),
          change,
        });
      }
    }
    for (const ranking of periods) {
      ranking.rising = ranking.rising.sort((a, b) => b.change - a.change || a.key.localeCompare(b.key)).slice(0, 10);
      ranking.falling = ranking.falling.sort((a, b) => a.change - b.change || a.key.localeCompare(b.key)).slice(0, 10);
    }
    return rankings;
  }

  function recordStats(stats, now = Date.now(), diagnostics) {
    const packetsLastHour = finiteNumber(stats?.packetsLastHour);
    const packetsLast24h = finiteNumber(stats?.packetsLast24h);
    if (packetsLastHour == null && packetsLast24h == null) return null;
    const bucketAt = Math.floor(now / statsBucketMs) * statsBucketMs;
    const started = diagnostics && performance.now();
    upsertStats.run({
      bucket_at: bucketAt,
      packets_last_24h: packetsLast24h,
      packets_last_hour: packetsLastHour,
      sampled_at: now,
      total_nodes: finiteNumber(stats?.totalNodes),
      total_observers: finiteNumber(stats?.totalObservers),
      total_observations: finiteNumber(stats?.totalObservations),
    });
    changedHour = Math.min(changedHour, Math.floor(bucketAt / HOUR_MS) * HOUR_MS);
    const written = diagnostics && performance.now();
    purgeStats.run(now - statsHistoryDays * DAY_MS);
    if (diagnostics) {
      diagnostics.upsertMs = written - started;
      diagnostics.pruneMs = performance.now() - written;
    }
    rollupStats(now, diagnostics);
    return bucketAt;
  }

  function statsSeries(sinceMs) {
    return readStats.all(Math.floor(Number(sinceMs) || 0)).map((row) => ({
      bucketAt: row.bucket_at,
      packetsLast24h: row.packets_last_24h,
      packetsLastHour: row.packets_last_hour,
      sampledAt: row.sampled_at,
      totalNodes: row.total_nodes,
      totalObservers: row.total_observers,
      totalObservations: row.total_observations,
    }));
  }

  function statsRollupSeries(sinceMs, granularity = "hour") {
    const rows = granularity === "day"
      ? readDaily.all(Math.floor(Number(sinceMs) || 0))
      : readHourly.all(Math.floor(Number(sinceMs) || 0));
    return rows.map((row) => ({
      bucketAt: row.bucket_at,
      packetsLastHour: row.avg_packets_hour,
      peak: row.max_packets_hour,
      samples: row.samples,
      sampledAt: row.last_sampled_at,
    }));
  }

  return {
    close: () => db.close(),
    decorateNodes,
    history,
    recordNodes(nodes, now = Date.now(), timing) {
      if (!timing) return recordNodes(nodes, now);
      const start = performance.now();
      timing.mark("prepareMs");
      try {
        return recordNodes(nodes, now, timing);
      } finally {
        // Includes commit or rollback. The partial phase on error is not lock time.
        timing.mark("transactionEndMs");
        timing.fields.transactionMs = performance.now() - start;
      }
    },
    recordStats,
    rollupStats: (now = Date.now()) => rollupStats(now),
    statsRollupSeries,
    statsSeries,
    usefulnessChanges,
  };
}
