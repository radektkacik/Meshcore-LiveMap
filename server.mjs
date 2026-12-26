import { createStatsRefresh, statsFailure } from "./stats-refresh.mjs";
import { statsDiagnostics } from "./stats-diagnostics.mjs";
import { createUpstreamCaches } from "./upstream-caches.mjs";
import { createReadStream, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { promisify } from "node:util";
import { execFile, fork } from "node:child_process";
import { Worker } from "node:worker_threads";
import { tmpdir } from "node:os";
import { dirname, extname, join } from "node:path";
import { TimeBoundRingBuffer } from "./backend-utils.mjs";
import { createNodeMetricsStore } from "./node-metrics.mjs";
import { createNodesResponse } from "./nodes-response.mjs";
import { createPacketStore } from "./packet-store.mjs";
import { createNeighborsClient } from "./neighbors-client.mjs";
import { createCzHealthStore } from "./cz-health-store.mjs";
import { createCzHealthHubStore } from "./czhealth-hub-store.mjs";
import { createCzHealthHubSync } from "./czhealth-hub-sync.mjs";
import { createVisitStatsStore } from "./visit-stats.mjs";
import { createFeedbackStore } from "./feedback.mjs";
import { createPhotoStore } from "./photos.mjs";
import { createNodeInfoStore } from "./node-info.mjs";
import { createCommentStore } from "./comments.mjs";
import { fetchRepeaterPage, validRepeaterSlug } from "./repeater-pages.mjs";
import { createTelegramAdmin } from "./telegram-admin.mjs";
import { createWatchAlertStore, createWatchedNodeAlerts } from "./watch-alerts.mjs";
import { createAdminAuth } from "./admin-auth.mjs";
import { createAdminPages } from "./admin-pages.mjs";
import { createCollectors } from "./collectors.mjs";
import { createElevationTerrain } from "./elevation-terrain.mjs";
import { createMonitor, startEventLoopMonitor } from "./monitor.mjs";
import { createHttpRequestHandler } from "./http-server.mjs";
import { createSecurityEvents } from "./security-events.mjs";
import { createTurnstile } from "./turnstile.mjs";
import { createAnalyticsClient } from "./analytics-client.mjs";
import { createMqttIngest } from "./mqtt-ingest.mjs";
import { packetToStoreRow } from "./packet-row.mjs";
import { createLegacyPages } from "./legacy-pages.mjs";
import { createRateLimiter, formatCsDate } from "./http-utils.mjs";

const port = Number(process.env.PORT || 4173);
const host = process.env.HOST || "0.0.0.0";
const dist = join(process.cwd(), "dist");
const buildManifestPath = join(dist, "build.json");
const upstream = process.env.CORESCOPE_URL || "https://analyzer.meshcore.cz";
const eventLoopMonitor = process.env.EVENT_LOOP_DIAGNOSTICS === "1" ? startEventLoopMonitor() : null;

function currentBuild() {
  try {
    const manifest = JSON.parse(readFileSync(buildManifestPath, "utf8"));
    if (typeof manifest.build === "string" && manifest.build) return manifest.build;
  } catch {}
  return process.env.BUILD_ID || null;
}
const requestBase = "http://localhost";
const upstreamTimeoutMs = Math.max(1, Number(process.env.UPSTREAM_TIMEOUT_MS || 15_000));
const statsTimeoutMs = Math.max(1_000, Number(process.env.STATS_TIMEOUT_MS || 5_000));
const statsCollectMs = Math.max(0, Number(process.env.STATS_COLLECT_MS ?? 5 * 60 * 1000));
const metricsWorkerEnabled = process.env.METRICS_MODE === "worker";
const statsHistoryDays = Math.max(1, Number(process.env.STATS_HISTORY_DAYS || 30));
const statsHourlyRetentionDays = Math.max(7, Number(process.env.STATS_HOURLY_RETENTION_DAYS || 730));
const statsDailyRetentionDays = Math.max(30, Number(process.env.STATS_DAILY_RETENTION_DAYS || 1825));
const metricsCollectionMs = 15 * 60 * 1000;
const scoreDbPath = process.env.SCORE_DB_PATH || join(process.cwd(), "data", "node-metrics.sqlite");
const metricsStore = createNodeMetricsStore(scoreDbPath, {
  statsBucketMs: statsCollectMs || 5 * 60 * 1000,
  statsDailyRetentionDays,
  statsHistoryDays,
  statsHourlyRetentionDays,
});
const packetDbPath = process.env.PACKET_DB_PATH || join(process.cwd(), "data", "packets.sqlite");
const getNeighbors = createNeighborsClient(packetDbPath);
const packetStore = createPacketStore(packetDbPath, {
  retentionMs: Math.max(1, Number(process.env.PACKET_RETENTION_MS || 7 * 24 * 60 * 60 * 1000)),
  maxRows: Math.max(1, Number(process.env.PACKET_MAX_ROWS || 500_000)),
});
const packetCollectionMs = Math.max(30_000, Number(process.env.PACKET_COLLECT_MS || 5 * 60 * 1000));
const healthDbPath = process.env.CZ_HEALTH_DB_PATH || join(process.cwd(), "data", "cz-health.sqlite");
const hubHealth = process.env.CZ_HEALTH_SOURCE === "hub";
const healthRetention = Math.max(90 * 86_400_000, Number(process.env.CZ_HEALTH_RETENTION_MS || 366 * 86_400_000));
const healthPath = hubHealth
  ? process.env.CZ_HEALTH_HUB_DB_PATH || join(process.cwd(), "data", "czhealth-hub.sqlite")
  : healthDbPath;
const healthStore = (hubHealth ? createCzHealthHubStore : createCzHealthStore)(healthPath, { retentionMs: healthRetention });
const healthHubSync = hubHealth ? createCzHealthHubSync({
  store: healthStore, baseUrl: process.env.CZHEALTH_API_URL,
  apiKey: process.env.CZHEALTH_API_KEY || process.env.CZ_HEALTH_HUB_API_KEY,
  clientId: process.env.CZHEALTH_CF_CLIENT_ID || process.env.CZ_HEALTH_CF_CLIENT_ID,
  clientSecret: process.env.CZHEALTH_CF_CLIENT_SECRET || process.env.CZ_HEALTH_CF_CLIENT_SECRET,
}) : null;
const visitsDbPath = process.env.VISITS_DB_PATH || join(process.cwd(), "data", "visits.sqlite");
const visitStore = createVisitStatsStore(visitsDbPath);
const feedbackDbPath = process.env.FEEDBACK_DB_PATH || join(process.cwd(), "data", "feedback.sqlite");
const feedbackStore = createFeedbackStore(feedbackDbPath);
const nodeInfoDbPath = process.env.NODE_INFO_DB_PATH || join(process.cwd(), "data", "node-info.sqlite");
const nodeInfoStore = createNodeInfoStore(nodeInfoDbPath);
const commentsDbPath = process.env.COMMENTS_DB_PATH || join(process.cwd(), "data", "comments.sqlite");
const commentStore = createCommentStore(commentsDbPath);
const feedbackToken = process.env.FEEDBACK_TOKEN || "";
const photoDir = process.env.PHOTO_DIR || join(process.cwd(), "uploads");
const photoMaxBytes = Math.max(1024, Number(process.env.PHOTO_MAX_BYTES || 5 * 1024 * 1024));
const photoMaxDimension = Math.max(100, Number(process.env.PHOTO_MAX_DIMENSION || 2400));
const photoAutoApprove = process.env.PHOTO_AUTO_APPROVE === "1";
const photoStore = createPhotoStore(photoDir, {
  maxBytes: photoMaxBytes,
  maxDimension: photoMaxDimension,
  maxPerNode: Math.max(1, Number(process.env.PHOTO_MAX_PER_NODE || 12)),
  maxRows: Math.max(10, Number(process.env.PHOTO_MAX_ROWS || 10_000)),
  maxTotalBytes: Math.max(1024 * 1024, Number(process.env.PHOTO_MAX_TOTAL_BYTES || 2 * 1024 * 1024 * 1024)),
});
const photoToken = process.env.PHOTO_TOKEN || feedbackToken;
if (!photoToken) {
  console.warn("Photo uploads are disabled: set PHOTO_TOKEN or FEEDBACK_TOKEN");
}
const publicBaseUrl = (process.env.PUBLIC_BASE_URL || "https://mapa.meshcore.cz").replace(/\/+$/, "");
const publicOrigin = new URL(publicBaseUrl).origin;
const publicHostname = new URL(publicBaseUrl).hostname;
const writeAllowedOrigins = new Set([
  publicOrigin,
  "http://localhost",
  "http://127.0.0.1",
  "http://[::1]",
  "http://localhost:5173",
  "http://127.0.0.1:5173",
  "http://localhost:4173",
  "http://127.0.0.1:4173",
  ...String(process.env.WRITE_ALLOWED_ORIGINS || "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean),
]);
const writeAllowedHosts = new Set([
  publicHostname,
  "localhost",
  "127.0.0.1",
  "::1",
  ...String(process.env.WRITE_ALLOWED_HOSTS || "")
    .split(",")
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean),
]);
const publicBasePath = (() => {
  try {
    return new URL(publicBaseUrl).pathname.replace(/\/+$/, "");
  } catch {
    return "";
  }
})();
const adminBasePath = `${publicBasePath}/admin` || "/admin";
const turnstile = createTurnstile({
  enabled: process.env.TURNSTILE_ENABLED === "1",
  siteKey: process.env.TURNSTILE_SITE_KEY || "",
  secretKey: process.env.TURNSTILE_SECRET_KEY || "",
  hostname: publicHostname,
});
const photoVotingEnabled = process.env.PHOTO_VOTING !== "0";
const adminAuth = createAdminAuth({
  adminBasePath,
  fallbackPassword: feedbackToken || process.env.PHOTO_TOKEN || "",
  readBody,
});
const {
  checkLogin: checkAdminLogin,
  cookie: adminCookie,
  createSessionToken: createAdminSessionToken,
  readForm: readAdminForm,
  redirect: redirectAdmin,
  safeNext: safeAdminNext,
  sameOrigin: sameOriginRequest,
  sessionValid: adminSessionValid,
} = adminAuth;
if (!adminAuth.configured) {
  console.warn("Admin UI is disabled: set ADMIN_PASSWORD or FEEDBACK_TOKEN");
}
const repeaterImportEnabled = publicBasePath === "/beta" || process.env.REPEATER_IMPORT === "1";

function sitePath(path = "/") {
  return `${publicBasePath}${path}`;
}

function adminPath(path = "") {
  return `${adminBasePath}${path}`;
}

const telegram = createTelegramAdmin({
  clientIp, nodeInfoStore, photoNodeNames, photoStore, publicBaseUrl,
  readBody, recordSecurityEvent: event => securityEvents.record(event), sendJson,
});
const {
  handleTelegramWebhook, notifyTelegram, notifyNewComment, notifyNewFeedback,
  notifyNewReport, notifyNodeInfo, queueNewPhotoNotification,
} = telegram;
const elevationTerrain = createElevationTerrain();
const nodesCachePath = process.env.NODES_CACHE_PATH || join(process.cwd(), "data", "nodes-cache.json");
const nodesCacheTtlMs = Math.max(60_000, Number(process.env.NODES_CACHE_TTL_MS || 7 * 24 * 60 * 60 * 1000));
const nodesSoftTtlMs = Math.max(60_000, Number(process.env.NODES_SOFT_TTL_MS || 15 * 60 * 1000));
const nodesCacheWriteMs = Math.max(0, Number(process.env.NODES_CACHE_WRITE_MS || 5 * 60 * 1000));
const statsCachePath = process.env.STATS_CACHE_PATH || join(process.cwd(), "data", "stats-cache.json");
const statsCacheTtlMs = Math.max(60_000, Number(process.env.STATS_CACHE_TTL_MS || 24 * 60 * 60 * 1000));
const statsSoftTtlMs = Math.max(10_000, Number(process.env.STATS_SOFT_TTL_MS || 60_000));
const statsCacheWriteMs = Math.max(0, Number(process.env.STATS_CACHE_WRITE_MS || 5 * 60 * 1000));
const resolveCacheTtlMs = Math.max(60_000, Number(process.env.RESOLVE_CACHE_TTL_MS || 6 * 60 * 60 * 1000));
const resolveCacheLimit = Math.max(1, Number(process.env.RESOLVE_CACHE_LIMIT || 500));
const nodeDetailTtlMs = Math.max(60_000, Number(process.env.NODE_DETAIL_TTL_MS || 5 * 60 * 1000));
const nodeDetailCacheLimit = Math.max(10, Number(process.env.NODE_DETAIL_CACHE_LIMIT || 500));
const nodeDetailTimeoutMs = Math.max(1_000, Number(process.env.NODE_DETAIL_TIMEOUT_MS || 8_000));
let nodesCache = null;
let cachedUsefulnessChanges = null;
let watchedNodeAlerts = null;
const nodesResponse = createNodesResponse({
  scoreDbPath, healthPath, hubHealth, healthRetention,
  nodesCachePath, nodesCacheWriteMs,
  packetDbPath: metricsWorkerEnabled ? null : packetDbPath,
}, {
  ttlMs: nodesCacheTtlMs,
  softTtlMs: nodesSoftTtlMs,
  onUsefulness: (data) => { cachedUsefulnessChanges = data; },
  onSnapshot: () => { void watchedNodeAlerts?.check(); },
});
const watchAlertsDbPath = process.env.WATCH_ALERTS_DB_PATH || join(process.cwd(), "data", "watch-alerts.sqlite");
const watchStore = createWatchAlertStore(watchAlertsDbPath);
const watchAlertsEnabled = telegram.watched;
const watchAlertRepeatMs = Math.max(60_000, Number(process.env.WATCH_ALERTS_REPEAT_MS || 6 * 60 * 60 * 1000));
const watchAlertIntervalMs = Math.max(60_000, Number(process.env.WATCH_ALERTS_INTERVAL_MS || 5 * 60 * 1000));
let watchAlertNodesBody = null;
let watchAlertNodes = null;
async function loadWatchAlertNodes() {
  const current = await nodesResponse.ready();
  if (!current?.body) return null;
  if (current.body !== watchAlertNodesBody) {
    try {
      const data = JSON.parse(current.body.toString("utf8"));
      watchAlertNodes = Array.isArray(data?.nodes) ? data.nodes : null;
      watchAlertNodesBody = current.body;
    } catch (error) {
      console.error(`Watch alert nodes parse failed: ${error.message}`);
      return null;
    }
  }
  return watchAlertNodes;
}
watchedNodeAlerts = createWatchedNodeAlerts({
  store: watchStore,
  getNodes: loadWatchAlertNodes,
  notify: (message) => notifyTelegram(message),
  enabled: watchAlertsEnabled,
  intervalMs: watchAlertIntervalMs,
  repeatMs: watchAlertRepeatMs,
});
let statsCache = null;
let statsCacheWrittenAt = 0;
const workerDistinct = { at: 0, day: null, hour: null };
const allowedApiPaths = [
  "/api/nodes",
  "/api/observers",
  "/api/packets",
  "/api/resolve-hops",
  "/api/stats",
  "/api/packet-history",
];
const packetStreams = new Set();
const packetBufferMs = 120_000;
const maxPacketBufferEntries = Math.max(1, Number(process.env.MAX_PACKET_BUFFER_ENTRIES || 5_000));
const recentPackets = new TimeBoundRingBuffer({
  capacity: maxPacketBufferEntries,
  maxAgeMs: packetBufferMs,
});
const maxPacketStreams = Math.max(1, Number(process.env.MAX_PACKET_STREAMS || 100));
const maxPacketStreamsPerIp = Math.max(1, Number(process.env.MAX_PACKET_STREAMS_PER_IP || 10));
const securityEvents = createSecurityEvents({
  logPath: process.env.SECURITY_LOG_PATH || "data/security-events.log",
  notify: (message) => notifyTelegram(message),
  windowMs: Math.max(60_000, Number(process.env.SECURITY_ALERT_WINDOW_MS || 10 * 60 * 1000)),
  burstThreshold: Math.max(2, Number(process.env.SECURITY_ALERT_BURST || 8)),
});
const maxStreamBufferBytes = Math.max(1024, Number(process.env.MAX_STREAM_BUFFER_BYTES || 256 * 1024));
const serverStartedAt = Date.now();
const contentTypes = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".txt": "text/plain; charset=utf-8",
  ".woff2": "font/woff2",
};

