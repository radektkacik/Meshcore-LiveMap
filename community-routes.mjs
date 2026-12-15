import { hashIp, methodNotAllowed, safeEqualText } from "./http-utils.mjs";

export function createCommunityRoutes(runtime) {
  const {
    adminBasePath, adminSessionValid, checkComment, checkFeedback, clientIp, commentDailyLimit,
    commentMaxRows, commentStore, feedbackDailyLimit, feedbackMaxRows, feedbackStore,
    feedbackToken, notifyNewComment, notifyNewFeedback, readAdminForm, readBody,
    renderFeedbackPage, sendJson, startOfUtcDay, visitStore,
  } = runtime;

  async function handleFeedback(request, response, url) {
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

  return {
    async "/api/visit-stats"(request, response, url) {
      const days = Math.min(Math.max(1, Number(url.searchParams.get("days")) || 14), 365);
      response.writeHead(200, {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
      });
      response.end(JSON.stringify(visitStore.report(Date.now(), days)));
      return;
    },

    async "/api/comments/count"(request, response, url) {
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
    },

    async "/api/comments"(request, response, url) {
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
    },

    async "/api/feedback/public"(request, response, url) {
      if (request.method !== "GET" && request.method !== "HEAD") {
        methodNotAllowed(response, "GET");
        return;
      }
      const entries = feedbackStore.listPublic(50);
      response.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
      response.end(JSON.stringify({ count: entries.length, entries }));
      return;
    },

    "/api/feedback": handleFeedback,
    "/api/feedback/view": handleFeedback,
    "/api/feedback/moderate": handleFeedback,
  };
}
