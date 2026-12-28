import { hashIp, methodNotAllowed } from "./http-utils.mjs";

export function createNodeRoutes(runtime, enforceReadRate) {
  const {
    cachedNodeByKey, checkNodeDetail, checkNodeHealth, checkNodeHistory, checkNodeInfo,
    clientIp, fetchNodeDetail, getUsefulnessChanges, healthStore, metricsStore, nodeInfoStore,
    notifyNodeInfo, packetStore, getNeighbors, readBody, sendJson,
  } = runtime;

  return {
    async "/api/node-relay"(request, response, url) {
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
    },

    async "/api/node-info"(request, response, url) {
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
    },

    async "/api/node-info/delete-request"(request, response) {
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
      const message = String(payload?.message || "").trim();
      if (message.length < 5 || message.length > 500) {
        sendJson(response, 400, { error: "Napište prosím důvod žádosti (alespoň 5 znaků)." });
        return;
      }
      const requestResult = nodeInfoStore.requestDeletion(key, {
        contact: payload?.contact,
        ipHash: hashIp(ip),
        message,
      });
      if (!requestResult) {
        sendJson(response, 404, { error: "Info nodu nebylo nalezeno." });
        return;
      }
      sendJson(response, 200, { ok: true, requested: true });
    },

    async "/api/node-info/delete"(request, response, url) {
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
    },

    async "/api/node-detail"(request, response, url) {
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
    },

    async "/api/usefulness-changes"(request, response, url) {
      if (request.method !== "GET") return methodNotAllowed(response, "GET");
      if (!enforceReadRate(request, response, checkNodeHistory)) return;
      const rankings = getUsefulnessChanges();
      if (!rankings) return sendJson(response, 503, { error: "Žebříček změn zatím není k dispozici." });
      const period = url.searchParams.get("period") ?? "3d";
      if (!Object.hasOwn(rankings, period)) return sendJson(response, 400, { error: "Neplatné období." });
      return sendJson(response, 200, rankings[period]);
    },

    async "/api/node-activity"(request, response, url) {
      if (request.method !== "GET" && request.method !== "HEAD") {
        methodNotAllowed(response, "GET");
        return;
      }
      if (!enforceReadRate(request, response, checkNodeHistory)) return;
      const key = String(url.searchParams.get("key") || "").toLowerCase();
      if (!/^[0-9a-f]{64}$/.test(key)) {
        sendJson(response, 400, { error: "Neplatný klíč uzlu." });
        return;
      }
      const daysParam = Number(url.searchParams.get("days") || 7);
      const days = Number.isFinite(daysParam) ? Math.min(30, Math.max(1, Math.round(daysParam))) : 7;
      const now = Date.now();
      const since = now - days * 86_400_000;
      const activity = await (runtime.analytics ?? packetStore).nodeActivity(key, since, now);
      sendJson(response, 200, {
        key,
        days,
        since,
        until: now,
        oldest: packetStore.oldest() ?? null,
        activity,
      });
      return;
    },

    async "/api/node-history"(request, response, url) {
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
    },

    async "/api/node-neighbors"(request, response, url) {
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
    },

    async "/api/node-health"(request, response, url) {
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
    },
  };
}