const securityHeaders = {
  "Content-Security-Policy": [
    "default-src 'self'",
    "base-uri 'self'",
    "connect-src 'self' https://tiles.openfreemap.org https://challenges.cloudflare.com"
      + " https://s3.amazonaws.com/elevation-tiles-prod/terrarium/",
    "frame-src https://challenges.cloudflare.com",
    "font-src 'self' data: https://fonts.gstatic.com",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "img-src 'self' data: blob: https://tile.openstreetmap.org https://*.tile.opentopomap.org https://server.arcgisonline.com https://tiles.openfreemap.org",
    "manifest-src 'self'",
    "object-src 'none'",
    "script-src 'self' 'wasm-unsafe-eval' https://challenges.cloudflare.com",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "worker-src 'self' blob:",
    "upgrade-insecure-requests",
  ].join("; "),
  "Cross-Origin-Opener-Policy": "same-origin",
  "Permissions-Policy": "geolocation=(), camera=(), microphone=()",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
  "X-Content-Type-Options": "nosniff",
  "X-DNS-Prefetch-Control": "off",
  "X-Frame-Options": "DENY",
  "X-Permitted-Cross-Domain-Policies": "none",
};

try {
  const cached = JSON.parse(readFileSync(nodesCachePath, "utf8"));
  if (cached && typeof cached.body === "string" && Array.isArray(JSON.parse(cached.body)?.nodes)) nodesCache = cached;
} catch {
  nodesCache = null;
}

