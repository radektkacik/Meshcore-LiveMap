import { methodNotAllowed } from "./http-utils.mjs";

function healthOptions(url, { limit = 50 } = {}) {
  const types = String(url.searchParams.get("types") || "all").toLowerCase() === "primary" ? "primary" : "all";
  const hashParam = url.searchParams.get("minHashBytes") ?? url.searchParams.get("hash");
  const minHashBytes = Math.min(3, Math.max(1, Math.floor(Number(hashParam) || 1)));
  const minObservations = Math.min(100, Math.max(1, Math.floor(Number(url.searchParams.get("minObservations")) || 5)));
  const rawLimit = url.searchParams.get("limit");
  const limitParam = rawLimit == null || rawLimit === "" ? NaN : Number(rawLimit);
  const rowLimit = Number.isFinite(limitParam) ? Math.min(1000, Math.max(1, Math.floor(limitParam))) : limit;
  const order = url.searchParams.get("order");
  const sizes = url.searchParams.get("sizes");
  return {
    types, minHashBytes, minObservations, limit: rowLimit,
    ...(["traffic", "snr"].includes(order) ? { order } : {}),
    ...(sizes != null ? { sizes: [1, 2, 3].filter(size => sizes.split(",").includes(String(size))) } : {}),
  };
}

export function createPacketRoutes(runtime, enforceReadRate) {
  const {
    addLocalDays, checkPacketHistory, healthPayload, historyRowToPacket, metricsStore, packetStore,
    recentPackets, sendJson, startOfLocalDay, statsCollectMs, statsDailyRetentionDays,
    statsHistoryDays,
  } = runtime;

  return {
    async "/api/search"(request, response, url) {
      if (request.method !== "GET" && request.method !== "HEAD") {
        methodNotAllowed(response, "GET");
        return;
      }
      if (!enforceReadRate(request, response)) return;
      const prefix = String(url.searchParams.get("hash") || "").trim();
      if (!/^[0-9a-fA-F]{2,64}$/.test(prefix)) {
        response.writeHead(400, { "Content-Type": "application/json; charset=utf-8" });
        response.end(JSON.stringify({ error: "Neplatný prefix hashe." }));
        return;
      }
      const limit = Math.min(Math.max(1, Number(url.searchParams.get("limit")) || 20), 50);
      const body = JSON.stringify({ hashes: packetStore.searchHashPrefix(prefix, limit), prefix });
      response.writeHead(200, {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
      });
      response.end(body);
      return;
    },

    async "/api/packet-routes"(request, response, url) {
      if (request.method !== "GET" && request.method !== "HEAD") {
        methodNotAllowed(response, "GET");
        return;
      }
      if (!enforceReadRate(request, response)) return;
      const hash = String(url.searchParams.get("hash") || "").trim().toLowerCase();
      if (!/^[0-9a-f]{4,64}$/.test(hash)) {
        sendJson(response, 400, { error: "Neplatný hash paketu." });
        return;
      }
      const packets = packetStore.queryHash(hash).map(historyRowToPacket);
      response.writeHead(200, {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
      });
      response.end(JSON.stringify({ count: packets.length, packets }));
      return;
    },

    async "/api/history"(request, response, url) {
      if (request.method !== "GET" && request.method !== "HEAD") {
        methodNotAllowed(response, "GET");
        return;
      }
      if (!enforceReadRate(request, response)) return;
      const sinceParam = url.searchParams.has("since") ? Number(url.searchParams.get("since")) : NaN;
      const limitParam = url.searchParams.has("limit") ? Number(url.searchParams.get("limit")) : NaN;
      const untilParam = url.searchParams.has("until") ? Number(url.searchParams.get("until")) : NaN;
      const since = Number.isFinite(sinceParam) ? sinceParam : Date.now() - 24 * 60 * 60 * 1000;
      const limit = Number.isFinite(limitParam) ? Math.min(Math.max(1, Math.floor(limitParam)), 20_000) : 4_000;
      const page = url.searchParams.get("page") === "1" && Number.isFinite(untilParam);
      const cursor = Number(url.searchParams.get("cursor"));
      const rows = page
        ? await (runtime.analytics ?? packetStore).querySince(since, limit + 1, untilParam,
            Number.isSafeInteger(cursor) && cursor > 0 ? cursor - 1 : Number.MAX_SAFE_INTEGER)
        : packetStore.querySince(since, limit + 1, Number.isFinite(untilParam) ? untilParam : null);
      const truncated = rows.length > limit;
      if (truncated) rows.pop();
      const next = page && truncated ? { until: rows.at(-1).observed_at, cursor: rows.at(-1).cursor_id } : undefined;
      const packets = rows.map(historyRowToPacket);
      response.writeHead(200, {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
      });
      response.end(JSON.stringify({ count: packets.length, packets, since, truncated, next, ...(Number.isFinite(untilParam) ? { until: untilParam } : {}) }));
      return;
    },

    async "/api/network-overview"(request, response, url) {
      if (request.method !== "GET" && request.method !== "HEAD") {
        methodNotAllowed(response, "GET");
        return;
      }
      if (!enforceReadRate(request, response)) return;
      const hoursParam = url.searchParams.has("hours") ? Number(url.searchParams.get("hours")) : NaN;
      const hours = Number.isFinite(hoursParam) ? Math.min(744, Math.max(1 / 3_600_000, hoursParam)) : 24;
      const untilParam = url.searchParams.has("until") ? Number(url.searchParams.get("until")) : NaN;
      const now = Date.now();
      const until = Number.isFinite(untilParam) && untilParam > 0 ? Math.min(Math.floor(untilParam), now) : Math.floor(now / 30_000) * 30_000;
      const since = until - Math.round(hours * 3_600_000);
      const packets = await (runtime.analytics ?? packetStore).overview(since, until);
      const health = typeof healthPayload === "function" ? healthPayload() : null;
      const resources = health ? {
        mqtt: {
          enabled: Boolean(health.mqtt?.enabled),
          connected: Boolean(health.mqtt?.connected),
        },
        nodes: health.caches?.nodes || null,
        stats: health.caches?.stats || null,
        storedPackets: health.packets?.stored ?? null,
      } : null;
      sendJson(response, 200, {
        generatedAt: new Date(now).toISOString(),
        since,
        until,
        hours,
        packets,
        oldest: packetStore.oldest?.() ?? null,
        ...(resources ? { resources } : {}),
      });
      return;
    },

    async "/api/network-health"(request, response, url) {
      if (request.method !== "GET" && request.method !== "HEAD") {
        methodNotAllowed(response, "GET");
        return;
      }
      if (!enforceReadRate(request, response)) return;
      const hoursParam = url.searchParams.has("hours") ? Number(url.searchParams.get("hours")) : NaN;
      const hours = Number.isFinite(hoursParam) ? Math.min(720, Math.max(1 / 60, hoursParam)) : 24;
      const untilParam = url.searchParams.has("until") ? Number(url.searchParams.get("until")) : NaN;
      const now = Date.now();
      const until = Number.isFinite(untilParam) && untilParam > 0 ? Math.min(Math.floor(untilParam), now) : Math.floor(now / 30_000) * 30_000;
      const since = until - Math.round(hours * 3_600_000);
      const health = await (runtime.analytics ?? packetStore).networkHealth(since, until, healthOptions(url));
      if (!health) {
        sendJson(response, 400, { error: "Neplatný časový rozsah sítě." });
        return;
      }
      sendJson(response, 200, {
        generatedAt: new Date(now).toISOString(),
        since,
        until,
        hours,
        oldest: typeof packetStore.oldest === "function" ? packetStore.oldest() ?? null : null,
        ...health,
      });
      return;
    },

    async "/api/network-report"(request, response, url) {
      if (request.method !== "GET" && request.method !== "HEAD") {
        methodNotAllowed(response, "GET");
        return;
      }
      if (!enforceReadRate(request, response)) return;
      const from = Number(url.searchParams.get("from"));
      const to = Number(url.searchParams.get("to"));
      const now = Date.now();
      if (!Number.isFinite(from) || !Number.isFinite(to) || from < 0 || to <= from
        || to - from > 31 * 86_400_000 || to > now + 60_000) {
        sendJson(response, 400, { error: "Neplatný časový rozsah reportu." });
        return;
      }
      const start = Math.floor(from);
      const end = Math.floor(to);
      const health = await (runtime.analytics ?? packetStore).networkHealth(start, end, healthOptions(url, { limit: 500 }));
      if (!health) {
        sendJson(response, 400, { error: "Neplatný časový rozsah reportu." });
        return;
      }
      sendJson(response, 200, {
        generatedAt: new Date(now).toISOString(),
        from: start,
        to: end,
        hours: (end - start) / 3_600_000,
        oldest: typeof packetStore.oldest === "function" ? packetStore.oldest() ?? null : null,
        ...health,
      });
      return;
    },

    async "/api/packet-history"(request, response, url) {
      if (request.method !== "GET" && request.method !== "HEAD") {
        methodNotAllowed(response, "GET");
        return;
      }
      if (!enforceReadRate(request, response, checkPacketHistory)) return;
      const hoursParam = url.searchParams.has("hours") ? Number(url.searchParams.get("hours")) : NaN;
      const hours = Number.isFinite(hoursParam) ? Math.min(Math.max(1, Math.round(hoursParam)), 8760) : 24;
      const granularity = hours <= 168 ? "hour" : "day";
      const bucketMs = granularity === "hour" ? 3_600_000 : 86_400_000;
      const points = granularity === "hour" ? hours : Math.ceil(hours / 24);
      const end = granularity === "hour"
        ? Math.floor(Date.now() / bucketMs) * bucketMs
        : addLocalDays(startOfLocalDay(Date.now()), -1);
      const since = granularity === "hour"
        ? end - (points - 1) * bucketMs
        : addLocalDays(end, -(points - 1));
      const series = [];
      if (granularity === "hour") {
        const byHour = new Map();
        for (const sample of metricsStore.statsSeries(since)) {
          const hour = Math.floor(sample.bucketAt / bucketMs) * bucketMs;
          const previous = byHour.get(hour);
          if (!previous || sample.bucketAt > previous.bucketAt) byHour.set(hour, sample);
        }
        for (let index = 0; index < points; index += 1) {
          const hour = since + index * bucketMs;
          const sample = byHour.get(hour);
          const value = sample ? Number(sample.packetsLastHour) : NaN;
          const nodes = sample ? Number(sample.totalNodes) : NaN;
          const observers = sample ? Number(sample.totalObservers) : NaN;
          series.push({
            hour,
            packets: Number.isFinite(value) ? value : null,
            nodes: Number.isFinite(nodes) ? nodes : null,
            observers: Number.isFinite(observers) ? observers : null,
            sampledAt: sample?.sampledAt || null,
          });
        }
      } else {
        const byDay = new Map(metricsStore.statsRollupSeries(since, "day").map((sample) => [sample.bucketAt, sample]));
        for (let index = 0; index < points; index += 1) {
          const day = addLocalDays(since, index);
          const sample = byDay.get(day);
          const value = sample ? Number(sample.packetsLastHour) : NaN;
          series.push({
            hour: day,
            packets: Number.isFinite(value) ? value : null,
            peak: sample?.peak ?? null,
            samples: sample?.samples ?? 0,
            sampledAt: sample?.sampledAt || null,
          });
        }
      }
      sendJson(response, 200, {
        bucketMs,
        collectMs: statsCollectMs,
        granularity,
        hours,
        points: series.length,
        retentionDays: granularity === "day" ? statsDailyRetentionDays : statsHistoryDays,
        series,
        since,
        source: granularity === "day" ? "stats-daily" : "stats-history",
      });
      return;
    },

    async "/api/recent"(request, response, url) {
      if (request.method !== "GET" && request.method !== "HEAD") {
        methodNotAllowed(response, "GET");
        return;
      }
      if (!enforceReadRate(request, response)) return;
      const secondsParam = url.searchParams.has("seconds") ? Number(url.searchParams.get("seconds")) : NaN;
      const seconds = Number.isFinite(secondsParam) ? Math.min(Math.max(1, secondsParam), 120) : 30;
      const limitParam = url.searchParams.has("limit") ? Number(url.searchParams.get("limit")) : NaN;
      const limit = Number.isFinite(limitParam) ? Math.min(Math.max(1, limitParam), 5_000) : 5_000;
      const cutoff = Date.now() - seconds * 1000;
      const packets = recentPackets.values()
        .filter((packet) => {
          const observedAt = Date.parse(packet.latest);
          return Number.isFinite(observedAt) && observedAt >= cutoff;
        })
        .slice(-limit);
      sendJson(response, 200, { count: packets.length, packets, seconds });
      return;
    },
  };
}
