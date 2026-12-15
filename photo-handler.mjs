import { createHash, randomBytes } from "node:crypto";
import { createReadStream, existsSync } from "node:fs";
import { hashIp, methodNotAllowed, safeEqualText } from "./http-utils.mjs";
import { normalizeUploadedImage, PhotoError } from "./photos.mjs";

export function createPhotoHandler(runtime, enforceReadRate) {
  const {
    adminBasePath, adminSessionValid, checkComment, checkPhotoList, checkPhotoManage,
    checkPhotoReport, checkPhotoUpload, checkPhotoVote, cleanPhotoText, clientIp,
    commentDailyLimit, commentMaxRows, commentStore, decodeHeaderValue, notifyNewComment,
    notifyNewReport, photoAutoApprove, photoMaxBytes, photoMaxDimension, photoNodeNames,
    photoStore, photoToken, photoVotingEnabled, queueNewPhotoNotification, readAdminForm,
    readBody, readBodyBuffer, renderPhotoPage, sendJson, startOfUtcDay,
  } = runtime;

  function requestVoterHash(request) {
    const voter = String(request.headers["x-photo-voter"] || "").trim();
    if (!/^[A-Za-z0-9_-]{16,128}$/.test(voter)) return "";
    return createHash("sha256").update(voter).digest("hex");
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

  return async function handlePhotos(request, response, url) {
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
  };
}