try {
  const cached = JSON.parse(readFileSync(statsCachePath, "utf8"));
  if (cached && typeof cached.body === "string") statsCache = cached;
} catch {
  statsCache = null;
}

function nodesCacheFresh() {
  return Boolean(nodesCache) && Date.now() - Number(nodesCache.at || 0) <= nodesCacheTtlMs;
}

if (nodesCacheFresh()) nodesResponse.update(nodesCache);

function storeNodesCache(data) {
  if (!Array.isArray(data?.nodes)) throw new Error("Missing nodes array");
  storeNodesBody(JSON.stringify(data));
}

function storeNodesBody(body) {
  nodesCache = { at: Date.now(), body };
  nodesResponse.update(nodesCache, true);
}

function statsCacheFresh() {
  return Boolean(statsCache) && Date.now() - Number(statsCache.at || 0) <= statsCacheTtlMs;
}

function storeStatsCache(body, contentType) {
  const now = Date.now();
  statsCache = {
    at: now,
    body: Buffer.isBuffer(body) ? body.toString("utf8") : String(body),
    contentType: contentType || "application/json; charset=utf-8",
  };
  if (now - statsCacheWrittenAt < statsCacheWriteMs) return;
  statsCacheWrittenAt = now;
  try {
    mkdirSync(dirname(statsCachePath), { recursive: true });
    writeFileSync(statsCachePath, JSON.stringify(statsCache));
  } catch (error) {
    console.error(`Stats cache write failed: ${error.message}`);
  }
}

