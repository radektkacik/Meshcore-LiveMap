import { methodNotAllowed } from "./http-utils.mjs";
import { normalizeNodeKey } from "./src/node-attention.js";

export const MAX_WATCHED_NODES = 500;

export function createWatchAlertRoutes(runtime) {
  const {
    adminSessionValid, readBody, sendJson, watchAlertRepeatMs,
    watchAlertsCheck, watchAlertsEnabled, watchStore,
  } = runtime;

  return {
    async "/api/watch-alerts"(request, response) {
      if (request.method === "GET" || request.method === "HEAD") {
        if (!adminSessionValid?.(request)) {
          sendJson(response, 200, { admin: false });
          return;
        }
        sendJson(response, 200, {
          admin: true,
          enabled: Boolean(watchAlertsEnabled),
          initialized: Boolean(watchStore?.initialized?.()),
          keys: watchStore?.list?.() || [],
          repeatMs: Number(watchAlertRepeatMs) || 0,
        });
        return;
      }
      if (request.method !== "POST") {
        methodNotAllowed(response, "GET, HEAD, POST");
        return;
      }
      if (!adminSessionValid?.(request)) {
        sendJson(response, 403, { error: "Hlídané nody může měnit jen správce." });
        return;
      }
      if (!watchStore) {
        sendJson(response, 503, { error: "Hlídání nodů není dostupné." });
        return;
      }
      let payload;
      try {
        payload = JSON.parse(await readBody(request, 65_536));
      } catch {
        sendJson(response, 400, { error: "Neplatný požadavek." });
        return;
      }
      if (!Array.isArray(payload?.keys)) {
        sendJson(response, 400, { error: "Chybí seznam hlídaných nodů." });
        return;
      }
      if (payload.keys.length > MAX_WATCHED_NODES) {
        sendJson(response, 400, { error: `Nejvýše ${MAX_WATCHED_NODES} hlídaných nodů.` });
        return;
      }
      const keys = [];
      const seen = new Set();
      for (const value of payload.keys) {
        const key = normalizeNodeKey(value);
        if (!key) {
          sendJson(response, 400, { error: "Neplatný klíč hlídaného nodu." });
          return;
        }
        if (seen.has(key)) continue;
        seen.add(key);
        keys.push(key);
      }
      const saved = watchStore.replace(keys, Date.now());
      void watchAlertsCheck?.();
      sendJson(response, 200, {
        admin: true,
        enabled: Boolean(watchAlertsEnabled),
        initialized: true,
        keys: saved,
        ok: true,
      });
    },
  };
}
