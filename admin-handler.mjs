import { fetchRepeaterPage, findRepeaterPage, validRepeaterSlug } from "./repeater-pages.mjs";
import { methodNotAllowed } from "./http-utils.mjs";

export function createAdminHandler({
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
  checkAdminLogin,
  clientIp,
  commentStore,
  createAdminSessionToken,
  feedbackStore,
  importRepeaterPhoto,
  nodeInfoStore,
  photoAutoApprove,
  photoNodeNames,
  photoStore,
  readAdminForm,
  redirectAdmin,
  renderAdminLogin,
  repeaterImportEnabled,
  repeaterPageSlug,
  repeaterSyncPlan,
  resolveImportNode,
  safeAdminNext,
  sameOriginRequest,
  securityEvents,
  trustedRepeaterSourceUrl,
}) {
  return async function handleAdminRequest(request, response, url) {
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
      if (path === "/admin/node-info/delete-request") {
        const key = form.get("key");
        const action = form.get("action");
        if (action === "approve") nodeInfoStore.approveDeletion(key);
        else if (action === "reject") nodeInfoStore.rejectDeletion(key);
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
  };
}