function sendStatsCache(response, stale) {
  response.writeHead(200, {
    "Content-Type": statsCache.contentType || "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    ...(stale ? { "X-Data-Stale": "1" } : {}),
  });
  response.end(statsCache.body);
}

function localPacketsLastHour() {
  const newest = Number(packetStore.newest()) || 0;
  if (!newest) return null;
  if (workerDistinct.hour != null && Date.now() - workerDistinct.at < 10 * 60_000) return workerDistinct.hour;
  const anchor = Math.min(Date.now(), newest);
  return packetStore.countDistinctSince(Math.floor((anchor - 60 * 60 * 1000) / 300_000) * 300_000);
}

function sendStatsFallback(response) {
  const packetsLastHour = localPacketsLastHour();
  if (packetsLastHour == null) return false;
  response.writeHead(200, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Data-Source": "local",
    "X-Data-Stale": "1",
  });
  response.end(JSON.stringify({
    generatedAt: new Date().toISOString(),
    packetsLastHour,
    partial: true,
  }));
  return true;
}

function startOfLocalDay(timestamp) {
  const date = new Date(timestamp);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}

function addLocalDays(timestamp, days) {
  const date = new Date(timestamp);
  date.setDate(date.getDate() + days);
  return date.getTime();
}

function sendJson(response, status, payload, headers = {}) {
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    ...headers,
  });
  response.end(JSON.stringify(payload));
}

const upstreamCaches = createUpstreamCaches({
  upstream, resolveCacheLimit, resolveCacheTtlMs,
  nodeDetailCacheLimit, nodeDetailTtlMs, nodeDetailTimeoutMs,
});
const { resolveCacheGet, resolveCacheSet, fetchNodeDetail } = upstreamCaches;

function sendFile(response, filePath) {
  response.writeHead(200, {
    "Content-Type": contentTypes[extname(filePath)] || "application/octet-stream",
    "Cache-Control": extname(filePath) === ".html" ? "no-store" : "public, max-age=31536000, immutable",
  });
  const stream = createReadStream(filePath);
  stream.on("error", () => {
    if (!response.writableEnded) response.destroy();
  });
  stream.pipe(response);
}

const feedbackRateLimit = Math.max(1, Number(process.env.FEEDBACK_RATE_LIMIT || 15));
const feedbackDailyLimit = Math.max(10, Number(process.env.FEEDBACK_DAILY_LIMIT || 300));
const feedbackMaxRows = Math.max(100, Number(process.env.FEEDBACK_MAX_ROWS || 5000));
const feedbackCooldownMs = Math.max(0, Number(process.env.FEEDBACK_COOLDOWN_MS || 30_000));
const checkFeedback = createRateLimiter({
  limit: feedbackRateLimit,
  cooldownMs: feedbackCooldownMs,
  messages: {
    cooldown: "Mezi zprávami je krátká pauza, zkuste to prosím za chvíli.",
    limit: "Příliš mnoho zpráv za hodinu, zkuste to později.",
  },
});

function startOfUtcDay(now) {
  return Date.UTC(new Date(now).getUTCFullYear(), new Date(now).getUTCMonth(), new Date(now).getUTCDate());
}

const commentRateLimit = Math.max(1, Number(process.env.COMMENT_RATE_LIMIT || 10));
const commentDailyLimit = Math.max(10, Number(process.env.COMMENT_DAILY_LIMIT || 200));
const commentMaxRows = Math.max(100, Number(process.env.COMMENT_MAX_ROWS || 5000));
const commentCooldownMs = Math.max(0, Number(process.env.COMMENT_COOLDOWN_MS || 15_000));
const checkComment = createRateLimiter({
  limit: commentRateLimit,
  cooldownMs: commentCooldownMs,
  messages: {
    cooldown: "Mezi komentáři je krátká pauza, zkuste to prosím za chvíli.",
    limit: "Příliš mnoho komentářů za hodinu, zkuste to později.",
  },
});

function readBody(request, limit = 16_384) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    request.on("data", (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(new Error("Payload too large"));
        request.destroy();
        return;
      }
      chunks.push(chunk);
    });
    request.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    request.on("error", reject);
  });
}

function readBodyBuffer(request, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let failed = false;
    request.on("data", (chunk) => {
      if (failed) return;
      size += chunk.length;
      if (size > limit) {
        failed = true;
        chunks.length = 0;
        request.resume();
        reject(Object.assign(new Error("Payload too large"), { code: "too_large" }));
        return;
      }
      chunks.push(chunk);
    });
    request.on("end", () => {
      if (!failed) resolve(Buffer.concat(chunks));
    });
    request.on("error", (error) => {
      if (failed) return;
      failed = true;
      reject(error);
    });
  });
}

function decodeHeaderValue(value) {
  if (typeof value !== "string" || !value) return "";
  try {
    return decodeURIComponent(value);
  } catch {
    return "";
  }
}

function cleanPhotoText(value, limit) {
  return String(value || "")
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, limit);
}

const photoRateLimit = Math.max(1, Number(process.env.PHOTO_RATE_LIMIT || 8));
const photoDailyLimit = Math.max(1, Number(process.env.PHOTO_DAILY_LIMIT || 30));
const photoCooldownMs = Math.max(0, Number(process.env.PHOTO_COOLDOWN_MS || 10_000));
const photoReportLimit = Math.max(1, Number(process.env.PHOTO_REPORT_RATE_LIMIT || 5));
const photoReportCooldownMs = Math.max(0, Number(process.env.PHOTO_REPORT_COOLDOWN_MS || 10_000));

const checkPhotoUpload = createRateLimiter({
  limit: photoRateLimit,
  dailyLimit: photoDailyLimit,
  cooldownMs: photoCooldownMs,
  messages: {
    cooldown: "Mezi nahráním fotek je krátká pauza, zkuste to prosím za chvíli.",
    limit: "Příliš mnoho nahraných fotek za hodinu, zkuste to později.",
    daily: "Denní limit nahrávání fotek byl vyčerpán.",
  },
});

