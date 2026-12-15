import { methodNotAllowed } from "./http-utils.mjs";

export function createTerrainHandler(runtime, enforceReadRate) {
  const {
    checkElevation, checkTerrainRate, clientIp, elevationMaxPoints, elevationTimeoutMs,
    fetchTerrainTile, queueElevation, resolveElevations, terrainCacheGet,
  } = runtime;

  return async function handleTerrain(request, response, url, terrainMatch) {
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
  };
}
