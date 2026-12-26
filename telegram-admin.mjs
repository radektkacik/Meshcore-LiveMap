import { createHmac } from "node:crypto";
import { methodNotAllowed, safeEqualText } from "./http-utils.mjs";
import { createTelegramNotifier } from "./notify.mjs";

export function createTelegramAdmin({
  clientIp, nodeInfoStore, photoNodeNames, photoStore, publicBaseUrl,
  readBody, recordSecurityEvent, sendJson,
}) {
  const telegramChatId = process.env.TELEGRAM_CHAT_ID || "";
  const telegramNotifier = createTelegramNotifier({
    apiBase: process.env.TELEGRAM_API_BASE || "https://api.telegram.org",
    chatId: telegramChatId,
    timeoutMs: Math.max(1000, Number(process.env.TELEGRAM_TIMEOUT_MS || 5000)),
    token: process.env.TELEGRAM_BOT_TOKEN || "",
  });
  const telegramInteractive = process.env.TELEGRAM_INTERACTIVE === "1";
  const telegramWebhookSecret = process.env.TELEGRAM_WEBHOOK_SECRET || "";
  const telegramInteractiveEnabled = telegramInteractive && Boolean(telegramWebhookSecret) && telegramNotifier.enabled;
  const telegramAllowedUserIds = new Set(String(process.env.TELEGRAM_ADMIN_USER_IDS || "")
    .split(",").map((value) => value.trim()).filter(Boolean));
  const telegramNotifyPhotos = process.env.TELEGRAM_NOTIFY_PHOTOS !== "0";
  const telegramNotifyReports = process.env.TELEGRAM_NOTIFY_REPORTS !== "0";
  const telegramNotifyFeedback = process.env.TELEGRAM_NOTIFY_FEEDBACK === "1";
  const telegramNotifyNodeInfo = process.env.TELEGRAM_NOTIFY_NODE_INFO !== "0";
  const telegramNotifyComments = process.env.TELEGRAM_NOTIFY_COMMENTS !== "0";
  const telegramNotifyWatched = process.env.TELEGRAM_NOTIFY_WATCHED !== "0";
  const telegramAdminLink = process.env.TELEGRAM_ADMIN_LINK === "1";
  const telegramSilent = process.env.TELEGRAM_SILENT === "1";
  if (telegramNotifier.enabled) {
    console.log("Telegram admin notifications enabled");
  }
  if (telegramInteractive && !telegramWebhookSecret) {
    console.warn("Telegram interactive approvals disabled: set TELEGRAM_WEBHOOK_SECRET");
  } else if (telegramInteractive && !telegramNotifier.enabled) {
    console.warn("Telegram interactive approvals disabled: bot token or chat id missing");
  }

  function telegramCallbackData(action, value) {
    if (!telegramInteractiveEnabled) return "";
    const raw = `${action}:${value}`;
    const signature = createHmac("sha256", telegramWebhookSecret).update(raw).digest("base64url").slice(0, 12);
    return `${raw}.${signature}`;
  }

  function parseTelegramCallbackData(value) {
    const text = String(value || "");
    const separator = text.lastIndexOf(".");
    if (separator <= 0) return null;
    const raw = text.slice(0, separator);
    const signature = text.slice(separator + 1);
    if (signature.length !== 12) return null;
    const expected = createHmac("sha256", telegramWebhookSecret).update(raw).digest("base64url").slice(0, 12);
    if (!safeEqualText(signature, expected)) return null;
    const colon = raw.indexOf(":");
    if (colon <= 0 || colon === raw.length - 1) return null;
    return { action: raw.slice(0, colon), value: raw.slice(colon + 1) };
  }

  function encodeTelegramNodeKey(value) {
    const key = String(value || "").toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(key)) return "";
    return Buffer.from(key, "hex").toString("base64url");
  }

  function decodeTelegramNodeKey(value) {
    try {
      const key = Buffer.from(String(value || ""), "base64url").toString("hex").toLowerCase();
      return /^[0-9a-f]{64}$/.test(key) ? key : "";
    } catch {
      return "";
    }
  }

  function telegramInlineKeyboard(rows) {
    if (!telegramInteractiveEnabled) return null;
    const keyboard = rows.filter((row) => Array.isArray(row) && row.length);
    return keyboard.length ? { inline_keyboard: keyboard } : null;
  }

  function photoTelegramKeyboard(photo) {
    if (!photo?.id) return null;
    return telegramInlineKeyboard([[
      { callback_data: telegramCallbackData("pa", photo.id), text: "✅ Schválit" },
      { callback_data: telegramCallbackData("dp", photo.id), text: "🗑 Smazat" },
    ]]);
  }

  function reportTelegramKeyboard(reportId, photoId) {
    if (!reportId || !photoId) return null;
    return telegramInlineKeyboard([[
      { callback_data: telegramCallbackData("dp", photoId), text: "🗑 Smazat fotku" },
      { callback_data: telegramCallbackData("rr", reportId), text: "✖ Zamítnout žádost" },
    ]]);
  }

  function nodeInfoTelegramKeyboard(nodeKey) {
    const encoded = encodeTelegramNodeKey(nodeKey);
    if (!encoded) return null;
    return telegramInlineKeyboard([[
      { callback_data: telegramCallbackData("na", encoded), text: "✅ Schválit změnu" },
      { callback_data: telegramCallbackData("nr", encoded), text: "✖ Zamítnout" },
    ]]);
  }

  function notifyTelegram(text, { replyMarkup = null } = {}) {
    if (!telegramNotifier.enabled) return Promise.resolve(false);
    return telegramNotifier.send(text, { replyMarkup, silent: telegramSilent }).catch((error) => {
      console.error(`Telegram notification failed: ${error.message}`);
      return false;
    });
  }

  function telegramAdminUrl(path) {
    if (!telegramAdminLink) return null;
    if (path.startsWith("/api/feedback")) return `${publicBaseUrl}/admin/feedback`;
    if (path.startsWith("/api/node-info")) return `${publicBaseUrl}/admin/node-info`;
    if (path.startsWith("/admin/")) return `${publicBaseUrl}${path}`;
    if (path.endsWith("/reports")) return `${publicBaseUrl}/admin/photos?status=reports`;
    if (path.endsWith("/approved")) return `${publicBaseUrl}/admin/photos?status=approved`;
    return `${publicBaseUrl}/admin/photos`;
  }

  const photoNotificationBatches = new Map();

  function notifyNewPhotos(photos) {
    if (!telegramNotifier.enabled || !telegramNotifyPhotos || !photos?.length) return;
    const photosToNotify = photos.slice(0, 5);
    const first = photosToNotify[0];
    const name = photoNodeNames().get(first.nodeKey) || first.nodeKey.slice(0, 8);
    const stats = photoStore.stats();
    const published = photosToNotify.every((photo) => photo.status === "approved");
    const lines = [
      photosToNotify.length === 1
        ? (published ? "📷 Nová fotka byla zveřejněna" : "📷 Nová fotka čeká na schválení")
        : (published ? "📷 Nové fotky byly zveřejněny" : "📷 Nové fotky čekají na schválení"),
      `Nod: ${name}`,
    ];
    if (photosToNotify.length > 1) lines.push(`Počet: ${photosToNotify.length}`);
    if (first.caption) lines.push(`Popis: ${first.caption}`);
    const author = photosToNotify.find((photo) => photo.author)?.author;
    if (author) lines.push(`Autor: ${author}`);
    if (published) lines.push("Fotky můžeš zkontrolovat a případně smazat v administraci.");
    else lines.push(`Čeká na schválení: ${stats.pending}`);
    const url = telegramAdminUrl(published ? "/api/photos/approved" : "/api/photos/view");
    if (url) lines.push(url);
    const replyMarkup = !published && photosToNotify.length === 1 ? photoTelegramKeyboard(first) : null;
    notifyTelegram(lines.join("\n"), { replyMarkup });
  }

  function notifyNewPhoto(photo) {
    notifyNewPhotos([photo]);
  }

  function flushPhotoNotificationBatch(batchId) {
    const batch = photoNotificationBatches.get(batchId);
    if (!batch) return;
    clearTimeout(batch.timer);
    photoNotificationBatches.delete(batchId);
    notifyNewPhotos(batch.photos);
  }

  function queueNewPhotoNotification(photo, batchId, batchSize) {
    if (!telegramNotifier.enabled || !telegramNotifyPhotos) return;
    if (!batchId || batchSize <= 1 || photoNotificationBatches.size >= 100) {
      notifyNewPhoto(photo);
      return;
    }
    let batch = photoNotificationBatches.get(batchId);
    if (!batch) {
      batch = { photos: [], size: Math.min(5, batchSize), timer: null };
      photoNotificationBatches.set(batchId, batch);
    }
    batch.photos.push(photo);
    if (batch.photos.length >= batch.size) {
      flushPhotoNotificationBatch(batchId);
      return;
    }
    clearTimeout(batch.timer);
    batch.timer = setTimeout(() => flushPhotoNotificationBatch(batchId), 3_000);
    batch.timer.unref?.();
  }

  const PHOTO_REPORT_REASONS = {
    inappropriate: "Nevhodný obsah",
    other: "Jiné",
    owner: "Moje fotka",
    privacy: "Soukromí",
  };

  function notifyNewReport({ contact, message, photo, reason, reportId }) {
    if (!telegramNotifier.enabled || !telegramNotifyReports || !photo) return;
    const name = photoNodeNames().get(photo.nodeKey) || photo.nodeKey.slice(0, 8);
    const lines = [
      "🚩 Žádost o smazání fotky",
      `Nod: ${name}`,
      `Důvod: ${PHOTO_REPORT_REASONS[reason] || reason}`,
    ];
    if (message) lines.push(`Zpráva: ${message}`);
    if (contact) lines.push(`Kontakt: ${contact}`);
    lines.push(`Otevřené žádosti: ${photoStore.openReportCount()}`);
    const url = telegramAdminUrl("/api/photos/reports");
    if (url) lines.push(url);
    notifyTelegram(lines.join("\n"), { replyMarkup: reportTelegramKeyboard(reportId, photo.id) });
  }

  function notifyNodeInfo(info, status = "published") {
    if (!telegramNotifier.enabled || !telegramNotifyNodeInfo || !info) return;
    const name = photoNodeNames().get(info.nodeKey) || info.nodeKey.slice(0, 8);
    const text = String(info.text || "");
    const preview = text.length > 320 ? `${text.slice(0, 320)}…` : text;
    const lines = [
      status === "pending"
        ? "📝 Změna uživatelského info čeká na schválení"
        : "📝 Uživatelské info nodu bylo zveřejněno",
      `Nod: ${name}`,
    ];
    if (info.author) lines.push(`Autor: ${info.author}`);
    lines.push(preview);
    const url = telegramAdminUrl("/api/node-info");
    if (url) lines.push(url);
    const replyMarkup = status === "pending" ? nodeInfoTelegramKeyboard(info.nodeKey) : null;
    notifyTelegram(lines.join("\n"), { replyMarkup });
  }

  function notifyNewComment({ author, nodeKey, photoId, text }) {
    if (!telegramNotifier.enabled || !telegramNotifyComments) return;
    const name = photoNodeNames().get(nodeKey) || nodeKey.slice(0, 8);
    const lines = [
      photoId ? "💬 Nový komentář k fotce" : "💬 Nový komentář k nodu",
      photoId ? `Fotka: ${photoId}${name ? ` · ${name}` : ""}` : `Nod: ${name}`,
    ];
    if (author) lines.push(`Autor: ${author}`);
    lines.push(text.length > 500 ? `${text.slice(0, 500)}…` : text);
    const url = telegramAdminUrl("/admin/comments");
    if (url) lines.push(url);
    notifyTelegram(lines.join("\n"));
  }

  function notifyNewFeedback({ category, isPublic, message, name }) {
    if (!telegramNotifier.enabled || !telegramNotifyFeedback) return;
    const categoryLabel = { bug: "Chyba", idea: "Návrh", other: "Vzkaz" }[category] || category;
    const lines = [
      "💬 Nová zpráva v knize návštěv",
      `Typ: ${categoryLabel}`,
      `Zveřejněná: ${isPublic ? "ano" : "ne"}`,
    ];
    if (name) lines.push(`Jméno: ${name}`);
    lines.push(`Zpráva: ${message}`);
    const url = telegramAdminUrl("/api/feedback/view");
    if (url) lines.push(url);
    notifyTelegram(lines.join("\n"));
  }

  function telegramCallbackAllowed(callback) {
    const chatId = String(callback?.message?.chat?.id || "");
    if (!telegramChatId || !safeEqualText(chatId, telegramChatId)) return false;
    const fromId = String(callback?.from?.id || "");
    if (telegramAllowedUserIds.size) return telegramAllowedUserIds.has(fromId);
    return safeEqualText(fromId, telegramChatId);
  }

  async function updateTelegramCallbackMessage(callback, message, ok) {
    const chatId = callback?.message?.chat?.id;
    const messageId = callback?.message?.message_id;
    if (!chatId || !messageId) return;
    const original = String(callback.message.text || "").trim();
    const base = original.replace(/\n\n(?:✅|⚠️) [^\n]*$/, "").trimEnd();
    const result = `${base ? `${base}\n\n` : ""}${ok ? "✅" : "⚠️"} ${message}`;
    const edited = await telegramNotifier.editMessageText(chatId, messageId, result, {
      replyMarkup: { inline_keyboard: [] },
    });
    if (!edited) await telegramNotifier.send(result);
  }

  async function processTelegramCallback(callback) {
    const callbackId = callback?.id;
    if (!callbackId) return;
    if (!telegramCallbackAllowed(callback)) {
      await telegramNotifier.answerCallbackQuery(callbackId, {
        showAlert: true,
        text: "Nemáš oprávnění k této akci.",
      });
      return;
    }
    const parsed = parseTelegramCallbackData(callback.data);
    if (!parsed) {
      await telegramNotifier.answerCallbackQuery(callbackId, {
        showAlert: true,
        text: "Neplatná nebo expirovaná akce.",
      });
      return;
    }

    let ok = false;
    let message = "Akce není dostupná.";
    if (parsed.action === "pa") {
      ok = photoStore.setStatus(parsed.value, "approved");
      message = ok ? "Fotka byla schválena." : "Fotku už nelze schválit.";
    } else if (parsed.action === "dp") {
      ok = photoStore.remove(parsed.value);
      if (ok) photoStore.resolvePhotoReports(parsed.value);
      message = ok ? "Fotka byla smazána." : "Fotka už není dostupná.";
    } else if (parsed.action === "rr") {
      ok = photoStore.resolveReport(parsed.value);
      message = ok ? "Žádost byla zamítnuta, fotka zůstala." : "Žádost už není otevřená.";
    } else if (parsed.action === "na" || parsed.action === "nr") {
      const nodeKey = decodeTelegramNodeKey(parsed.value);
      if (nodeKey) {
        if (parsed.action === "na") {
          ok = Boolean(nodeInfoStore.approve(nodeKey));
          message = ok ? "Změna uživatelského info byla schválena." : "Změna už není dostupná.";
        } else {
          ok = nodeInfoStore.reject(nodeKey);
          message = ok ? "Změna uživatelského info byla zamítnuta." : "Změna už není dostupná.";
        }
      }
    }

    await telegramNotifier.answerCallbackQuery(callbackId, { text: message });
    await updateTelegramCallbackMessage(callback, message, ok);
  }

  async function handleTelegramWebhook(request, response) {
    if (!telegramInteractiveEnabled) {
      response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" }).end("Not Found");
      return;
    }
    if (request.method !== "POST") {
      methodNotAllowed(response, "POST");
      return;
    }
    const providedSecret = request.headers["x-telegram-bot-api-secret-token"];
    if (typeof providedSecret !== "string" || !safeEqualText(providedSecret, telegramWebhookSecret)) {
      recordSecurityEvent({
        category: "telegram-webhook-401",
        ip: clientIp(request),
        method: request.method,
        path: "/api/telegram/webhook",
        origin: String(request.headers.origin || ""),
      });
      response.writeHead(401, { "Content-Type": "text/plain; charset=utf-8" }).end("Unauthorized");
      return;
    }
    let update;
    try {
      update = JSON.parse(await readBody(request, 65_536));
    } catch {
      response.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" }).end("Bad Request");
      return;
    }
    sendJson(response, 200, { ok: true });
    if (!update?.callback_query) return;
    void processTelegramCallback(update.callback_query).catch((error) => {
      console.error(`Telegram callback failed: ${error.message}`);
    });
  }

  function registerWebhook() {
    if (telegramInteractiveEnabled) {
      const webhookUrl = `${publicBaseUrl}/api/telegram/webhook`;
      void telegramNotifier.setWebhook(webhookUrl, { secretToken: telegramWebhookSecret }).then((ok) => {
        if (ok) console.log("Telegram interactive approvals enabled");
        else console.warn(`Telegram webhook registration failed: ${webhookUrl}`);
      }).catch((error) => {
        console.error(`Telegram webhook registration failed: ${error.message}`);
      });
    }
  }

  return {
    enabled: telegramNotifier.enabled,
    interactive: telegramInteractiveEnabled,
    watched: telegramNotifier.enabled && telegramNotifyWatched,
    handleTelegramWebhook, notifyTelegram, notifyNewComment, notifyNewFeedback,
    notifyNewReport, notifyNodeInfo, queueNewPhotoNotification, registerWebhook,
  };
}