const checkPhotoReport = createRateLimiter({
  limit: photoReportLimit,
  cooldownMs: photoReportCooldownMs,
  messages: {
    cooldown: "Mezi žádostmi je krátká pauza, zkuste to prosím za chvíli.",
    limit: "Příliš mnoho žádostí za hodinu, zkuste to později.",
  },
});
const checkPhotoManage = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  limit: 30,
});
const checkPhotoVote = createRateLimiter({
  cooldownMs: Math.max(0, Number(process.env.PHOTO_VOTE_COOLDOWN_MS || 0)),
  limit: Math.max(1, Number(process.env.PHOTO_VOTE_RATE_LIMIT || 40)),
  windowMs: 60 * 1000,
  messages: {
    cooldown: "Mezi hlasy je krátká pauza, zkuste to prosím za chvíli.",
    limit: "Příliš mnoho hlasů za minutu, zkuste to později.",
  },
});

const nodeInfoRateLimit = Math.max(1, Number(process.env.NODE_INFO_RATE_LIMIT || 10));
const nodeInfoDailyLimit = Math.max(1, Number(process.env.NODE_INFO_DAILY_LIMIT || 50));
const nodeInfoCooldownMs = Math.max(0, Number(process.env.NODE_INFO_COOLDOWN_MS || 5_000));
const checkNodeInfo = createRateLimiter({
  limit: nodeInfoRateLimit,
  dailyLimit: nodeInfoDailyLimit,
  cooldownMs: nodeInfoCooldownMs,
  messages: {
    cooldown: "Mezi úpravami info je krátká pauza, zkuste to prosím za chvíli.",
    limit: "Příliš mnoho úprav info za hodinu.",
    daily: "Denní limit úprav info byl vyčerpán.",
  },
});

function createReadRateLimiter(envName, fallback) {
  return createRateLimiter({
    limit: Math.max(1, Number(process.env[envName] || fallback)),
    windowMs: 60_000,
    messages: {
      limit: "Příliš mnoho požadavků za minutu, zkuste to později.",
    },
  });
}

const checkNodeDetail = createReadRateLimiter("NODE_DETAIL_RATE_LIMIT", 60);
const checkElevation = createReadRateLimiter("ELEVATION_RATE_LIMIT", 60);
const checkPhotoList = createReadRateLimiter("PHOTO_LIST_RATE_LIMIT", 120);
const checkNodes = createReadRateLimiter("NODES_RATE_LIMIT", 120);
const checkNodeHealth = createReadRateLimiter("NODE_HEALTH_RATE_LIMIT", 60);
const checkNodeHistory = createReadRateLimiter("NODE_HISTORY_RATE_LIMIT", 60);
const checkPacketHistory = createReadRateLimiter("PACKET_HISTORY_RATE_LIMIT", 60);
const checkLiveRead = createReadRateLimiter("LIVE_READ_RATE_LIMIT", 120);
const checkResolveHops = createReadRateLimiter("RESOLVE_HOPS_RATE_LIMIT", 300);

function cachedNodeByKey(key) {
  if (!nodesCache?.body) return null;
  try {
    const wanted = String(key || "").toLowerCase();
    const data = JSON.parse(nodesCache.body);
    return (data.nodes || []).find((node) => String(node.public_key || "").toLowerCase() === wanted) || null;
  } catch {
    return null;
  }
}

function photoNodeNames() {
  const result = new Map();
  if (!nodesCache?.body) return result;
  try {
    const data = JSON.parse(nodesCache.body);
    for (const node of data.nodes || []) {
      const key = String(node.public_key || "").toLowerCase();
      if (key) result.set(key, node.name || key.slice(0, 8));
    }
  } catch {}
  return result;
}

function clientIp(request) {
  const peer = request.socket?.remoteAddress || "";
  const trustedPeer = peer === "127.0.0.1"
    || peer === "::1"
    || peer === "::ffff:127.0.0.1"
    || process.env.TRUST_PROXY === "1";
  const forwarded = request.headers["x-forwarded-for"];
  if (trustedPeer && typeof forwarded === "string" && forwarded) {
    const last = forwarded.split(",").at(-1).trim();
    if (last) return last;
  }
  return peer || "unknown";
}

const toStoreRow = packetToStoreRow;

function historyRowToPacket(row) {
  const iso = new Date(row.observed_at).toISOString();
  return {
    decoded_json: row.decoded_json,
    first_seen: iso,
    hash: row.hash,
    latest: iso,
    observer_iata: row.observer_iata,
    observer_id: row.observer_id,
    observer_name: row.observer_name,
    path_hash_bytes: row.path_hash_bytes,
    path_json: row.path_json,
    payload_type: row.payload_type,
    resolved_path: row.resolved_path,
    route_type: row.route_type,
    rssi: row.rssi,
    scope_name: row.scope_name,
    snr: row.snr,
    timestamp: iso,
  };
}

function closePacketStream(client) {
  packetStreams.delete(client);
  client.response.off("drain", client.onDrain);
  if (!client.response.writableEnded) client.response.end();
}

function dropPacketStream(client) {
  packetStreams.delete(client);
  client.response.off("drain", client.onDrain);
  client.response.destroy();
}

function writePacketStream(client, payload) {
  const { response } = client;
  const payloadBytes = Buffer.byteLength(payload);
  if (
    response.destroyed
    || response.writableEnded
    || client.blocked
    || response.writableLength + payloadBytes > maxStreamBufferBytes
  ) {
    dropPacketStream(client);
    return false;
  }

  if (!response.write(payload)) {
    client.blocked = true;
    response.once("drain", client.onDrain);
    return false;
  }
  return true;
}

