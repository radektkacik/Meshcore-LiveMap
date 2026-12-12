import { createHash, randomBytes } from "node:crypto";
import { createReadStream, existsSync, statSync } from "node:fs";
import { join, normalize } from "node:path";
import { hashIp, methodNotAllowed, safeEqualText } from "./http-utils.mjs";
import { normalizeUploadedImage, PhotoError } from "./photos.mjs";
import { requiresTurnstile } from "./turnstile.mjs";
import { fetchRepeaterPage, findRepeaterPage, validRepeaterSlug } from "./repeater-pages.mjs";

export function createHttpRequestHandler(runtime) {
  const {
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
  buildNodesPayload,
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
  checkTerrainRate,
  cleanPhotoText,
  clientIp,
  collectNodeMetrics,
  commentDailyLimit,
  commentMaxRows,
  commentStore,
  createAdminSessionToken,
  currentBuild,
  decodeHeaderValue,
  dist,
  elevationMaxPoints,
  elevationTimeoutMs,
  feedbackDailyLimit,
  feedbackMaxRows,
  feedbackStore,
  feedbackToken,
  fetchNodeDetail,
  fetchTerrainTile,
  getNodesCache,
  getStatsCache,
  getUsefulnessChanges,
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
  packetStore,
  getNeighbors,
  packetStreams,
  photoAutoApprove,
  photoMaxBytes,
  photoMaxDimension,
  photoNodeNames,
  photoStore,
  photoToken,
  photoVotingEnabled,
  publicBasePath,
  queueElevation,
  queueNewPhotoNotification,
  readAdminForm,
  readBody,
  readBodyBuffer,
  recentPackets,
  redirectAdmin,
  renderAdminLogin,
  renderFeedbackPage,
  renderPhotoPage,
  refreshStatsCache,
  repeaterImportEnabled,
  repeaterPageSlug,
  repeaterSyncPlan,
  requestBase,
  resolveCacheGet,
  resolveCacheSet,
  resolveElevations,
  resolveImportNode,
  safeAdminNext,
  sameOriginRequest,
  securityEvents,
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
  storeStatsCache,
  terrainCacheGet,
  trustedRepeaterSourceUrl,
  turnstile,
  upstream,
  upstreamTimeoutMs,
  visitStore,
  } = runtime;

function requestVoterHash(request) {
  const voter = String(request.headers["x-photo-voter"] || "").trim();
  if (!/^[A-Za-z0-9_-]{16,128}$/.test(voter)) return "";
  return createHash("sha256").update(voter).digest("hex");
}

function enforceReadRate(request, response, limiter = checkLiveRead) {
  const rate = limiter(clientIp(request));
  if (rate.ok) return true;
  sendJson(response, 429, {
    error: rate.message || "Příliš mnoho požadavků, zkuste to později.",
  }, { "Retry-After": String(rate.retryAfter) });
  return false;
}

function publicPhoto(photo, summary = {}) {
  const result = {
    author: photo.author,
    bytes: photo.bytes,
    caption: photo.caption,
    createdAt: photo.createdAt,
    height: photo.height,
    id: photo.id,
    width: photo.width,
  };
  if (photoVotingEnabled) {
    result.dislikes = summary.dislikes || 0;
    result.likes = summary.likes || 0;
    result.myVote = summary.myVote || 0;
  }
  return result;
}

function photosWithVotes(photos, request) {
  const summaries = photoVotingEnabled
    ? photoStore.voteSummary(photos.map((photo) => photo.id), requestVoterHash(request))
    : new Map();
  return photos.map((photo) => publicPhoto(photo, summaries.get(photo.id)));
}

async function handleAdminRequest(request, response, url) {
  response.setHeader("Cache-Control", "no-store");
  if (!adminAuth.configured) {
    response.writeHead(503, { "Content-Type": "text/html; charset=utf-8" });
    response.end("<!doctype html><html lang=\"cs\"><meta charset=\"utf-8\"><body style=\"font:16px system-ui;padding:40px\">Administrace není nakonfigurovaná. Nastavte <code>ADMIN_PASSWORD</code> nebo <code>FEEDBACK_TOKEN</code>.</body></html>");
    return;
  }
  const method = request.method || "GET";
  const path = url.pathname;
  if (path === "/admin/login" && method === "GET") {
    if (adminSessionValid(request)) {
      redirectAdmin(response, adminBasePath);
      return;
    }
    response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    response.end(renderAdminLogin({ next: safeAdminNext(url.searchParams.get("next")) }));
    return;
  }
  if (path === "/admin/login" && method === "POST") {
    if (!sameOriginRequest(request)) {
      response.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" }).end("Forbidden");
      return;
    }
    const ip = clientIp(request);
    const rate = checkAdminLogin(ip);
    if (!rate.ok) {
      response.writeHead(429, { "Content-Type": "text/html; charset=utf-8", "Retry-After": String(rate.retryAfter) });
      response.end(renderAdminLogin({ error: "Příliš mnoho pokusů o přihlášení.", retryAfter: rate.retryAfter }));
      return;
    }
    const form = await readAdminForm(request);
    if (!form) {
      response.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" }).end("Bad Request");
      return;
    }
    const next = safeAdminNext(form.get("next"));
    if (!adminAuth.verifyPassword(form.get("password"))) {
      securityEvents?.record({
        category: "admin-login-failed",
        ip: clientIp(request),
        method: request.method,
        path: url.pathname,
        origin: String(request.headers.origin || ""),
      });
      response.writeHead(401, { "Content-Type": "text/html; charset=utf-8" });
      response.end(renderAdminLogin({ error: "Nesprávné heslo.", next }));
      return;
    }
    checkAdminLogin.reset(ip);
    response.writeHead(303, {
      "Cache-Control": "no-store",
      "Location": next,
      "Set-Cookie": adminCookie(request, createAdminSessionToken()),
    });
    response.end();
    return;
  }
  if (path === "/admin/logout" && method === "POST") {
    response.writeHead(303, {
      "Cache-Control": "no-store",
      "Location": adminBasePath,
      "Set-Cookie": adminCookie(request, "", 0),
    });
    response.end();
    return;
  }
  if ((path === "/admin" || path === "/admin/") && method === "GET") {
    if (!adminSessionValid(request)) {
      response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      response.end(renderAdminLogin({ next: safeAdminNext(url.searchParams.get("next")) }));
      return;
    }
    response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    response.end(adminDashboardPage());
    return;
  }
  if (path.startsWith("/admin/") && method === "GET") {
    if (!adminSessionValid(request)) {
      const externalPath = `${adminBasePath}${path.slice("/admin".length)}${url.search}`;
      redirectAdmin(response, `${adminBasePath}/login?next=${encodeURIComponent(externalPath)}`);
      return;
    }
    if (path === "/admin/photos") {
      const defaultStatus = photoAutoApprove ? "approved" : "pending";
      const status = ["pending", "approved", "hidden", "all", "reports"].includes(url.searchParams.get("status"))
        ? url.searchParams.get("status")
        : defaultStatus;
      response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      response.end(adminPhotoPage(status));
      return;
    }
    if (path === "/admin/comments") {
      response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      response.end(adminCommentsPage());
      return;
    }
    if (path === "/admin/feedback") {
      response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      response.end(adminFeedbackPage());
      return;
    }
    if (path === "/admin/node-info") {
      response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      response.end(adminNodeInfoPage(url.searchParams.get("imported") === "1", url.searchParams.get("synced") === "1"));
      return;
    }
    if (path === "/admin/repeater-sync-all" && repeaterImportEnabled) {
      const names = photoNodeNames();
      const infos = nodeInfoStore.list(500).filter((info) => info.sourceUrl);
      const plans = [];
      for (const info of infos) plans.push(await repeaterSyncPlan(info, names.get(info.nodeKey) || info.nodeKey.slice(0, 12)));
      response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      response.end(adminRepeaterSyncAllPage({ plans }));
      return;
    }
    if (path === "/admin/repeater-sync" && repeaterImportEnabled) {
      const keyValue = String(url.searchParams.get("key") || "").trim();
      if (!keyValue) {
        response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        response.end(adminRepeaterSyncPage({ keyValue }));
        return;
      }
      const node = resolveImportNode(keyValue);
      let error = node.error || "";
      let page = null;
      let current = null;
      if (!error) {
        current = nodeInfoStore.get(node.key);
        const slug = repeaterPageSlug(current?.sourceUrl);
        page = slug ? await fetchRepeaterPage(slug) : await findRepeaterPage(node.name || node.key);
        if (!page) error = "Pro tento nod nebyla nalezena wiki stránka.";
      }
      response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      response.end(adminRepeaterSyncPage({ current, error, keyValue, node, page }));
      return;
    }
    if (path === "/admin/repeater-import" && repeaterImportEnabled) {
      const keyValue = String(url.searchParams.get("key") || "").trim();
      const slug = String(url.searchParams.get("slug") || "").trim().toLowerCase();
      if (!keyValue) {
        response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        response.end(adminRepeaterImportPage({ keyValue, slug }));
        return;
      }
      const node = resolveImportNode(keyValue);
      let page = null;
      let error = node.error || "";
      if (!error) {
        if (slug && !validRepeaterSlug(slug)) error = "Neplatný slug stránky.";
        else if (slug) page = await fetchRepeaterPage(slug);
        else page = await findRepeaterPage(node.name || node.key);
        if (!page && !error) error = slug
          ? "Stránka nebyla nalezena nebo neobsahuje čitelný text."
          : "Stránka nebyla automaticky nalezena; zadejte slug ručně.";
      }
      response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      response.end(adminRepeaterImportPage({ error, keyValue, node, page, slug }));
      return;
    }
    if (path === "/admin/node-info/edit") {
      const info = nodeInfoStore.get(url.searchParams.get("key"));
      if (!info) {
        response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" }).end("Not Found");
        return;
      }
      response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      response.end(adminNodeInfoEditPage(info));
      return;
    }
    response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" }).end("Not Found");
    return;
  }
  if (path.startsWith("/admin/") && method === "POST") {
    if (!adminSessionValid(request)) {
      response.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" }).end("Forbidden");
      return;
    }
    if (!sameOriginRequest(request)) {
      response.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" }).end("Forbidden");
      return;
    }
    const form = await readAdminForm(request);
    if (!form) {
      response.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" }).end("Bad Request");
      return;
    }
    if (path === "/admin/repeater-sync" && repeaterImportEnabled) {
      const key = String(form.get("key") || "").trim().toLowerCase();
      const slug = String(form.get("slug") || "").trim().toLowerCase();
      if (!/^[0-9a-f]{64}$/.test(key) || !validRepeaterSlug(slug)) {
        response.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" }).end("Neplatný sync.");
        return;
      }
      const page = await fetchRepeaterPage(slug);
      if (!page) {
        response.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" }).end("Wiki stránka není dostupná.");
        return;
      }
      if (form.get("syncText") === "1") {
        nodeInfoStore.importText(key, {
          author: "meshcore.cz",
          sourceTitle: page.title || slug,
          sourceUrl: page.sourceUrl,
          text: page.text,
        });
      }
      const selectedPhotos = new Set(form.getAll("photo").map(String));
      for (const fileName of page.images) {
        if (selectedPhotos.has(fileName)) await importRepeaterPhoto(key, page, fileName);
      }
      redirectAdmin(response, `${adminBasePath}/node-info?synced=1`);
      return;
    }
    if (path === "/admin/repeater-import" && repeaterImportEnabled) {
      const key = String(form.get("key") || "").trim().toLowerCase();
      const text = String(form.get("text") || "").trim();
      const sourceUrl = trustedRepeaterSourceUrl(form.get("sourceUrl"));
      if (!/^[0-9a-f]{64}$/.test(key) || text.length < 5 || text.length > 1000 || !sourceUrl) {
        response.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" }).end("Neplatný import.");
        return;
      }
      const sourceTitle = String(form.get("sourceTitle") || "meshcore.cz").trim().slice(0, 200);
      const info = nodeInfoStore.importText(key, { author: "meshcore.cz", sourceTitle, sourceUrl, text });
      if (!info) {
        response.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" }).end("Import se nepodařilo uložit.");
        return;
      }
      redirectAdmin(response, `${adminBasePath}/node-info?imported=1`);
      return;
    }
    if (path === "/admin/photos/moderate") {
      const id = String(form.get("id") || "");
      const reportId = String(form.get("report") || "");
      const action = String(form.get("action") || "");
      const status = ["pending", "approved", "hidden", "all", "reports"].includes(form.get("status"))
        ? form.get("status")
        : "pending";
      if (action === "delete") photoStore.remove(id);
      else if (action === "approve") photoStore.setStatus(id, "approved");
      else if (action === "cover") photoStore.setCover(id);
      else if (action === "hide") photoStore.setStatus(id, "hidden");
      else if (action === "dismiss") photoStore.resolveReport(reportId);
      redirectAdmin(response, `${adminBasePath}/photos?status=${encodeURIComponent(status)}`);
      return;
    }
    if (path === "/admin/comments/delete") {
      commentStore.remove(form.get("id"));
      redirectAdmin(response, adminBasePath + "/comments");
      return;
    }
    if (path === "/admin/feedback/moderate") {
      const id = Number(form.get("id"));
      if (Number.isFinite(id)) feedbackStore.setHidden(id, form.get("hidden") === "1");
      redirectAdmin(response, `${adminBasePath}/feedback`);
      return;
    }
    if (path === "/admin/node-info/edit") {
      const key = String(form.get("key") || "");
      const text = String(form.get("text") || "").trim();
      const author = String(form.get("author") || "").trim().slice(0, 60);
      if (text.length < 5 || text.length > 1000) {
        response.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" }).end("Text musí mít 5 až 1000 znaků.");
        return;
      }
      const info = nodeInfoStore.adminUpdate(key, { author, text });
      if (!info) {
        response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" }).end("Not Found");
        return;
      }
      redirectAdmin(response, `${adminBasePath}/node-info`);
      return;
    }
    if (path === "/admin/node-info/moderate") {
      const key = form.get("key");
      const action = form.get("action");
      if (action === "approve") nodeInfoStore.approve(key);
      else if (action === "reject") nodeInfoStore.reject(key);
      redirectAdmin(response, `${adminBasePath}/node-info`);
      return;
    }
    if (path === "/admin/node-info/delete") {
      nodeInfoStore.remove(form.get("key"));
      redirectAdmin(response, `${adminBasePath}/node-info`);
      return;
    }
    response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" }).end("Not Found");
    return;
  }
  methodNotAllowed(response, "GET, POST", { "Content-Type": "text/plain; charset=utf-8" });
}

const WRITE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

function normalizeOrigin(value) {
  try {
    return value ? new URL(String(value)).origin : "";
  } catch {
    return "";
  }
}

const LIVE_READ_PATHS = new Set([
  "/api/history",
  "/api/packet-routes",
  "/api/packets",
  "/api/recent",
  "/api/resolve-hops",
  "/api/search",
]);

function requestSourceAllowed(request) {
  const host = String(request.headers.host || "").toLowerCase().replace(/:\d+$/, "").replace(/^\[|\]$/g, "");
  if (!writeAllowedHosts.has(host)) return false;
  const origin = normalizeOrigin(request.headers.origin);
  if (origin) return writeAllowedOrigins.has(origin);
  const referer = normalizeOrigin(request.headers.referer);
  if (referer) return writeAllowedOrigins.has(referer);
  const peer = request.socket?.remoteAddress || "";
  return ["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(peer)
    && ["localhost", "127.0.0.1", "::1"].includes(host);
}

function writeRequestAllowed(request, url) {
  if (!WRITE_METHODS.has(String(request.method || "").toUpperCase())) return true;
  if (url.pathname === "/api/telegram/webhook") return true;
  return requestSourceAllowed(request);
}

function liveReadRequestAllowed(request, url) {
  if (url.pathname !== "/events/packets" && !LIVE_READ_PATHS.has(url.pathname)) return true;
  if (request.method !== "GET" && request.method !== "HEAD") return true;
  return requestSourceAllowed(request);
}

let nodesPayloadCache = { at: 0, sourceAt: 0, stale: false, body: "" };
const hopCache = new Map();
const HOP_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const HOP_CACHE_LIMIT = 20_000;
const storeHops = (entries, at) => {
  for (const [prefix, entry] of Object.entries(entries || {})) {
    const key = String(prefix).toUpperCase();
    if (!key || !entry) continue;
    hopCache.delete(key);
    hopCache.set(key, { at, entry });
    while (hopCache.size > HOP_CACHE_LIMIT) hopCache.delete(hopCache.keys().next().value);
  }
};
const resolveInflight = new Map();
const resolveQueue = [];
let activeResolveFetches = 0;
let resolveDiagnostics = null;

function recordResolveDiagnostics({ requested, missing, jobs = [], results = [], totalMs }) {
  resolveDiagnostics ??= {
    requests: 0, fullCacheHits: 0, prefixHits: 0, prefixMisses: 0,
    chunks: 0, sharedChunks: 0, failedChunks: 0, slowRequests: 0,
    maxQueueDepth: 0, maxQueueMs: 0, maxUpstreamMs: 0, maxTotalMs: 0,
  };
  const stats = resolveDiagnostics;
  stats.requests += 1;
  stats.fullCacheHits += Number(missing === 0);
  stats.prefixHits += requested - missing;
  stats.prefixMisses += missing;
  stats.chunks += jobs.length;
  stats.sharedChunks += jobs.filter((job) => job.shared).length;
  stats.failedChunks += results.filter((result) => result.status === "rejected" || !result.value.ok).length;
  stats.slowRequests += Number(totalMs >= 1000);
  stats.maxTotalMs = Math.max(stats.maxTotalMs, Math.round(totalMs));
  for (const { timing } of jobs) {
    stats.maxQueueDepth = Math.max(stats.maxQueueDepth, timing.queueDepth);
    stats.maxQueueMs = Math.max(stats.maxQueueMs, Math.round(timing.queueMs));
    stats.maxUpstreamMs = Math.max(stats.maxUpstreamMs, Math.round(timing.upstreamMs));
  }
}

setInterval(() => {
  if (!resolveDiagnostics) return;
  console.info(`Resolve hops diagnostics: ${JSON.stringify(resolveDiagnostics)}`);
  resolveDiagnostics = null;
}, 60_000).unref();

const runResolveFetch = (task) => new Promise((resolve, reject) => {
  const run = () => {
    activeResolveFetches += 1;
    Promise.resolve().then(task).then(resolve, reject).finally(() => {
      activeResolveFetches -= 1;
      const next = resolveQueue.shift();
      if (next) next();
    });
  };
  if (activeResolveFetches < 16) run();
  else resolveQueue.push(run);
});
const fetchResolveShared = (cacheKey, target) => {
  const existing = resolveInflight.get(cacheKey);
  if (existing) return { ...existing, shared: true };
  const timing = { queueDepth: resolveQueue.length, queueMs: 0, upstreamMs: 0 };
  const queuedAt = performance.now();
  let startedAt = queuedAt;
  const pending = runResolveFetch(() => {
    startedAt = performance.now();
    timing.queueMs = startedAt - queuedAt;
    return fetch(target, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(upstreamTimeoutMs),
    });
  }).then(async (response) => ({
    ok: response.ok,
    status: response.status,
    contentType: response.headers.get("content-type"),
    body: Buffer.from(await response.arrayBuffer()),
  })).finally(() => {
    timing.upstreamMs = performance.now() - startedAt;
    resolveInflight.delete(cacheKey);
  });
  const job = { pending, timing, shared: false };
  resolveInflight.set(cacheKey, job);
  return job;
};

async function handleRequest(request, response) {
  const nodesCache = getNodesCache();
  const statsCache = getStatsCache();
  for (const [name, value] of Object.entries(securityHeaders)) response.setHeader(name, value);
  let url;
  let decodedPathname;
  try {
    url = new URL(request.url || "", requestBase);
    decodedPathname = decodeURIComponent(url.pathname);
    decodeURIComponent(url.search);
  } catch {
    response.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" });
    response.end("Malformed request URL");
    return;
  }

  const writeDenied = !writeRequestAllowed(request, url);
  const liveDenied = !liveReadRequestAllowed(request, url);
  if (writeDenied || liveDenied) {
    securityEvents?.record({
      category: writeDenied ? "foreign-write" : "foreign-live-read",
      ip: clientIp(request),
      method: request.method,
      path: url.pathname,
      origin: String(request.headers.origin || ""),
      referer: String(request.headers.referer || ""),
      host: String(request.headers.host || ""),
    });
    if (url.pathname.startsWith("/api/")) {
      sendJson(response, 403, {
        error: liveDenied && !writeDenied
          ? "Živá data jsou dostupná pouze z domény této mapy."
          : "Zápis je povolen pouze z domény této mapy.",
      });
    } else {
      response.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
      response.end("Forbidden");
    }
    return;
  }

  if (url.pathname === "/api/security/config") {
    if (request.method !== "GET" && request.method !== "HEAD") {
      methodNotAllowed(response, "GET, HEAD");
      return;
    }
    sendJson(response, 200, turnstile.publicConfig());
    return;
  }

  if (turnstile.enabled && requiresTurnstile(request.method, url.pathname)) {
    const result = await turnstile.verify(request, clientIp(request));
    if (!result.ok) {
      sendJson(response, result.status, {
        error: result.status === 503
          ? "Ověření proti robotům není dostupné. Zkuste to za chvíli."
          : "Ověření proti robotům selhalo. Zkuste požadavek odeslat znovu.",
      }, result.retryAfter ? { "Retry-After": String(result.retryAfter) } : {});
      return;
    }
  }

  if (url.pathname === "/admin" || url.pathname.startsWith("/admin/")) {
    await handleAdminRequest(request, response, url);
    return;
  }

  if (url.pathname === "/api/telegram/webhook") {
    await handleTelegramWebhook(request, response);
    return;
  }

  if (url.pathname === "/events/packets") {
    const streamIp = clientIp(request);
    if (request.method !== "GET" && request.method !== "HEAD") {
      securityEvents?.record({
        category: "method-probe",
        ip: streamIp,
        method: request.method,
        path: url.pathname,
        origin: String(request.headers.origin || ""),
      });
      methodNotAllowed(response, "GET, HEAD");
      return;
    }
    const liveRate = checkLiveRead(streamIp);
    if (!liveRate.ok) {
      securityEvents?.record({ category: "rate-limit", ip: streamIp, method: request.method, path: url.pathname });
      sendJson(response, 429, { error: liveRate.message || "Příliš mnoho požadavků, zkuste to později." }, { "Retry-After": String(liveRate.retryAfter) });
      return;
    }
    let openStreams = 0;
    for (const stream of packetStreams) if (stream.ip === streamIp) openStreams += 1;
    if (openStreams >= maxPacketStreamsPerIp) {
      securityEvents?.record({ category: "sse-ip-limit", ip: streamIp, method: request.method, path: url.pathname });
      sendJson(response, 429, { error: "Příliš mnoho otevřených streamů z této IP adresy." }, { "Retry-After": "60" });
      return;
    }
    if (packetStreams.size >= maxPacketStreams) {
      response.writeHead(503, {
        "Content-Type": "text/plain; charset=utf-8",
        "Retry-After": "10",
      });
      response.end("Too many event stream clients");
      return;
    }
    response.writeHead(200, {
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "Content-Type": "text/event-stream; charset=utf-8",
      "X-Accel-Buffering": "no",
    });
    const client = {
      blocked: false,
      ip: streamIp,
      onDrain: null,
      response,
    };
    client.onDrain = () => {
      client.blocked = false;
    };
    packetStreams.add(client);
    visitStore.recordVisit(clientIp(request));
    visitStore.updatePeak(packetStreams.size);
    broadcastStatus();
    if (url.searchParams.get("replay") !== "0") {
      for (const packet of recentPackets.values()) {
        if (!sendStreamEvent(client, "packet", packet)) break;
      }
    }
    response.once("close", () => {
      packetStreams.delete(client);
      visitStore.updatePeak(packetStreams.size);
      broadcastStatus();
    });
    return;
  }

  if (url.pathname === "/api/version") {
    if (request.method !== "GET" && request.method !== "HEAD") {
      methodNotAllowed(response, "GET");
      return;
    }
    const body = JSON.stringify({
      build: currentBuild(),
      environment: publicBasePath === "/beta" ? "beta" : "production",
    });
    response.writeHead(200, {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    });
    response.end(request.method === "HEAD" ? undefined : body);
    return;
  }

  if (url.pathname === "/api/health") {
    if (request.method !== "GET" && request.method !== "HEAD") {
      methodNotAllowed(response, "GET");
      return;
    }
    const body = JSON.stringify(healthPayload());
    response.writeHead(200, {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    });
    response.end(request.method === "HEAD" ? undefined : body);
    return;
  }

  if (url.pathname === "/api/search") {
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
  }

  if (url.pathname === "/api/node-relay") {
    if (request.method !== "GET" && request.method !== "HEAD") {
      methodNotAllowed(response, "GET, HEAD");
      return;
    }
    const key = String(url.searchParams.get("key") || "").trim().toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(key)) {
      sendJson(response, 400, { error: "Neplatný klíč nodu." });
      return;
    }
    const node = cachedNodeByKey(key);
    const declaredHashBytes = Math.max(Number(node?.hash_size) || 0, Number(node?.multi_byte_max_hash_size) || 0);
    const hashBytes = declaredHashBytes >= 2 ? declaredHashBytes : 0;
    const prefix = hashBytes && node?.public_key ? String(node.public_key).slice(0, hashBytes * 2).toUpperCase() : "";
    const stats = prefix ? packetStore.relayStats(prefix, hashBytes) : null;
    sendJson(response, 200, { key, ...(stats || { hashBytes, prefix, lastRelayed: null, relayActive: false, relayCount1h: 0, relayCount24h: 0, unscopedRelay24h: 0 }) });
    return;
  }

  if (url.pathname === "/api/node-info") {
    if (request.method === "GET" || request.method === "HEAD") {
      const key = String(url.searchParams.get("key") || "").trim().toLowerCase();
      if (!/^[0-9a-f]{64}$/.test(key)) {
        sendJson(response, 400, { error: "Neplatný klíč nodu." });
        return;
      }
      sendJson(response, 200, { info: nodeInfoStore.get(key) });
      return;
    }
    if (request.method !== "POST") {
      methodNotAllowed(response, "GET, HEAD, POST");
      return;
    }
    const ip = clientIp(request);
    const rate = checkNodeInfo(ip);
    if (!rate.ok) {
      sendJson(response, 429, { error: rate.message }, { "Retry-After": String(rate.retryAfter) });
      return;
    }
    let payload;
    try {
      payload = JSON.parse(await readBody(request, 8192));
    } catch {
      sendJson(response, 400, { error: "Neplatný požadavek." });
      return;
    }
    const key = String(payload?.key || "").trim().toLowerCase();
    const text = String(payload?.text || "").trim();
    const author = String(payload?.author || "").trim().slice(0, 60);
    if (!/^[0-9a-f]{64}$/.test(key)) {
      sendJson(response, 400, { error: "Neplatný klíč nodu." });
      return;
    }
    if (text.length < 5 || text.length > 1000) {
      sendJson(response, 400, { error: "Info musí mít 5 až 1000 znaků." });
      return;
    }
    const password = String(payload?.password || "");
    if (password && (password.length < 6 || password.length > 128)) {
      sendJson(response, 400, { error: "Heslo musí mít 6 až 128 znaků." });
      return;
    }
    const result = nodeInfoStore.submit({
      author,
      ipHash: hashIp(ip),
      nodeKey: key,
      password,
      text,
      token: String(payload?.token || ""),
    });
    if (!result) {
      sendJson(response, 400, { error: "Info se nepodařilo uložit." });
      return;
    }
    if (result.error === "bad_password") {
      sendJson(response, 403, { error: "Nesprávné heslo pro úpravu tohoto info." });
      return;
    }
    if (result.error === "invalid_password") {
      sendJson(response, 400, { error: "Heslo musí mít 6 až 128 znaků." });
      return;
    }
    notifyNodeInfo(result.info, result.status);
    sendJson(response, 200, {
      info: result.info,
      ...(result.manageToken ? { manageToken: result.manageToken } : {}),
      ok: true,
      status: result.status,
    });
    return;
  }

  if (url.pathname === "/api/node-info/delete") {
    if (request.method !== "POST") {
      methodNotAllowed(response, "POST");
      return;
    }
    const ip = clientIp(request);
    const rate = checkNodeInfo(ip);
    if (!rate.ok) {
      sendJson(response, 429, { error: rate.message }, { "Retry-After": String(rate.retryAfter) });
      return;
    }
    let payload;
    try {
      payload = JSON.parse(await readBody(request, 8192));
    } catch {
      sendJson(response, 400, { error: "Neplatný požadavek." });
      return;
    }
    const key = String(payload?.key || "").trim().toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(key)) {
      sendJson(response, 400, { error: "Neplatný klíč nodu." });
      return;
    }
    const result = nodeInfoStore.removeOwned(key, {
      password: String(payload?.password || ""),
      token: String(payload?.token || ""),
    });
    if (result.error === "not_found") {
      sendJson(response, 404, { error: "Info nodu nebylo nalezeno." });
      return;
    }
    if (result.error === "forbidden") {
      sendJson(response, 403, { error: "Info může smazat jen majitel (token nebo heslo) nebo správce." });
      return;
    }
    sendJson(response, 200, { deleted: true, ok: true });
    return;
  }

  if (url.pathname === "/api/photos/config") {
    if (request.method !== "GET" && request.method !== "HEAD") {
      methodNotAllowed(response, "GET, HEAD");
      return;
    }
    sendJson(response, 200, { autoApprove: photoAutoApprove });
    return;
  }

  if (url.pathname === "/api/photos") {
    if (request.method === "GET" || request.method === "HEAD") {
      const key = String(url.searchParams.get("key") || "").trim().toLowerCase();
      if (!/^[0-9a-f]{64}$/.test(key)) {
        sendJson(response, 400, { error: "Neplatný klíč nodu." });
        return;
      }
      const photos = photosWithVotes(photoStore.listApproved(key, 12), request);
      sendJson(response, 200, { photos });
      return;
    }
    if (request.method !== "POST") {
      methodNotAllowed(response, "GET, HEAD, POST");
      return;
    }
    const key = String(request.headers["x-photo-key"] || "").trim().toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(key)) {
      sendJson(response, 400, { error: "Neplatný klíč nodu." });
      return;
    }
    if (request.headers["x-photo-consent"] !== "1") {
      sendJson(response, 400, { error: "Je potřeba potvrdit právo fotku zveřejnit." });
      return;
    }
    const ownerPassword = decodeHeaderValue(request.headers["x-photo-manage-password"] || "");
    if (ownerPassword && (ownerPassword.length < 8 || ownerPassword.length > 128)) {
      sendJson(response, 400, { error: "Heslo pro správu fotek musí mít 8 až 128 znaků." });
      return;
    }
    if (!photoToken) {
      sendJson(response, 503, { error: "Nahrávání fotek není nakonfigurované." });
      return;
    }
    const ip = clientIp(request);
    const batchSize = Number(request.headers["x-photo-batch-size"]);
    const batchIndex = Number(request.headers["x-photo-batch-index"]);
    const batch = Number.isInteger(batchSize) && batchSize > 0 && batchSize <= 5
      && Number.isInteger(batchIndex) && batchIndex >= 0 && batchIndex < batchSize;
    const rate = checkPhotoUpload(ip, Date.now(), { skipCooldown: batch && batchIndex > 0 });
    if (!rate.ok) {
      sendJson(response, 429, { error: rate.message }, { "Retry-After": String(rate.retryAfter) });
      return;
    }
    const declared = Number(request.headers["content-length"]);
    if (Number.isFinite(declared) && declared > photoMaxBytes) {
      sendJson(response, 413, { error: "Fotka je příliš velká." });
      return;
    }
    let buffer;
    try {
      buffer = await readBodyBuffer(request, photoMaxBytes);
    } catch (error) {
      sendJson(response, error.code === "too_large" ? 413 : 400, {
        error: error.code === "too_large" ? "Fotka je příliš velká." : "Fotku se nepodařilo načíst.",
      });
      return;
    }
    try {
      buffer = await normalizeUploadedImage(buffer, { maxBytes: photoMaxBytes, maxDimension: photoMaxDimension });
      const manageToken = randomBytes(32).toString("base64url");
      const photo = photoStore.create({
        author: cleanPhotoText(decodeHeaderValue(request.headers["x-photo-author"]), 60),
        buffer,
        caption: cleanPhotoText(decodeHeaderValue(request.headers["x-photo-caption"]), 240),
        ipHash: hashIp(ip),
        ownerPassword,
        ownerToken: manageToken,
        nodeKey: key,
        status: photoAutoApprove ? "approved" : "pending",
      });
      if (request.headers["x-photo-cover"] === "1") photoStore.requestCover(photo.id);
      queueNewPhotoNotification(
        photo,
        String(request.headers["x-photo-batch-id"] || "").slice(0, 64),
        batch ? batchSize : 1,
      );
      sendJson(response, 202, { id: photo.id, manageToken, ok: true, status: photo.status });
    } catch (error) {
      if (error instanceof PhotoError) {
        const status = error.code === "too_large" || error.code === "too_large_dimensions" ? 413
          : error.code === "store_full" ? 507
            : error.code === "node_limit" ? 409
              : error.code === "busy" ? 429
                : error.code === "invalid_image" ? 415 : 400;
        sendJson(response, status, { error: error.message });
        return;
      }
      throw error;
    }
    return;
  }

  if (url.pathname === "/api/photos/report") {
    if (request.method !== "POST") {
      methodNotAllowed(response, "POST");
      return;
    }
    const ip = clientIp(request);
    const rate = checkPhotoReport(ip);
    if (!rate.ok) {
      sendJson(response, 429, { error: rate.message }, { "Retry-After": String(rate.retryAfter) });
      return;
    }
    let payload;
    try {
      payload = JSON.parse(await readBody(request, 8192));
    } catch {
      sendJson(response, 400, { error: "Neplatný požadavek." });
      return;
    }
    const photoId = String(payload?.photoId || "").toLowerCase();
    if (!/^[0-9a-f-]{36}$/.test(photoId)) {
      sendJson(response, 400, { error: "Neplatná fotka." });
      return;
    }
    const reason = String(payload?.reason || "other");
    if (!["inappropriate", "other", "owner", "privacy"].includes(reason)) {
      sendJson(response, 400, { error: "Neplatný důvod." });
      return;
    }
    const message = cleanPhotoText(payload?.message, 500);
    if (message.length < 5) {
      sendJson(response, 400, { error: "Napište prosím důvod žádosti (alespoň 5 znaků)." });
      return;
    }
    const contact = cleanPhotoText(payload?.contact, 200);
    const reportId = photoStore.createReport({
      contact,
      ipHash: hashIp(ip),
      message,
      photoId,
      reason,
    });
    if (reportId) {
      notifyNewReport({ contact, message, photo: photoStore.get(photoId), reason, reportId });
    }
    sendJson(response, 200, { ok: true });
    return;
  }

  if (url.pathname === "/api/photos/nodes") {
    if (request.method !== "GET" && request.method !== "HEAD") {
      methodNotAllowed(response, "GET");
      return;
    }
    const nodes = photoStore.listApprovedNodeCounts();
    response.writeHead(200, {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    });
    response.end(request.method === "HEAD" ? undefined : JSON.stringify({ nodes, total: nodes.length }));
    return;
  }

  if (url.pathname === "/api/photos/all") {
    if (request.method !== "GET" && request.method !== "HEAD") {
      methodNotAllowed(response, "GET, HEAD");
      return;
    }
    if (!enforceReadRate(request, response, checkPhotoList)) return;
    const names = photoNodeNames();
    const entries = photoStore.listApprovedAll(2000);
    const summaries = photoVotingEnabled
      ? photoStore.voteSummary(entries.map((photo) => photo.id), requestVoterHash(request))
      : new Map();
    const photos = entries.map((photo) => ({
      ...publicPhoto(photo, summaries.get(photo.id)),
      nodeKey: photo.nodeKey,
      nodeName: names.get(photo.nodeKey) || photo.nodeKey.slice(0, 8),
    }));
    response.writeHead(200, {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    });
    response.end(request.method === "HEAD" ? undefined : JSON.stringify({ photos }));
    return;
  }

  if (url.pathname === "/api/photos/view") {
    if (!photoToken || !safeEqualText(url.searchParams.get("token") || "", photoToken)) {
      response.writeHead(404).end("Not Found");
      return;
    }
    const status = ["pending", "approved", "hidden", "all", "reports"].includes(url.searchParams.get("status"))
      ? url.searchParams.get("status")
      : "pending";
    const entries = status === "reports" ? [] : photoStore.listAdmin(status, 300);
    const reports = status === "reports" ? photoStore.listReports("open", 300) : [];
    const openReports = photoStore.openReportCount();
    response.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
    response.end(renderPhotoPage(entries, reports, photoToken, status, openReports));
    return;
  }

  if (url.pathname === "/api/photos/moderate") {
    if (request.method !== "POST") {
      methodNotAllowed(response, "POST");
      return;
    }
    const form = await readAdminForm(request);
    if (!form) {
      response.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" }).end("Bad Request");
      return;
    }
    const admin = adminSessionValid(request);
    const token = String(form.get("token") || "");
    if (!admin && (!photoToken || !safeEqualText(token, photoToken))) {
      response.writeHead(404).end("Not Found");
      return;
    }
    const id = String(form.get("id") || "");
    const reportId = String(form.get("report") || "");
    const action = String(form.get("action") || "");
    const requestedStatus = String(form.get("status") || "");
    const status = ["pending", "approved", "hidden", "all", "reports"].includes(requestedStatus)
      ? requestedStatus
      : "pending";
    if (action === "delete" || action === "approve" || action === "hide") {
      if (!/^[0-9a-f-]{36}$/.test(id)) {
        response.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" }).end("Invalid photo");
        return;
      }
    } else if (action === "dismiss") {
      if (!/^\d+$/.test(reportId)) {
        response.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" }).end("Invalid report");
        return;
      }
    } else {
      response.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" }).end("Invalid action");
      return;
    }
    if (action === "delete") photoStore.remove(id);
    else if (action === "approve") photoStore.setStatus(id, "approved");
    else if (action === "hide") photoStore.setStatus(id, "hidden");
    else if (action === "dismiss") photoStore.resolveReport(reportId);
    response.writeHead(303, {
      "Cache-Control": "no-store",
      Location: admin
        ? `${adminBasePath}/photos?status=${encodeURIComponent(status)}`
        : `view?token=${encodeURIComponent(photoToken)}&status=${encodeURIComponent(status)}`,
    });
    response.end();
    return;
  }

  const photoVoteMatch = photoVotingEnabled
    ? /^\/api\/photos\/([0-9a-f-]{36})\/vote$/.exec(url.pathname)
    : null;
  if (photoVoteMatch) {
    if (request.method !== "POST") {
      methodNotAllowed(response, "POST");
      return;
    }
    const id = photoVoteMatch[1].toLowerCase();
    const ip = clientIp(request);
    const rate = checkPhotoVote(ip);
    if (!rate.ok) {
      sendJson(response, 429, { error: "Příliš mnoho hlasů. Zkuste to později." }, { "Retry-After": String(rate.retryAfter) });
      return;
    }
    const voterHash = requestVoterHash(request);
    if (!voterHash) {
      sendJson(response, 400, { error: "Chybí anonymní identita pro hlasování." });
      return;
    }
    let payload;
    try {
      payload = JSON.parse(await readBody(request, 1024));
    } catch {
      sendJson(response, 400, { error: "Neplatný požadavek." });
      return;
    }
    const value = Number(payload?.value);
    if (![0, 1, -1].includes(value)) {
      sendJson(response, 400, { error: "Neplatný hlas." });
      return;
    }
    const summary = photoStore.vote(id, voterHash, value);
    if (!summary) {
      sendJson(response, 404, { error: "Fotka nebyla nalezena." });
      return;
    }
    sendJson(response, 200, { ok: true, ...summary });
    return;
  }

  const photoManageMatch = /^\/api\/photos\/([0-9a-f-]{36})\/manage$/.exec(url.pathname);
  if (photoManageMatch) {
    if (request.method !== "POST") {
      methodNotAllowed(response, "POST");
      return;
    }
    const id = photoManageMatch[1].toLowerCase();
    const ip = clientIp(request);
    const rate = checkPhotoManage(ip);
    if (!rate.ok) {
      sendJson(response, 429, { error: "Příliš mnoho pokusů o správu fotek. Zkuste to později." }, { "Retry-After": String(rate.retryAfter) });
      return;
    }
    let payload;
    try {
      payload = JSON.parse(await readBody(request, 8192));
    } catch {
      sendJson(response, 400, { error: "Neplatný požadavek." });
      return;
    }
    const photo = photoStore.get(id);
    if (!photo) {
      sendJson(response, 404, { error: "Fotka nebyla nalezena." });
      return;
    }
    const admin = adminSessionValid(request);
    const authHeader = String(request.headers.authorization || "");
    const token = /^Bearer\s+([A-Za-z0-9_-]{32,})$/i.exec(authHeader)?.[1] || "";
    const password = typeof payload?.password === "string" ? payload.password : "";
    if (!admin && !photoStore.authorizeOwner(id, { token, password })) {
      sendJson(response, 403, { error: "Nesprávný přístupový token nebo heslo." });
      return;
    }
    const action = String(payload?.action || "");
    if (action === "edit") {
      if (photo.status === "hidden") {
        sendJson(response, 409, { error: "Skrytou fotku může upravit pouze správce." });
        return;
      }
      const updated = photoStore.updateOwnerMetadata(id, {
        author: cleanPhotoText(payload?.author, 60),
        caption: cleanPhotoText(payload?.caption, 240),
      });
      if (!updated) {
        sendJson(response, 409, { error: "Fotku se nepodařilo upravit." });
        return;
      }
      sendJson(response, 200, {
        ok: true,
        photo: { author: updated.author, caption: updated.caption, id: updated.id, status: updated.status },
      });
      return;
    }
    if (action === "delete") {
      photoStore.remove(id);
      sendJson(response, 200, { deleted: true, ok: true });
      return;
    }
    sendJson(response, 400, { error: "Neznámá akce." });
    return;
  }

  if (url.pathname === "/api/photos/comments") {
    if (request.method !== "GET" && request.method !== "POST") return methodNotAllowed(response, "GET, POST");
    const photoId = (url.searchParams.get("id") || "").toLowerCase();
    const photo = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(photoId) ? photoStore.get(photoId) : null;
    if (photo?.status !== "approved") return sendJson(response, 404, { error: "Fotka nebyla nalezena." });
    if (request.method === "GET") return sendJson(response, 200, commentStore.listForPhoto(photoId));

    const ip = clientIp(request);
    const rate = checkComment(ip);
    if (!rate.ok) return sendJson(response, 429, { error: rate.message }, { "Retry-After": String(rate.retryAfter) });
    let payload;
    try {
      payload = JSON.parse(await readBody(request, 8192));
    } catch {
      return sendJson(response, 400, { error: "Neplatný požadavek." });
    }
    if (photoStore.get(photoId)?.status !== "approved") return sendJson(response, 404, { error: "Fotka nebyla nalezena." });
    if (typeof payload?.reportId === "string") {
      if (!commentStore.reportPhotoComment(photoId, payload.reportId)) {
        return sendJson(response, 404, { error: "Komentář nebyl nalezen." });
      }
      return sendJson(response, 200, { ok: true });
    }
    if (typeof payload?.text !== "string" || (payload.author != null && typeof payload.author !== "string")) {
      return sendJson(response, 400, { error: "Neplatný komentář." });
    }
    const now = Date.now();
    if (commentStore.countSince(startOfUtcDay(now)) >= commentDailyLimit) {
      return sendJson(response, 429, { error: "Denní limit komentářů vyčerpán." }, { "Retry-After": "3600" });
    }
    const comment = commentStore.create({ photoId, nodeKey: photo.nodeKey, author: payload.author, text: payload.text, ipHash: hashIp(ip) }, now);
    if (!comment) return sendJson(response, 400, { error: "Komentář musí mít 2 až 500 znaků." });
    commentStore.pruneTo(commentMaxRows);
    notifyNewComment(comment);
    return sendJson(response, 201, { ok: true, comment });
  }

  if (url.pathname.startsWith("/api/photos/")) {
    const id = decodeURIComponent(url.pathname.slice("/api/photos/".length)).toLowerCase();
    if (!/^[0-9a-f-]{36}$/.test(id)) {
      response.writeHead(404).end("Not Found");
      return;
    }
    const photo = photoStore.get(id);
    const token = url.searchParams.get("token") || "";
    const admin = adminSessionValid(request);
    if (!photo || (photo.status !== "approved" && !admin && (!photoToken || !safeEqualText(token, photoToken)))) {
      response.writeHead(404).end("Not Found");
      return;
    }
    const filePath = photoStore.filePath(id);
    if (!filePath || !existsSync(filePath)) {
      response.writeHead(404).end("Not Found");
      return;
    }
    response.writeHead(200, {
      "Cache-Control": photo.status === "approved" ? "public, max-age=31536000, immutable" : "no-store",
      "Content-Length": photo.bytes,
      "Content-Type": photo.mime,
    });
    if (request.method === "HEAD") {
      response.end();
      return;
    }
    createReadStream(filePath).on("error", () => {
      if (!response.writableEnded) response.destroy();
    }).pipe(response);
    return;
  }

  if (url.pathname === "/api/node-detail") {
    if (request.method !== "GET" && request.method !== "HEAD") {
      methodNotAllowed(response, "GET");
      return;
    }
    if (!enforceReadRate(request, response, checkNodeDetail)) return;
    const key = String(url.searchParams.get("key") || "").trim().toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(key)) {
      sendJson(response, 400, { error: "Neplatný klíč nodu." });
      return;
    }
    try {
      const { data, stale } = await fetchNodeDetail(key);
      sendJson(response, 200, data, stale ? { "X-Data-Stale": "1" } : {});
    } catch {
      sendJson(response, 502, { error: "Detail nodu není dostupný." });
    }
    return;
  }

  if (url.pathname === "/api/visit-stats") {
    const days = Math.min(Math.max(1, Number(url.searchParams.get("days")) || 14), 365);
    response.writeHead(200, {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    });
    response.end(JSON.stringify(visitStore.report(Date.now(), days)));
    return;
  }

  if (url.pathname === "/api/comments/count") {
    if (request.method !== "GET" && request.method !== "HEAD") {
      methodNotAllowed(response, "GET, HEAD");
      return;
    }
    const key = String(url.searchParams.get("key") || "").trim().toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(key)) {
      sendJson(response, 400, { error: "Neplatný klíč nodu." });
      return;
    }
    sendJson(response, 200, { count: commentStore.countForNode(key) });
    return;
  }

  if (url.pathname === "/api/comments") {
    if (request.method !== "GET" && request.method !== "HEAD" && request.method !== "POST") {
      methodNotAllowed(response, "GET, HEAD, POST");
      return;
    }
    if (request.method === "GET" || request.method === "HEAD") {
      const key = String(url.searchParams.get("key") || "").trim().toLowerCase();
      if (!/^[0-9a-f]{64}$/.test(key)) {
        sendJson(response, 400, { error: "Neplatný klíč nodu." });
        return;
      }
      const comments = commentStore.list(key);
      sendJson(response, 200, { comments, total: commentStore.countForNode(key) });
      return;
    }
    const ip = clientIp(request);
    const rate = checkComment(ip);
    if (!rate.ok) {
      sendJson(response, 429, { error: rate.message }, { "Retry-After": String(rate.retryAfter) });
      return;
    }
    let payload;
    try {
      payload = JSON.parse(await readBody(request));
    } catch {
      sendJson(response, 400, { error: "Neplatný požadavek." });
      return;
    }
    const key = String(payload?.key || url.searchParams.get("key") || "").trim().toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(key)) {
      sendJson(response, 400, { error: "Neplatný klíč nodu." });
      return;
    }
    const text = String(payload?.text || "").trim();
    const author = String(payload?.author || "").trim().slice(0, 60);
    if (text.length < 2 || text.length > 500) {
      sendJson(response, 400, { error: "Komentář musí mít 2 až 500 znaků." });
      return;
    }
    const now = Date.now();
    if (commentStore.countSince(startOfUtcDay(now)) >= commentDailyLimit) {
      sendJson(response, 429, { error: "Denní limit komentářů vyčerpán." }, { "Retry-After": "3600" });
      return;
    }
    const comment = commentStore.create({
      author,
      ipHash: hashIp(ip),
      nodeKey: key,
      text,
    }, now);
    if (!comment) {
      sendJson(response, 400, { error: "Komentář se nepodařilo vytvořit." });
      return;
    }
    commentStore.pruneTo(commentMaxRows);
    notifyNewComment(comment);
    sendJson(response, 200, { comment, ok: true });
    return;
  }

  if (url.pathname === "/api/feedback/public") {
    if (request.method !== "GET" && request.method !== "HEAD") {
      methodNotAllowed(response, "GET");
      return;
    }
    const entries = feedbackStore.listPublic(50);
    response.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
    response.end(JSON.stringify({ count: entries.length, entries }));
    return;
  }

  if (url.pathname === "/api/feedback"
    || url.pathname === "/api/feedback/view"
    || url.pathname === "/api/feedback/moderate") {
    const isView = url.pathname.endsWith("/view");
    const isModerate = url.pathname.endsWith("/moderate");
    if (request.method === "POST" && url.pathname === "/api/feedback") {
      const ip = clientIp(request);
      const rate = checkFeedback(ip);
      if (!rate.ok) {
        response.writeHead(429, {
          "Content-Type": "application/json; charset=utf-8",
          "Retry-After": String(rate.retryAfter),
        });
        response.end(JSON.stringify({ error: rate.message }));
        return;
      }
      let payload;
      try {
        payload = JSON.parse(await readBody(request));
      } catch {
        response.writeHead(400, { "Content-Type": "application/json; charset=utf-8" });
        response.end(JSON.stringify({ error: "Neplatný požadavek." }));
        return;
      }
      const message = String(payload?.message || "").trim();
      if (message.length < 5 || message.length > 2000) {
        response.writeHead(400, { "Content-Type": "application/json; charset=utf-8" });
        response.end(JSON.stringify({ error: "Zpráva musí mít 5 až 2000 znaků." }));
        return;
      }
      const now = Date.now();
      if (feedbackStore.countSince(startOfUtcDay(now)) >= feedbackDailyLimit) {
        response.writeHead(429, { "Content-Type": "application/json; charset=utf-8", "Retry-After": "3600" });
        response.end(JSON.stringify({ error: "Denní limit zpráv vyčerpán." }));
        return;
      }
      const category = ["bug", "idea", "other"].includes(payload?.category) ? payload.category : "other";
      const contact = String(payload?.contact || "").trim().slice(0, 200);
      const name = String(payload?.name || "").trim().slice(0, 60);
      const isPublic = payload?.isPublic === true;
      const userAgent = String(request.headers["user-agent"] || "").slice(0, 300);
      const ipHash = hashIp(ip);
      const id = feedbackStore.record({ category, message, contact, name, isPublic, ipHash, userAgent }, now);
      feedbackStore.pruneTo(feedbackMaxRows);
      notifyNewFeedback({ category, isPublic, message, name });
      response.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
      response.end(JSON.stringify({ ok: true, id }));
      return;
    }
    if (isModerate) {
      if (request.method !== "POST") {
        methodNotAllowed(response, "POST");
        return;
      }
      const form = await readAdminForm(request);
      if (!form) {
        response.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" }).end("Bad Request");
        return;
      }
      const admin = adminSessionValid(request);
      const token = String(form.get("token") || "");
      if (!admin && (!feedbackToken || !safeEqualText(token, feedbackToken))) {
        response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" }).end("Not found");
        return;
      }
      const id = Number(form.get("id"));
      if (!Number.isSafeInteger(id) || id <= 0) {
        response.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" }).end("Invalid entry");
        return;
      }
      const hidden = form.get("hidden") !== "0";
      feedbackStore.setHidden(id, hidden);
      response.writeHead(303, {
        "Cache-Control": "no-store",
        Location: admin ? `${adminBasePath}/feedback` : `view?token=${encodeURIComponent(feedbackToken)}`,
      });
      response.end();
      return;
    }
    if (request.method !== "GET" && request.method !== "HEAD") {
      methodNotAllowed(response, isView ? "GET, HEAD" : "GET, HEAD, POST");
      return;
    }
    if (!feedbackToken || !safeEqualText(url.searchParams.get("token") || "", feedbackToken)) {
      response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" }).end("Not found");
      return;
    }
    const entries = feedbackStore.list(200);
    if (isView) {
      response.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
      response.end(renderFeedbackPage(entries, feedbackToken));
    } else {
      response.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
      response.end(JSON.stringify({ count: entries.length, entries }));
    }
    return;
  }

  if (url.pathname === "/api/packet-routes") {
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
  }

  if (url.pathname === "/api/history") {
    if (request.method !== "GET" && request.method !== "HEAD") {
      methodNotAllowed(response, "GET");
      return;
    }
    if (!enforceReadRate(request, response)) return;
    const sinceParam = url.searchParams.has("since") ? Number(url.searchParams.get("since")) : NaN;
    const limitParam = url.searchParams.has("limit") ? Number(url.searchParams.get("limit")) : NaN;
    const since = Number.isFinite(sinceParam) ? sinceParam : Date.now() - 24 * 60 * 60 * 1000;
    const limit = Number.isFinite(limitParam) ? Math.min(Math.max(1, limitParam), 20_000) : 4_000;
    const packets = packetStore.querySince(since, limit).map(historyRowToPacket);
    response.writeHead(200, {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    });
    response.end(JSON.stringify({ count: packets.length, packets, since }));
    return;
  }

  if (url.pathname === "/api/packet-history") {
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
  }

  if (url.pathname === "/api/recent") {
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
  }

  if (url.pathname === "/api/usefulness-changes") {
    if (request.method !== "GET") return methodNotAllowed(response, "GET");
    if (!enforceReadRate(request, response, checkNodeHistory)) return;
    const rankings = getUsefulnessChanges();
    if (!rankings) return sendJson(response, 503, { error: "Žebříček změn zatím není k dispozici." });
    const period = url.searchParams.get("period") ?? "3d";
    if (!Object.hasOwn(rankings, period)) return sendJson(response, 400, { error: "Neplatné období." });
    return sendJson(response, 200, rankings[period]);
  }

  if (url.pathname === "/api/node-history") {
    if (request.method !== "GET") {
      methodNotAllowed(response, "GET");
      return;
    }
    if (!enforceReadRate(request, response, checkNodeHistory)) return;
    const key = String(url.searchParams.get("key") || "").toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(key)) {
      sendJson(response, 400, { error: "Neplatný klíč uzlu." });
      return;
    }
    const requestedDays = Number(url.searchParams.get("days") || 7);
    const days = Number.isFinite(requestedDays) ? Math.min(30, Math.max(1, requestedDays)) : 7;
    sendJson(response, 200, { key, days, samples: metricsStore.history(key, days) });
    return;
  }

  if (url.pathname === "/api/node-neighbors") {
    if (request.method !== "GET") return methodNotAllowed(response, "GET");
    if (!enforceReadRate(request, response, checkNodeHealth)) return;
    const key = (url.searchParams.get("key") || "").toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(key)) return sendJson(response, 400, { error: "Neplatný klíč uzlu." });
    try {
      const neighbors = await getNeighbors(key);
      if (!response.destroyed) sendJson(response, 200, { neighbors });
    } catch {
      if (!response.destroyed) sendJson(response, 503, { error: "Přehled sousedů je dočasně nedostupný." });
    }
    return;
  }

  if (url.pathname === "/api/node-health") {
    if (request.method !== "GET") {
      methodNotAllowed(response, "GET");
      return;
    }
    if (!enforceReadRate(request, response, checkNodeHealth)) return;
    const key = String(url.searchParams.get("key") || "").toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(key)) {
      sendJson(response, 400, { error: "Neplatný klíč uzlu." });
      return;
    }
    const requestedDays = Number(url.searchParams.get("days") || 7);
    let days = Number.isFinite(requestedDays) ? Math.min(365, Math.max(1, requestedDays)) : 7;
    let bounds = null;
    if (url.searchParams.has("from") || url.searchParams.has("to")) {
      const from = Number(url.searchParams.get("from") || NaN);
      const to = Number(url.searchParams.get("to") || NaN);
      if (!Number.isSafeInteger(from) || !Number.isSafeInteger(to) || from < 0 || to <= from || to - from > 366 * 86_400_000 || to > Date.now() + 86_400_000) {
        sendJson(response, 400, { error: "Neplatný rozsah historie (nejvýše jeden rok)." });
        return;
      }
      bounds = { from, to };
      days = Math.ceil((to - from) / 86_400_000);
    }
    const data = healthStore.history(key, days, Date.now(), bounds);
    if (!data) {
      sendJson(response, 400, { error: "Neplatný klíč uzlu." });
      return;
    }
    sendJson(response, 200, { key, ...data });
    return;
  }

  const terrainMatch = /^\/api\/terrain\/(\d{1,2})\/(\d+)\/(\d+)\.png$/.exec(url.pathname);
  if (terrainMatch) {
    if (request.method !== "GET" && request.method !== "HEAD") {
      methodNotAllowed(response, "GET");
      return;
    }
    const zoom = Number(terrainMatch[1]);
    const x = Number(terrainMatch[2]);
    const y = Number(terrainMatch[3]);
    const maxIndex = zoom >= 0 && zoom <= 14 ? 2 ** zoom - 1 : -1;
    if (maxIndex < 0 || x > maxIndex || y > maxIndex) {
      response.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" }).end("Invalid tile");
      return;
    }
    const cached = terrainCacheGet(`${zoom}/${x}/${y}`);
    if (!cached) {
      const rate = checkTerrainRate(clientIp(request));
      if (!rate.ok) {
        response.writeHead(429, {
          "Content-Type": "text/plain; charset=utf-8",
          "Retry-After": String(rate.retryAfter),
        }).end("Too Many Requests");
        return;
      }
    }
    try {
      const tile = await fetchTerrainTile(zoom, x, y);
      response.writeHead(200, {
        "Content-Type": tile.contentType,
        "Content-Length": tile.body.length,
        "Cache-Control": "public, max-age=604800, immutable",
      });
      response.end(request.method === "HEAD" ? undefined : tile.body);
    } catch (error) {
      const status = error?.status === 404 ? 404 : 502;
      response.writeHead(status, { "Content-Type": "text/plain; charset=utf-8" });
      response.end(status === 404 ? "Tile not found" : "Terrain unavailable");
    }
    return;
  }

  if (url.pathname === "/api/elevation") {
    if (request.method !== "GET" && request.method !== "HEAD") {
      methodNotAllowed(response, "GET");
      return;
    }
    if (!enforceReadRate(request, response, checkElevation)) return;
    const lats = (url.searchParams.get("latitude") || "").split(",").filter((value) => value.trim() !== "");
    const lons = (url.searchParams.get("longitude") || "").split(",").filter((value) => value.trim() !== "");
    if (!lats.length || lats.length !== lons.length || lats.length > elevationMaxPoints) {
      response.writeHead(400, { "Content-Type": "application/json; charset=utf-8" });
      response.end(JSON.stringify({ error: "Neplatný seznam souřadnic." }));
      return;
    }
    const points = lats.map((lat, index) => ({ lat: Number(lat), lon: Number(lons[index]) }));
    if (points.some((point) => !Number.isFinite(point.lat) || !Number.isFinite(point.lon))) {
      response.writeHead(400, { "Content-Type": "application/json; charset=utf-8" });
      response.end(JSON.stringify({ error: "Neplatný seznam souřadnic." }));
      return;
    }
    const controller = new AbortController();
    let clientDisconnected = false;
    const disconnect = () => {
      if (!response.writableEnded) {
        clientDisconnected = true;
        controller.abort();
      }
    };
    response.once("close", disconnect);
    const timeout = setTimeout(() => controller.abort(), elevationTimeoutMs);
    timeout.unref();
    try {
      const elevations = await queueElevation(() => resolveElevations(points, controller.signal));
      if (clientDisconnected || response.destroyed) return;
      response.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
      response.end(JSON.stringify({ elevation: elevations }));
    } catch {
      if (clientDisconnected || response.destroyed) return;
      response.writeHead(502, { "Content-Type": "application/json; charset=utf-8" });
      response.end(JSON.stringify({ error: "Výšky se nepodařilo načíst." }));
    } finally {
      clearTimeout(timeout);
      response.off("close", disconnect);
    }
    return;
  }

  if (url.pathname.startsWith("/api/")) {
    const allowed = allowedApiPaths.some((path) => url.pathname === path);
    if (!allowed) {
      response.writeHead(404).end("Unknown API endpoint");
      return;
    }

    const isNodes = url.pathname === "/api/nodes";
    if (isNodes && !enforceReadRate(request, response, checkNodes)) return;
    if (LIVE_READ_PATHS.has(url.pathname)) {
      if (request.method !== "GET" && request.method !== "HEAD") {
        securityEvents?.record({
          category: "method-probe",
          ip: clientIp(request),
          method: request.method,
          path: url.pathname,
          origin: String(request.headers.origin || ""),
        });
        methodNotAllowed(response, "GET");
        return;
      }
      // resolve-hops je běžně vytížený klientem dávkami po 80 prefixech;
      // má vlastní štědřejší limit a jeho 429 nejsou bezpečnostní událost.
      const isResolve = url.pathname === "/api/resolve-hops";
      const limiter = isResolve ? checkResolveHops : checkLiveRead;
      const rate = limiter(clientIp(request));
      if (!rate.ok) {
        if (!isResolve) {
          securityEvents?.record({ category: "rate-limit", ip: clientIp(request), method: request.method, path: url.pathname });
        }
        sendJson(response, 429, { error: rate.message || "Příliš mnoho požadavků, zkuste to později." }, { "Retry-After": String(rate.retryAfter) });
        return;
      }
    }

    const controller = new AbortController();
    const isStatsPath = url.pathname === "/api/stats" && !url.search;
    let clientDisconnected = false;
    let timedOut = false;
    const timeout = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, isStatsPath ? statsTimeoutMs : upstreamTimeoutMs);
    timeout.unref();
    const disconnect = () => {
      if (!response.writableEnded) {
        clientDisconnected = true;
        controller.abort();
      }
    };
    response.once("close", disconnect);

    const isResolve = url.pathname === "/api/resolve-hops";
    const isStats = isStatsPath;
    const cacheKey = `${url.pathname}${url.search}`;
    if (isNodes && nodesCache && nodesCacheFresh()) {
      const sourceAt = Number(nodesCache.at || 0);
      const stale = Date.now() - sourceAt > nodesSoftTtlMs;
      clearTimeout(timeout);
      if (nodesPayloadCache.body
        && nodesPayloadCache.sourceAt === sourceAt
        && nodesPayloadCache.stale === stale
        && Date.now() - nodesPayloadCache.at < 5_000) {
        response.writeHead(200, {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "no-store",
          ...(stale ? { "X-Data-Stale": "1" } : {}),
        });
        response.end(nodesPayloadCache.body);
      } else {
        const startedAt = performance.now();
        const source = JSON.parse(nodesCache.body);
        const parsedAt = performance.now();
        const payload = buildNodesPayload(source);
        const builtAt = performance.now();
        const body = JSON.stringify(payload);
        const serializedAt = performance.now();
        if (serializedAt - startedAt >= 250) {
          console.warn(`Slow nodes cache rebuild: total=${Math.round(serializedAt - startedAt)} ms, parse=${Math.round(parsedAt - startedAt)} ms, build=${Math.round(builtAt - parsedAt)} ms, stringify=${Math.round(serializedAt - builtAt)} ms, stale=${stale}`);
        }
        nodesPayloadCache = { at: Date.now(), sourceAt, stale, body };
        response.writeHead(200, {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "no-store",
          ...(stale ? { "X-Data-Stale": "1" } : {}),
        });
        response.end(body);
      }
      if (stale) void collectNodeMetrics();
      return;
    }
    if (isStats && statsCache && statsCacheFresh()) {
      const stale = Date.now() - Number(statsCache.at || 0) > statsSoftTtlMs;
      clearTimeout(timeout);
      sendStatsCache(response, stale);
      if (stale) void refreshStatsCache();
      return;
    }
    try {
      if (isResolve) {
        const startedAt = performance.now();
        const now = Date.now();
        const requested = [...new Set(String(url.searchParams.get("hops") || "")
          .toUpperCase()
          .split(",")
          .map((hop) => hop.trim())
          .filter(Boolean))].slice(0, 200);
        if (requested.length) {
          const merged = {};
          const missing = [];
          for (const hop of requested) {
            const cached = hopCache.get(hop);
            if (cached && now - cached.at < HOP_CACHE_TTL_MS) merged[hop] = cached.entry;
            else missing.push(hop);
          }
          if (!missing.length) {
            recordResolveDiagnostics({ requested: requested.length, missing: 0, totalMs: performance.now() - startedAt });
            clearTimeout(timeout);
            response.writeHead(200, {
              "Content-Type": "application/json; charset=utf-8",
              "Cache-Control": "no-store",
            });
            response.end(JSON.stringify({ resolved: merged }));
            return;
          }
          const chunkSize = 20;
          const chunks = [];
          for (let index = 0; index < missing.length; index += chunkSize) {
            chunks.push(missing.slice(index, index + chunkSize));
          }
          const jobs = chunks.map((chunk) => fetchResolveShared(
            `prefixes:${chunk.join(",")}`,
            `${upstream}/api/resolve-hops?hops=${encodeURIComponent(chunk.join(","))}`,
          ));
          const results = await Promise.allSettled(jobs.map(({ pending }) => pending));
          recordResolveDiagnostics({
            requested: requested.length, missing: missing.length, jobs, results,
            totalMs: performance.now() - startedAt,
          });
          if (clientDisconnected || response.destroyed) return;
          let okCount = 0;
          let lastStatus = 502;
          let lastContentType = "application/json";
          let lastBody = null;
          for (const result of results) {
            if (result.status !== "fulfilled") continue;
            const shared = result.value;
            if (!shared.ok) {
              lastStatus = shared.status;
              lastContentType = shared.contentType || "application/json";
              lastBody = shared.body;
              continue;
            }
            okCount += 1;
            let data = null;
            try {
              data = JSON.parse(shared.body.toString("utf8"));
            } catch {}
            const resolved = data?.resolved && typeof data.resolved === "object" ? data.resolved : {};
            const normalized = {};
            for (const [prefix, entry] of Object.entries(resolved)) normalized[prefix.toUpperCase()] = entry;
            storeHops(normalized, Date.now());
            for (const hop of requested) {
              if (!merged[hop] && normalized[hop]) merged[hop] = normalized[hop];
            }
          }
          if (okCount) {
            const body = Buffer.from(JSON.stringify({ resolved: merged }));
            resolveCacheSet(cacheKey, body, "application/json; charset=utf-8");
            const complete = requested.every((hop) => merged[hop]);
            response.writeHead(200, {
              "Content-Type": "application/json; charset=utf-8",
              "Cache-Control": "no-store",
              ...(complete ? {} : { "X-Data-Partial": "1" }),
            });
            response.end(body);
            return;
          }
          const stale = resolveCacheGet(cacheKey);
          if (stale) {
            response.writeHead(200, {
              "Content-Type": stale.contentType || "application/json; charset=utf-8",
              "Cache-Control": "no-store",
              "X-Data-Stale": "1",
            });
            response.end(stale.body);
            return;
          }
          if (Object.keys(merged).length) {
            response.writeHead(200, {
              "Content-Type": "application/json; charset=utf-8",
              "Cache-Control": "no-store",
              "X-Data-Stale": "1",
            });
            response.end(JSON.stringify({ resolved: merged }));
            return;
          }
          response.writeHead(lastStatus, {
            "Content-Type": lastContentType,
            "Cache-Control": "no-store",
          });
          response.end(lastBody || JSON.stringify({ error: "Resolver je nedostupný." }));
          return;
        }
      }
      const upstreamResponse = await fetch(`${upstream}${url.pathname}${url.search}`, {
        headers: { Accept: "application/json" },
        signal: controller.signal,
      });
      if (isNodes && upstreamResponse.ok) {
        const data = await upstreamResponse.json();
        storeNodesCache(data);
        sendJson(response, upstreamResponse.status, buildNodesPayload(data));
        return;
      }
      const body = Buffer.from(await upstreamResponse.arrayBuffer());
      if (upstreamResponse.ok && isStats) {
        storeStatsCache(body, upstreamResponse.headers.get("content-type"));
      }
      if (upstreamResponse.ok && isResolve) {
        resolveCacheSet(cacheKey, body, upstreamResponse.headers.get("content-type"));
      }
      if (!upstreamResponse.ok && isNodes && nodesCacheFresh()) {
        sendJson(response, 200, buildNodesPayload(JSON.parse(nodesCache.body)), { "X-Data-Stale": "1" });
        return;
      }
      if (!upstreamResponse.ok && isStats && statsCacheFresh()) {
        sendStatsCache(response, true);
        return;
      }
      if (!upstreamResponse.ok && isStats && sendStatsFallback(response)) {
        return;
      }
      if (!upstreamResponse.ok && isResolve) {
        const cached = resolveCacheGet(cacheKey);
        if (cached) {
          response.writeHead(200, {
            "Content-Type": cached.contentType || "application/json; charset=utf-8",
            "Cache-Control": "no-store",
            "X-Data-Stale": "1",
          });
          response.end(cached.body);
          return;
        }
      }
      response.writeHead(upstreamResponse.status, {
        "Content-Type": upstreamResponse.headers.get("content-type") || "application/json",
        "Cache-Control": "no-store",
      });
      response.end(body);
    } catch {
      if (clientDisconnected || response.destroyed) return;
      if (isNodes && nodesCacheFresh()) {
        sendJson(response, 200, buildNodesPayload(JSON.parse(nodesCache.body)), { "X-Data-Stale": "1" });
        return;
      }
      if (isStats && statsCacheFresh()) {
        sendStatsCache(response, true);
        return;
      }
      if (isStats && sendStatsFallback(response)) {
        return;
      }
      if (isResolve) {
        const cached = resolveCacheGet(cacheKey);
        if (cached) {
          response.writeHead(200, {
            "Content-Type": cached.contentType || "application/json; charset=utf-8",
            "Cache-Control": "no-store",
            "X-Data-Stale": "1",
          });
          response.end(cached.body);
          return;
        }
      }
      response.writeHead(timedOut ? 504 : 502, { "Content-Type": "application/json" });
      response.end(JSON.stringify({
        error: timedOut ? "Analyzer API timed out" : "Analyzer API is unavailable",
      }));
    } finally {
      clearTimeout(timeout);
      response.off("close", disconnect);
    }
    return;
  }

  const changelogPath = sitePath("/changelog");
  const changelogPaths = new Set(["/changelog", "/changelog/", changelogPath, `${changelogPath}/`]);
  if (changelogPaths.has(decodedPathname)) {
    const changelogFile = join(dist, "changelog.html");
    if (!existsSync(changelogFile)) {
      response.writeHead(503, { "Content-Type": "text/plain; charset=utf-8" });
      response.end("Changelog není k dispozici");
      return;
    }
    sendFile(response, changelogFile);
    return;
  }

  const relativePath = normalize(decodedPathname).replace(/^(\.\.(\/|\\|$))+/, "");
  let filePath = join(dist, relativePath === "/" ? "index.html" : relativePath);
  if (!filePath.startsWith(dist)) {
    response.writeHead(403).end("Forbidden");
    return;
  }
  if (!existsSync(filePath) || statSync(filePath).isDirectory()) filePath = join(dist, "index.html");
  if (!existsSync(filePath)) {
    response.writeHead(503).end("Run npm run build first");
    return;
  }
  sendFile(response, filePath);
}

  async function timedHandleRequest(request, response) {
    const startedAt = Date.now();
    const path = String(request.url || "").split("?")[0];
    response.once("finish", () => {
      const duration = Date.now() - startedAt;
      if (duration >= 1_000 && !path.endsWith("/events/packets")) {
        console.warn(`Slow HTTP ${request.method || "?"} ${path} ${duration} ms`);
      }
    });
    return handleRequest(request, response);
  }

  return timedHandleRequest;
}
