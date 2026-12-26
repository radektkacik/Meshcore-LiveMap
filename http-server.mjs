import { existsSync, statSync } from "node:fs";
import { join, normalize } from "node:path";
import { methodNotAllowed } from "./http-utils.mjs";
import { requiresTurnstile } from "./turnstile.mjs";
import { createAdminHandler } from "./admin-handler.mjs";
import { createNodeRoutes } from "./node-routes.mjs";
import { createPacketRoutes } from "./packet-routes.mjs";
import { createCommunityRoutes } from "./community-routes.mjs";
import { createWatchAlertRoutes } from "./watch-alert-routes.mjs";
import { createPhotoHandler } from "./photo-handler.mjs";
import { createTerrainHandler } from "./terrain-handler.mjs";
import { createUpstreamHandler } from "./upstream-handler.mjs";

export function createHttpRequestHandler(runtime) {
  const {
    allowedApiPaths, broadcastStatus, checkLiveRead, checkNodes, checkResolveHops, clientIp,
    currentBuild, dist, getNodesCache, getStatsCache, handleTelegramWebhook, healthPayload,
    maxPacketStreams, maxPacketStreamsPerIp, packetStreams, publicBasePath, recentPackets,
    requestBase, securityEvents, securityHeaders, writeAllowedHosts, writeAllowedOrigins,
    sendFile, sendJson, sendStreamEvent, sitePath, turnstile, visitStore,
  } = runtime;
  const handleAdminRequest = createAdminHandler(runtime);

  function enforceReadRate(request, response, limiter = checkLiveRead) {
    const rate = limiter(clientIp(request));
    if (rate.ok) return true;
    sendJson(response, 429, {
      error: rate.message || "Příliš mnoho požadavků, zkuste to později.",
    }, { "Retry-After": String(rate.retryAfter) });
    return false;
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
    "/api/network-overview",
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

  const routes = new Map(Object.entries({
    ...createNodeRoutes(runtime, enforceReadRate),
    ...createPacketRoutes(runtime, enforceReadRate),
    ...createCommunityRoutes(runtime),
    ...createWatchAlertRoutes(runtime),
  }));
  const handlePhotos = createPhotoHandler(runtime, enforceReadRate);
  const handleTerrain = createTerrainHandler(runtime, enforceReadRate);
  const handleUpstream = createUpstreamHandler(runtime);

  async function handleRequest(request, response) {
    const startedAt = performance.now();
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

    const route = routes.get(url.pathname);
    if (route) return route(request, response, url);
    if (url.pathname === "/api/photos" || url.pathname.startsWith("/api/photos/")) {
      return handlePhotos(request, response, url);
    }
    const terrainMatch = /^\/api\/terrain\/(\d{1,2})\/(\d+)\/(\d+)\.png$/.exec(url.pathname);
    if (terrainMatch || url.pathname === "/api/elevation") {
      return handleTerrain(request, response, url, terrainMatch);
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

      return handleUpstream(request, response, url, { isNodes, nodesCache, statsCache, startedAt });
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