function sendStreamEvent(client, event, data) {
  return writePacketStream(client, `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

function broadcast(event, data) {
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const client of packetStreams) writePacketStream(client, payload);
}

function statusPayload() {
  return { build: currentBuild(), connected: mqttIngest.getState().connected, time: Date.now(), viewers: packetStreams.size };
}

function statBytes(path) {
  let total = 0;
  for (const suffix of ["", "-wal", "-shm"]) {
    try {
      total += statSync(`${path}${suffix}`).size;
    } catch {}
  }
  return total;
}

function cacheHealth(entry, softTtlMs) {
  if (!entry) return { ageSec: null, present: false, stale: true };
  const at = Number(entry.at || 0);
  const ageMs = Math.max(0, Date.now() - at);
  return {
    ageSec: Math.round(ageMs / 1000),
    present: true,
    stale: !at || ageMs > softTtlMs,
  };
}


function healthPayload() {
  const now = Date.now();
  const nodes = cacheHealth(nodesCache, nodesSoftTtlMs);
  const prepared = nodesResponse.current();
  nodes.stale ||= !prepared || prepared.stale;
  const stats = cacheHealth(statsCache, statsSoftTtlMs);
  const mqttState = mqttIngest.getState();
  const cacheStats = elevationTerrain.stats();
  const degraded = (mqttIngest.enabled && !mqttState.connected) || nodes.stale;
  return {
    status: degraded ? "degraded" : "ok",
    build: currentBuild(),
    time: now,
    uptimeSec: Math.floor((now - serverStartedAt) / 1000),
    ...(eventLoopMonitor ? { eventLoop: eventLoopMonitor.snapshot() } : {}),
    upstream,
    mqtt: {
      enabled: mqttIngest.enabled,
      connected: mqttState.connected,
      connectedForSec: mqttState.connectedSince ? Math.floor((now - mqttState.connectedSince) / 1000) : null,
      reconnects: mqttState.reconnects,
      lastPacketAgeSec: mqttState.lastPacketAt ? Math.floor((now - mqttState.lastPacketAt) / 1000) : null,
      ...(mqttState.eventLoop ? { eventLoop: mqttState.eventLoop } : {}),
    },
    streams: packetStreams.size,
    caches: {
      elevation: cacheStats.elevation,
      nodes,
      resolve: upstreamCaches.resolveSize,
      stats,
      terrain: cacheStats.terrain,
    },
    packets: {
      bufferedRecent: recentPackets.values(now).length,
      distinct24h: workerDistinct.day != null && now - workerDistinct.at < 10 * 60_000
        ? workerDistinct.day
        : packetStore.countDistinctSince(Math.floor((now - 24 * 60 * 60 * 1000) / 300_000) * 300_000),
      stored: packetStore.count(),
    },
    photos: photoStore.stats(),
    notifications: {
      telegram: telegram.enabled,
      telegramInteractive: telegram.interactive,
      telegramWatched: telegram.watched,
    },
    watchAlerts: {
      enabled: watchAlertsEnabled,
      watched: watchStore.count(),
    },
    ...(healthHubSync ? { czHealthSync: healthHubSync.getState() } : {}),
    databases: {
      feedback: { bytes: statBytes(feedbackDbPath) },
      packets: { bytes: statBytes(packetDbPath) },
      scores: { bytes: statBytes(scoreDbPath) },
      visits: { bytes: statBytes(visitsDbPath) },
    },
  };
}

function broadcastStatus() {
  broadcast("status", statusPayload());
}

const mqttIngest = {
  enabled: Boolean(process.env.MQTT_URL && process.env.MQTT_USERNAME && process.env.MQTT_PASSWORD),
  getState: () => mqttState,
  ingestHealth: () => null,
  start: () => {},
  stop: () => {},
  backfillHealth: () => {},
};
let mqttState = { connected: false, connectedSince: 0, lastPacketAt: 0, reconnects: 0 };
let ingestChild = null;
let ingestRestartMs = 3_000;
const usingIngestProcess = process.env.MQTT_INGEST_MODE === "child";

function startIngestChild() {
  if (!usingIngestProcess) return;
  const child = fork(join(process.cwd(), "ingest.mjs"), [], { env: process.env, stdio: ["ignore", "inherit", "inherit", "ipc"] });
  ingestChild = child;
  child.on("message", (message) => {
    if (message?.type === "packet") {
      recentPackets.add(message.packet);
      const lastSeen = Date.parse(message.packet.first_seen || "");
      mqttState = { ...mqttState, lastPacketAt: Number.isFinite(lastSeen) ? lastSeen : Date.now() };
      broadcast("packet", message.packet);
    } else if (message?.type === "status") {
      mqttState = message.state;
      broadcastStatus();
    }
  });
  child.on("exit", (code, signal) => {
    ingestChild = null;
    mqttState = { ...mqttState, connected: false, connectedSince: 0 };
    broadcastStatus();
    console.error(`MQTT ingest process exited (${code ?? signal}), restarting in ${ingestRestartMs} ms`);
    setTimeout(startIngestChild, ingestRestartMs).unref();
    ingestRestartMs = Math.min(ingestRestartMs * 2, 60_000);
  });
  child.on("spawn", () => {
    console.log(`MQTT ingest process started (pid ${child.pid})`);
    ingestRestartMs = 3_000;
  });
}

if (usingIngestProcess) {
  startIngestChild();
} else {  const inlineIngest = createMqttIngest({
    broadcast,
    broadcastStatus,
    getEventLoopDelay: eventLoopMonitor ? () => eventLoopMonitor.snapshot() : null,
    healthStore,
    healthEnabled: !hubHealth,
    packetStore,
    recentPackets,
    toStoreRow,
  });
  mqttIngest.getState = inlineIngest.getState;
  mqttIngest.ingestHealth = inlineIngest.ingestHealth;
  mqttIngest.stop = inlineIngest.stop;
  mqttIngest.backfillHealth = inlineIngest.backfillHealth;
  inlineIngest.start();
}
healthHubSync?.start();

setInterval(() => {
  for (const client of packetStreams) writePacketStream(client, ": keepalive\n\n");
}, 20_000).unref();

// Pravidelný status: klienti si obnoví čas (kvůli posunu hodin) i počet diváků.
setInterval(broadcastStatus, 60_000).unref();

const collectors = createCollectors({
  metricsCollectionMs: metricsWorkerEnabled ? 0 : metricsCollectionMs,
  metricsStore,
  storeUsefulnessChanges: (data) => { cachedUsefulnessChanges = data; },
  mqttIngest,
  packetCollectionMs: usingIngestProcess ? 0 : packetCollectionMs,
  packetStore,
  statsTimeoutMs,
  storeNodesCache,
  storeStatsCache,
  toStoreRow,
  upstream,
  upstreamTimeoutMs,
  collectMetrics: !metricsWorkerEnabled,
});
if (!usingIngestProcess) mqttIngest.backfillHealth();
collectors.start();

let metricsWorker = null;
let finishStatsRequest;
let metricsWorkerRestartMs = 3_000;
let shuttingDown = false;
function startMetricsWorker() {
  if (!metricsWorkerEnabled || shuttingDown) return;
  metricsWorker = new Worker(new URL("./metrics-worker.mjs", import.meta.url), {
    workerData: {
      nodesEveryMs: metricsCollectionMs,
      packetDbPath,
      scoreDbPath,
      statsTimeoutMs,
      storeOptions: {
        statsBucketMs: statsCollectMs || 5 * 60 * 1000,
        statsDailyRetentionDays,
        statsHistoryDays,
        statsHourlyRetentionDays,
      },
      upstream,
      upstreamTimeoutMs,
    },
  });
  metricsWorker.on("message", (message) => {
    if (message?.type === "nodes") storeNodesBody(message.body);
    else if (message?.type === "stats" || message?.type === "stats-error") {
      const body = Buffer.from(message.body);
      if (message.type === "stats") storeStatsCache(body, message.contentType);
      finishStatsRequest?.({ status: message.status ?? 200, body, contentType: message.contentType });
      finishStatsRequest = undefined;
    }
    else if (message?.type === "advert-counts") nodesResponse.setCounts(message.counts);
    else if (message?.type === "usefulness-changes") cachedUsefulnessChanges = message.data;
    else if (message?.type === "distinct") {
      workerDistinct.at = message.at;
      workerDistinct.day = Number(message.dayTotal);
      workerDistinct.hour = Number(message.hourTotal);
    }
  });
  metricsWorker.on("error", (error) => console.error(`Metrics worker error: ${error.message}`));
  metricsWorker.on("exit", (code) => {
    metricsWorker = null;
    finishStatsRequest?.(statsFailure());
    finishStatsRequest = undefined;
    if (shuttingDown) return;
    console.error(`Metrics worker exited (${code}), restarting in ${metricsWorkerRestartMs} ms`);
    setTimeout(startMetricsWorker, metricsWorkerRestartMs).unref();
    metricsWorkerRestartMs = Math.min(metricsWorkerRestartMs * 2, 60_000);
  });
  metricsWorker.on("online", () => {
    console.log("Metrics worker started");
    metricsWorkerRestartMs = 3_000;
  });
}
function requestNodeMetrics() {
  if (metricsWorker) metricsWorker.postMessage({ type: "nodes" });
  else void collectors.collectNodeMetrics();
}
// One scheduler for periodic collection, stale refreshes and concurrent cold readers.
const statsRefresh = createStatsRefresh({
  periodicMs: statsCollectMs,
  collect(trigger, request) {
    if (!metricsWorker || trigger === "cold") return collectors.refreshStatsCache(trigger, undefined, request);
    return new Promise(resolve => {
      finishStatsRequest = resolve;
      metricsWorker.postMessage({ type: "stats", trigger, ...(statsDiagnostics ? { sentAt: performance.now() } : {}) });
    });
  },
});
startMetricsWorker();
let statsInterval;
if (statsCollectMs > 0) {
  void statsRefresh.refresh("startup");
  statsInterval = setInterval(() => void statsRefresh.refresh("interval"), statsCollectMs);
  statsInterval.unref();
}

setInterval(() => healthStore.prune(), 6 * 60 * 60 * 1000).unref();

visitStore.prune();
setInterval(() => visitStore.prune(), 24 * 60 * 60 * 1000).unref();



const {
  renderAdminLogin,
  adminDashboardPage,
  adminPhotoPage,
  adminCommentsPage,
  adminFeedbackPage,
  adminRepeaterImportPage,
  adminRepeaterSyncAllPage,
  adminRepeaterSyncPage,
  adminNodeInfoPage,
  adminNodeInfoEditPage,
} = createAdminPages({
  adminBasePath,
  adminPath,
  sitePath,
  formatCsDate,
  photoStore,
  visitStore,
  feedbackStore,
  commentStore,
  nodeInfoStore,
  photoAutoApprove,
  repeaterImportEnabled,
  photoNodeNames,
  isMqttConnected: () => mqttIngest.getState().connected,
  packetStreamCount: () => packetStreams.size,
});
const { renderPhotoPage, renderFeedbackPage } = createLegacyPages({
  photoStore,
  photoNodeNames,
  formatCsDate,
});

function resolveImportNode(value) {
  const raw = String(value || "").trim();
  if (!raw) return { error: "Zadejte klíč nebo název nodu." };
  const names = photoNodeNames();
  if (/^[0-9a-f]{64}$/i.test(raw)) {
    const key = raw.toLowerCase();
    return { key, name: names.get(key) || "" };
  }
  const wanted = raw.toLowerCase();
  const exact = [...names.entries()].filter(([, name]) => String(name).toLowerCase() === wanted);
  if (exact.length === 1) return { key: exact[0][0], name: exact[0][1] };
  const partial = [...names.entries()].filter(([, name]) => String(name).toLowerCase().includes(wanted));
  if (partial.length === 1) return { key: partial[0][0], name: partial[0][1] };
  if (partial.length > 1) return { error: `Název odpovídá ${partial.length} nodům; zadejte veřejný klíč.` };
  return { error: "Nod nebyl nalezen." };
}

function trustedRepeaterSourceUrl(value) {
  try {
    const url = new URL(String(value || ""));
    const pageId = url.searchParams.get("id") || "";
    const slug = pageId.startsWith("repeatery:") ? pageId.slice("repeatery:".length) : "";
    if (url.protocol !== "https:" || url.hostname !== "meshcore.cz"
      || url.pathname !== "/doku.php" || !validRepeaterSlug(slug)) return null;
    return `https://meshcore.cz/doku.php?id=repeatery:${encodeURIComponent(slug)}`;
  } catch {
    return null;
  }
}

