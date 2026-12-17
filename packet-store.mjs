import { openSqliteStore } from "./sqlite-store.mjs";

const DEFAULT_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
const DEFAULT_MAX_ROWS = 500_000;

function safeArray(text) {
  try {
    const value = JSON.parse(text || "[]");
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
}

export function summarizeSnrSamples(values) {
  const samples = (values || []).map(Number).filter(Number.isFinite).sort((a, b) => a - b);
  if (!samples.length) {
    return { samples: 0, median: null, variance: null, stdDev: null, mean: null, min: null, max: null };
  }
  const count = samples.length;
  const mean = samples.reduce((sum, value) => sum + value, 0) / count;
  const middle = Math.floor(count / 2);
  const median = count % 2 ? samples[middle] : (samples[middle - 1] + samples[middle]) / 2;
  const variance = samples.reduce((sum, value) => sum + (value - mean) ** 2, 0) / count;
  return {
    samples: count,
    median,
    variance,
    stdDev: Math.sqrt(variance),
    mean,
    min: samples[0],
    max: samples.at(-1),
  };
}

export function createNeighborQuery(db) {
  const neighborRoutes = db.prepare(`
    SELECT resolved_path, observed_at FROM packet_routes
    WHERE observed_at >= ? AND observed_at <= ? AND instr(lower(resolved_path), ?) > 0
  `);
  const neighborCache = new Map();
  return (key, since, now) => {
    const startedAt = Date.now();
    const cached = neighborCache.get(key);
    if (cached && now >= cached.at && now - cached.at < 60_000 && now - since === cached.window) return cached.rows;
    const neighbors = new Map();
    for (const row of neighborRoutes.iterate(since, now, key)) {
      const path = safeArray(row.resolved_path).map((hop) => String(hop ?? "").toLowerCase());
      for (let i = 0; i + 1 < path.length; i++) {
        const a = path[i], b = path[i + 1];
        const other = a === key ? b : b === key ? a : "";
        if (other === key || !/^[0-9a-f]{64}$/.test(other)) continue;
        const entry = neighbors.get(other) || { key: other, count: 0, lastAt: 0 };
        entry.count++;
        entry.lastAt = Math.max(entry.lastAt, row.observed_at);
        neighbors.set(other, entry);
      }
    }
    const rows = [...neighbors.values()];
    neighborCache.delete(key);
    neighborCache.set(key, { at: now, window: now - since, rows });
    if (neighborCache.size > 100) neighborCache.delete(neighborCache.keys().next().value);
    const duration = Date.now() - startedAt;
    if (duration > 250) console.warn(`Slow DB neighborsSince ${duration} ms`);
    return rows;
  };
}

// Group from the covering time index. The primary key is hash-ordered and
// otherwise invites a full scan with a table lookup for every observation.
export const distinctPacketSql = `
  SELECT COUNT(*) AS total FROM (
    SELECT hash FROM packet_routes INDEXED BY packet_routes_time_hash
    WHERE observed_at >= ? GROUP BY hash
  )
`;

export function createAdvertCountsQuery(db) {
  // decoded_json and payload_type both require table rows. Scan them in
  // storage order instead of visiting the whole archive in hash order.
  const selectAdvertsSince = db.prepare(`
    SELECT hash, MAX(decoded_json) AS decoded_json
    FROM packet_routes NOT INDEXED
    WHERE payload_type = 4 AND observed_at >= ?
    GROUP BY hash
  `);
  return (sinceMs, diagnostics) => {
    const counts = new Map();
    if (diagnostics) Object.assign(diagnostics, { rows: 0, jsonMs: 0 });
    for (const row of selectAdvertsSince.iterate(Math.floor(Number(sinceMs) || 0))) {
      if (diagnostics) diagnostics.rows++;
      if (!row.hash) continue;
      let decoded;
      const started = diagnostics && performance.now();
      try {
        decoded = JSON.parse(row.decoded_json || "{}");
      } catch {
        continue;
      } finally {
        if (diagnostics) diagnostics.jsonMs += performance.now() - started;
      }
      const key = String(decoded?.pubKey || decoded?.publicKey || decoded?.public_key || "").toLowerCase();
      if (!/^[0-9a-f]{64}$/.test(key)) continue;
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    return counts;
  };
}

export function createPacketStore(dbPath, {
  retentionMs = DEFAULT_RETENTION_MS,
  maxRows = DEFAULT_MAX_ROWS,
} = {}) {
  const db = openSqliteStore(dbPath);
  db.exec(`
    CREATE TABLE IF NOT EXISTS packet_routes (
      hash TEXT NOT NULL,
      observer_id TEXT NOT NULL,
      observed_at INTEGER NOT NULL,
      payload_type INTEGER,
      route_type INTEGER,
      path_hash_bytes INTEGER,
      path_json TEXT,
      resolved_path TEXT,
      observer_name TEXT,
      observer_iata TEXT,
      scope_name TEXT,
      snr REAL,
      rssi REAL,
      decoded_json TEXT,
      raw_hex TEXT,
      PRIMARY KEY (hash, observer_id)
    );
    CREATE INDEX IF NOT EXISTS packet_routes_time ON packet_routes (observed_at);
    CREATE INDEX IF NOT EXISTS packet_routes_time_hash ON packet_routes (observed_at, hash);
  `);
  const columns = new Set(db.prepare("PRAGMA table_info(packet_routes)").all().map((column) => column.name));
  if (!columns.has("scope_name")) {
    db.exec("ALTER TABLE packet_routes ADD COLUMN scope_name TEXT");
  }

  const upsert = db.prepare(`
    INSERT INTO packet_routes (
      hash, observer_id, observed_at, payload_type, route_type, path_hash_bytes,
      path_json, resolved_path, observer_name, observer_iata, scope_name, snr, rssi, decoded_json, raw_hex
    ) VALUES (
      @hash, @observer_id, @observed_at, @payload_type, @route_type, @path_hash_bytes,
      @path_json, @resolved_path, @observer_name, @observer_iata, @scope_name, @snr, @rssi, @decoded_json, @raw_hex
    )
    ON CONFLICT(hash, observer_id) DO UPDATE SET
      observed_at = excluded.observed_at,
      payload_type = excluded.payload_type,
      route_type = excluded.route_type,
      path_hash_bytes = excluded.path_hash_bytes,
      path_json = excluded.path_json,
      resolved_path = CASE
        WHEN excluded.resolved_path != '[]' THEN excluded.resolved_path
        ELSE packet_routes.resolved_path
      END,
      observer_name = excluded.observer_name,
      observer_iata = excluded.observer_iata,
      scope_name = COALESCE(excluded.scope_name, packet_routes.scope_name),
      snr = excluded.snr,
      rssi = excluded.rssi,
      decoded_json = excluded.decoded_json,
      raw_hex = excluded.raw_hex
  `);
  const selectSince = db.prepare(`
    SELECT hash, observer_id, observed_at, payload_type, route_type, path_hash_bytes,
      path_json, resolved_path, observer_name, observer_iata, scope_name, snr, rssi, decoded_json
    FROM packet_routes
    WHERE observed_at >= ?
    ORDER BY observed_at DESC
    LIMIT ?
  `);
  const selectRange = db.prepare(`
    SELECT hash, observer_id, observed_at, payload_type, route_type, path_hash_bytes,
      path_json, resolved_path, observer_name, observer_iata, scope_name, snr, rssi, decoded_json
    FROM packet_routes
    WHERE observed_at >= ? AND observed_at <= ?
    ORDER BY observed_at DESC
    LIMIT ?
  `);
  const selectHash = db.prepare(`
    SELECT hash, observer_id, observed_at, payload_type, route_type, path_hash_bytes,
      path_json, resolved_path, observer_name, observer_iata, scope_name, snr, rssi, decoded_json
    FROM packet_routes
    WHERE hash = ?
    ORDER BY observed_at DESC
  `);
  const selectPayloadType = db.prepare(`
    SELECT hash, observer_id, observed_at, payload_type, raw_hex
    FROM packet_routes
    WHERE payload_type = ?
    ORDER BY observed_at ASC
    LIMIT ?
  `);
  const selectRelay = db.prepare(`
    SELECT observed_at, path_json, scope_name
    FROM packet_routes
    WHERE observed_at >= ? AND path_hash_bytes >= ? AND path_json LIKE ?
    ORDER BY observed_at DESC
    LIMIT 20000
  `);
  const searchHashPrefix = db.prepare(`
    SELECT hash, MAX(observed_at) AS observed_at, payload_type, observer_id, observer_name
    FROM packet_routes
    WHERE hash >= ? AND hash < ?
    GROUP BY hash
    ORDER BY observed_at DESC
    LIMIT ?
  `);
  const overviewTotals = db.prepare(`
    SELECT
      COUNT(*) AS total,
      COUNT(DISTINCT hash) AS unique_hashes,
      COUNT(DISTINCT observer_id) AS observers,
      SUM(CASE WHEN snr IS NOT NULL THEN 1 ELSE 0 END) AS snr_samples,
      AVG(snr) AS snr_avg,
      MIN(snr) AS snr_min,
      MAX(snr) AS snr_max
    FROM packet_routes
    WHERE observed_at >= ? AND observed_at <= ?
  `);
  const overviewTypes = db.prepare(`
    SELECT payload_type AS payload_type, COUNT(*) AS count
    FROM packet_routes
    WHERE observed_at >= ? AND observed_at <= ?
    GROUP BY payload_type
    ORDER BY count DESC, payload_type ASC
  `);
  const nodeActivityTotals = db.prepare(`
    SELECT
      COUNT(*) AS observations,
      COUNT(DISTINCT hash) AS unique_hashes,
      COUNT(DISTINCT observer_id) AS observers,
      SUM(CASE WHEN snr IS NOT NULL THEN 1 ELSE 0 END) AS snr_samples,
      AVG(snr) AS snr_avg,
      MIN(snr) AS snr_min,
      MAX(snr) AS snr_max,
      MIN(observed_at) AS first_at,
      MAX(observed_at) AS last_at
    FROM packet_routes
    WHERE observed_at >= ? AND observed_at <= ?
      AND UPPER(resolved_path) LIKE ?
  `);
  const selectLinkRows = db.prepare(`
    SELECT hash, observed_at, snr, resolved_path
    FROM packet_routes
    WHERE observed_at >= ? AND observed_at <= ?
      AND UPPER(resolved_path) LIKE ?
      AND UPPER(resolved_path) LIKE ?
    ORDER BY observed_at ASC
  `);
  const nodeActivityAdverts = db.prepare(`
    SELECT COUNT(*) AS adverts
    FROM packet_routes
    WHERE observed_at >= ? AND observed_at <= ?
      AND payload_type = 4
      AND LOWER(decoded_json) LIKE ?
  `);
  const overviewHops = db.prepare(`
    SELECT
      COUNT(*) AS samples,
      AVG(hops) AS avg_hops,
      MIN(hops) AS min_hops,
      MAX(hops) AS max_hops
    FROM (
      SELECT MAX(
        CASE
          WHEN resolved_path IS NOT NULL AND resolved_path != '[]' AND json_valid(resolved_path)
            THEN json_array_length(resolved_path) - 1
          WHEN path_json IS NOT NULL AND path_json != '[]' AND json_valid(path_json)
            THEN json_array_length(path_json) - 1
          ELSE 0
        END,
        0
      ) AS hops
      FROM packet_routes
      WHERE observed_at >= ? AND observed_at <= ?
    )
    WHERE hops > 0
  `);
  const purgeOld = db.prepare("DELETE FROM packet_routes WHERE observed_at < ?");
  const purgeOverflow = db.prepare(`
    DELETE FROM packet_routes WHERE rowid IN (
      SELECT rowid FROM packet_routes ORDER BY observed_at ASC LIMIT ?
    )
  `);
  const countRows = db.prepare("SELECT COUNT(*) AS total FROM packet_routes");
  let distinctCache = null;
  const oldestRow = db.prepare("SELECT MIN(observed_at) AS oldest FROM packet_routes");
  const newestRow = db.prepare("SELECT MAX(observed_at) AS newest FROM packet_routes");
  const countDistinctSince = db.prepare(distinctPacketSql);

  const record = db.transaction((rows) => {
    let stored = 0;
    for (const row of rows) {
      if (!row.hash || !row.observer_id || !Number.isFinite(row.observed_at)) continue;
      upsert.run(row);
      stored += 1;
    }
    distinctCache = null;
    return stored;
  });

  return {
    neighborsSince: createNeighborQuery(db),
    close: () => db.close(),
    count: () => countRows.get().total,
    countDistinctSince: (sinceMs) => {
      const since = Math.floor(sinceMs);
      const now = Date.now();
      if (distinctCache && now - distinctCache.at < 5 * 60_000 && distinctCache.since === since) {
        return distinctCache.total;
      }
      const startedAt = Date.now();
      const total = countDistinctSince.get(since).total;
      distinctCache = { at: now, since, total };
      const duration = Date.now() - startedAt;
      if (duration > 250) console.warn(`Slow DB countDistinctSince ${duration} ms`);
      return total;
    },
    newest: () => newestRow.get().newest,
    oldest: () => oldestRow.get().oldest,
    prune: (now = Date.now()) => {
      const startedAt = Date.now();
      purgeOld.run(now - retentionMs);
      const total = countRows.get().total;
      if (total > maxRows) purgeOverflow.run(total - maxRows);
      distinctCache = null;
      const duration = Date.now() - startedAt;
      if (duration > 250) console.warn(`Slow DB prune ${duration} ms`);
    },
    querySince: (sinceMs, limit = 4000, untilMs = null) => {
      const startedAt = Date.now();
      const selected = untilMs == null
        ? selectSince.all(Math.floor(sinceMs), Math.floor(limit))
        : selectRange.all(Math.floor(sinceMs), Math.floor(untilMs), Math.floor(limit));
      const rows = selected.map((row) => ({
        ...row,
        resolved_path: safeArray(row.resolved_path),
      }));
      const duration = Date.now() - startedAt;
      if (duration > 250) console.warn(`Slow DB querySince ${rows.length} rows ${duration} ms`);
      return rows;
    },
    linkAnalytics: (fromKey, toKey, sinceMs, untilMs = Date.now()) => {
      const from = String(fromKey || "").toUpperCase();
      const to = String(toKey || "").toUpperCase();
      if (!/^[0-9A-F]{64}$/.test(from) || !/^[0-9A-F]{64}$/.test(to) || from === to) return null;
      const since = Math.floor(sinceMs);
      const until = Math.floor(untilMs);
      let forward = 0;
      let backward = 0;
      let observations = 0;
      let firstAt = null;
      let lastAt = null;
      const hashes = new Set();
      const snrValues = [];
      for (const row of selectLinkRows.iterate(since, until, `%${from}%`, `%${to}%`)) {
        const path = safeArray(row.resolved_path).map((hop) => String(hop || "").toUpperCase());
        for (let index = 0; index + 1 < path.length; index += 1) {
          const left = path[index];
          const right = path[index + 1];
          if (left === from && right === to) forward += 1;
          else if (left === to && right === from) backward += 1;
          else continue;
          observations += 1;
          if (row.hash) hashes.add(row.hash);
          if (row.snr != null && Number.isFinite(Number(row.snr))) snrValues.push(Number(row.snr));
          const observedAt = Number(row.observed_at);
          if (Number.isFinite(observedAt)) {
            firstAt = firstAt == null ? observedAt : Math.min(firstAt, observedAt);
            lastAt = lastAt == null ? observedAt : Math.max(lastAt, observedAt);
          }
        }
      }
      return {
        observations,
        uniqueHashes: hashes.size,
        directions: { forward, backward },
        snr: summarizeSnrSamples(snrValues),
        firstAt,
        lastAt,
      };
    },
    nodeActivity: (publicKey, sinceMs, untilMs = Date.now()) => {
      const key = String(publicKey || "").toUpperCase();
      if (!/^[0-9A-F]{64}$/.test(key)) return null;
      const since = Math.floor(sinceMs);
      const until = Math.floor(untilMs);
      const totals = nodeActivityTotals.get(since, until, `%${key}%`);
      const adverts = nodeActivityAdverts.get(since, until, `%${key.toLowerCase()}%`);
      return {
        observations: totals.observations || 0,
        uniqueHashes: totals.unique_hashes || 0,
        observers: totals.observers || 0,
        adverts: adverts.adverts || 0,
        snr: {
          samples: totals.snr_samples || 0,
          avg: totals.snr_avg,
          min: totals.snr_min,
          max: totals.snr_max,
        },
        firstAt: totals.first_at ?? null,
        lastAt: totals.last_at ?? null,
      };
    },
    overview: (sinceMs, untilMs = Date.now()) => {
      const since = Math.floor(sinceMs);
      const until = Math.floor(untilMs);
      const totals = overviewTotals.get(since, until);
      const hops = overviewHops.get(since, until);
      return {
        total: totals.total || 0,
        uniqueHashes: totals.unique_hashes || 0,
        observers: totals.observers || 0,
        byType: overviewTypes.all(since, until).map((row) => ({
          type: row.payload_type,
          count: row.count,
        })),
        snr: {
          samples: totals.snr_samples || 0,
          avg: totals.snr_avg,
          min: totals.snr_min,
          max: totals.snr_max,
        },
        hops: {
          samples: hops.samples || 0,
          avg: hops.avg_hops,
          min: hops.min_hops,
          max: hops.max_hops,
        },
      };
    },
    advertCountsSince: createAdvertCountsQuery(db),
    queryPayloadType: (payloadType, limit = 20_000) => selectPayloadType.all(
      Math.floor(Number(payloadType) || 0),
      Math.max(1, Math.min(100_000, Math.floor(Number(limit) || 20_000))),
    ),
    queryHash: (hash) => selectHash.all(String(hash || "").toLowerCase()).map((row) => ({
      ...row,
      resolved_path: safeArray(row.resolved_path),
    })),
    relayStats: (prefix, hashBytes = 2, now = Date.now()) => {
      const value = String(prefix || "").toUpperCase();
      const bytes = Math.max(2, Number(hashBytes) || 2);
      if (!/^[0-9A-F]{4,6}$/.test(value)) return null;
      const rows = selectRelay.all(now - 24 * 60 * 60 * 1000, bytes, `%${value}%`);
      let lastRelayed = 0;
      let relayCount1h = 0;
      let relayCount24h = 0;
      let unscopedRelay24h = 0;
      for (const row of rows) {
        let path = [];
        try { path = JSON.parse(row.path_json || "[]"); } catch { path = []; }
        if (!Array.isArray(path)) continue;
        if (!path.some((hop) => {
          const token = String(hop || "").toUpperCase();
          return token.length >= bytes * 2 && token.startsWith(value);
        })) continue;
        const observed = Number(row.observed_at) || 0;
        lastRelayed = Math.max(lastRelayed, observed);
        relayCount24h += 1;
        if (observed >= now - 60 * 60 * 1000) relayCount1h += 1;
        if (!String(row.scope_name || "").trim()) unscopedRelay24h += 1;
      }
      return {
        hashBytes: bytes,
        lastRelayed: lastRelayed || null,
        prefix: value,
        relayActive: lastRelayed >= now - 60 * 60 * 1000,
        relayCount1h,
        relayCount24h,
        unscopedRelay24h,
      };
    },
    searchHashPrefix: (prefix, limit = 20) => {
      const value = String(prefix || "").toLowerCase();
      if (!/^[0-9a-f]{2,64}$/.test(value)) return [];
      return searchHashPrefix.all(value, `${value}g`, Math.max(1, Math.min(100, Number(limit) || 20)));
    },
    record: (rows) => record(rows),
  };
}