function repeaterPageSlug(sourceUrl) {
  try {
    const url = new URL(String(sourceUrl || ""));
    const id = url.searchParams.get("id") || "";
    const slug = id.startsWith("repeatery:") ? id.slice("repeatery:".length) : "";
    return validRepeaterSlug(slug) ? slug : "";
  } catch {
    return "";
  }
}

const runConvert = promisify(execFile);

async function importRepeaterPhoto(nodeKey, page, fileName) {
  if (!page?.images?.includes(fileName)) return { error: "invalid_photo" };
  const caption = `${page.title || page.slug} · ${fileName}`.slice(0, 240);
  const existing = photoStore.listApproved(nodeKey, 12);
  if (existing.some((photo) => photo.caption === caption)) return { skipped: true };
  if (existing.length >= 8) return { error: "node_limit" };
  const temp = await mkdtemp(join(tmpdir(), "meshcore-sync-photo-"));
  try {
    const response = await fetch(`https://meshcore.cz/_media/repeatery:${encodeURIComponent(fileName)}`, {
      headers: { "User-Agent": "meshcore-map-sync/1" },
      signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok || !String(response.headers.get("content-type") || "").startsWith("image/")) {
      return { error: "download" };
    }
    const input = join(temp, "input.img");
    const output = join(temp, "output.webp");
    await writeFile(input, Buffer.from(await response.arrayBuffer()));
    await runConvert("convert", [input, "-auto-orient", "-resize", "2000x2000>", "-strip", "-quality", "82", output], { timeout: 30_000 });
    const photo = photoStore.create({
      author: "meshcore.cz",
      buffer: await readFile(output),
      caption,
      nodeKey,
      status: "approved",
    });
    return { photo };
  } catch (error) {
    return { error: error?.message || "photo_failed" };
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}


async function repeaterSyncPlan(info, nodeName) {
  const slug = repeaterPageSlug(info?.sourceUrl);
  if (!slug) return null;
  const page = await fetchRepeaterPage(slug);
  if (!page) return { error: "Wiki stránka není dostupná.", info, nodeName };
  const existing = photoStore.listApproved(info.nodeKey, 12);
  const captions = new Set(existing.map((photo) => photo.caption));
  const missing = page.images.filter((file) => !captions.has(`${page.title || page.slug} · ${file}`));
  return {
    error: "",
    info,
    missing,
    nodeName,
    page,
    textChanged: String(info.text || "") !== String(page.text || ""),
  };
}





const handleRequest = createHttpRequestHandler({
  addLocalDays,
  adminAuth,
  adminBasePath,
  adminCommentsPage,
  adminCookie,
  adminDashboardPage,
  adminFeedbackPage,
  adminNodeInfoEditPage,
  adminNodeInfoPage,
  adminPhotoPage,
  adminRepeaterImportPage,
  adminRepeaterSyncAllPage,
  adminRepeaterSyncPage,
  adminSessionValid,
  allowedApiPaths,
  broadcastStatus,
  nodesResponse,
  cachedNodeByKey,
  checkAdminLogin,
  checkComment,
  checkElevation,
  checkFeedback,
  checkLiveRead,
  checkNodeDetail,
  checkNodeHealth,
  checkNodeHistory,
  checkNodeInfo,
  checkNodes,
  checkPacketHistory,
  checkResolveHops,
  checkPhotoList,
  checkPhotoManage,
  checkPhotoReport,
  checkPhotoUpload,
  checkPhotoVote,
  checkTerrainRate: elevationTerrain.checkTerrainRate,
  cleanPhotoText,
  clientIp,
  collectNodeMetrics: requestNodeMetrics,
  commentDailyLimit,
  commentMaxRows,
  commentStore,
  createAdminSessionToken,
  currentBuild,
  decodeHeaderValue,
  dist,
  elevationMaxPoints: elevationTerrain.elevationMaxPoints,
  elevationTimeoutMs: elevationTerrain.elevationTimeoutMs,
  feedbackDailyLimit,
  feedbackMaxRows,
  feedbackStore,
  feedbackToken,
  fetchNodeDetail,
  fetchTerrainTile: elevationTerrain.fetchTerrainTile,
  handleTelegramWebhook,
  healthPayload,
  healthStore,
  historyRowToPacket,
  importRepeaterPhoto,
  maxPacketStreams,
  maxPacketStreamsPerIp,
  metricsStore,
  nodeInfoStore,
  nodesCacheFresh,
  nodesSoftTtlMs,
  notifyNewComment,
  notifyNewFeedback,
  notifyNewReport,
  notifyNodeInfo,
  getNeighbors,
  analytics: createAnalyticsClient(packetDbPath),
  packetStore,
  packetStreams,
  photoAutoApprove,
  photoMaxBytes,
  photoMaxDimension,
  photoNodeNames,
  photoStore,
  photoVotingEnabled,
  photoToken,
  publicBasePath,
  queueElevation: elevationTerrain.queueElevation,
  queueNewPhotoNotification,
  readAdminForm,
  readBody,
  readBodyBuffer,
  recentPackets,
  redirectAdmin,
  refreshStatsCache: statsRefresh.refresh,
  renderAdminLogin,
  renderFeedbackPage,
  renderPhotoPage,
  repeaterImportEnabled,
  repeaterPageSlug,
  repeaterSyncPlan,
  requestBase,
  resolveCacheGet,
  resolveCacheSet,
  resolveElevations: elevationTerrain.resolveElevations,
  resolveImportNode,
  safeAdminNext,
  securityEvents,
  sameOriginRequest,
  securityHeaders,
  writeAllowedHosts,
  writeAllowedOrigins,
  sendFile,
  sendJson,
  sendStatsCache,
  sendStatsFallback,
  sendStreamEvent,
  sitePath,
  startOfLocalDay,
  startOfUtcDay,
  statsCacheFresh,
  statsCollectMs,
  statsDailyRetentionDays,
  statsHistoryDays,
  statsSoftTtlMs,
  statsTimeoutMs,
  storeNodesCache,
  terrainCacheGet: elevationTerrain.terrainCacheGet,
  trustedRepeaterSourceUrl,
  turnstile,
  upstream,
  upstreamTimeoutMs,
  visitStore,
  watchAlertRepeatMs,
  watchAlertsCheck: () => watchedNodeAlerts?.check(),
  watchAlertsEnabled,
  watchStore,
  getNodesCache: () => nodesCache,
  getUsefulnessChanges: () => cachedUsefulnessChanges,
  getStatsCache: () => statsCache,
});

const server = createServer((request, response) => {
  void handleRequest(request, response).catch((error) => {
    console.error(`Request failed: ${error?.stack || error}`);
    if (response.destroyed || response.writableEnded) return;
    if (response.headersSent) {
      response.end();
      return;
    }
    response.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
    response.end("Internal Server Error");
  });
});

server.listen(port, host, () => {
  console.log(`MeshCore CZ map listening on http://${host}:${port}`);
  telegram.registerWebhook();
});

const monitor = createMonitor({
  getLastPacketAt: () => mqttIngest.getState().lastPacketAt,
  getMqttState: () => ({ connected: mqttIngest.getState().connected, enabled: mqttIngest.enabled }),
  notify: notifyTelegram,
});
monitor.start();
watchedNodeAlerts.start();

function shutdown() {
  shuttingDown = true;
  clearInterval(statsInterval);
  statsRefresh.stop();
  eventLoopMonitor?.stop();
  ingestChild?.kill("SIGTERM");
  metricsWorker?.terminate();
  watchedNodeAlerts.stop();
  watchStore.close();
  nodesResponse.close();
  healthHubSync?.stop();
  for (const client of packetStreams) closePacketStream(client);
  metricsStore.close();
  packetStore.close();
  healthStore.close();
  visitStore.close();
  feedbackStore.close();
  nodeInfoStore.close();
  commentStore.close();
  photoStore.close?.();
  server.close();
  process.exit(0);
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
