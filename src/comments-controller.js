import { escapeHtml } from "../html.mjs";
import { t, tCount } from "./i18n.js";

export function createCommentsController({ elements, formatNodeDate, getJson, postJson }) {
  const countCache = new Map();
  let currentTarget = null;
  let latestRead = 0;
  let saving = false;

  function nodeComments(node, withList = false) {
    if (!/^[0-9a-f]{64}$/i.test(node.public_key || "")) return "";
    return `
      <section class="node-comments" data-node-key="${escapeHtml(node.public_key.toLowerCase())}">
        <div class="node-comments-head">
          <span>${t("comments.titleShort")} <b class="node-comments-count" title="">…</b></span>
          <button class="node-comments-open" type="button">${t("comments.open")}</button>
        </div>
        ${withList ? '<ol class="comments-list node-detail-comments-list" data-detail-comments></ol>' : ""}
      </section>
    `;
  }

  function setCommentsStatus(text, isError = false) {
    elements.commentsStatus.textContent = text;
    elements.commentsStatus.classList.toggle("error", Boolean(isError));
  }

  function renderCommentsDialog() {
    elements.commentsTitle.textContent = t("comments.dialogTitle");
    elements.commentsClose.setAttribute("aria-label", t("comments.cancel"));
    elements.commentsNameLabel.textContent = t("comments.name");
    elements.commentsName.placeholder = t("comments.namePlaceholder");
    elements.commentsTextLabel.textContent = t("comments.text");
    elements.commentsText.placeholder = t("comments.textPlaceholder");
    elements.commentsNote.textContent = t("comments.note");
    elements.commentsSubmit.textContent = t("comments.submit");
    elements.commentsCancel.textContent = t("comments.cancel");
    const target = currentTarget;
    elements.commentsNode.textContent = target
      ? `${target.name || t("common.unknownNode")} · ${target.key.slice(0, 8).toUpperCase()}`
      : "";
  }

  function updateCommentCount(key, count, { touch = true } = {}) {
    const value = Math.max(0, Number(count) || 0);
    if (touch) countCache.set(key, { at: Date.now(), count: value });
    for (const section of document.querySelectorAll(".node-comments[data-node-key]")) {
      if (section.dataset.nodeKey !== key) continue;
      const badge = section.querySelector(".node-comments-count");
      if (!badge) continue;
      badge.textContent = value > 999 ? "999+" : String(value);
      badge.classList.toggle("zero", value === 0);
      badge.title = tCount("comments.count", value);
    }
  }

  async function loadCommentCount(root, node) {
    const key = String(node.public_key || "").toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(key) || !root.querySelector(".node-comments-count")) return;
    const cached = countCache.get(key);
    if (cached && Date.now() - cached.at < 60_000) {
      updateCommentCount(key, cached.count, { touch: false });
      return;
    }
    try {
      const data = await getJson(`/api/comments/count?key=${encodeURIComponent(key)}`);
      if (root.isConnected && countCache.get(key) === cached) updateCommentCount(key, data.count);
    } catch (error) {
      console.error("Počet komentářů se nepodařilo načíst", error);
      if (!root.isConnected || countCache.get(key) !== cached) return;
      for (const section of document.querySelectorAll(".node-comments[data-node-key]")) {
        if (section.dataset.nodeKey !== key) continue;
        const badge = section.querySelector(".node-comments-count");
        if (badge) badge.textContent = "?";
      }
    }
  }

  function renderComments(comments, list = elements.commentsList) {
    list.replaceChildren();
    if (!comments.length) {
      const empty = document.createElement("li");
      empty.className = "comments-empty";
      empty.textContent = t("comments.empty");
      list.appendChild(empty);
      return;
    }
    for (const comment of comments) {
      const item = document.createElement("li");
      item.className = "comment";
      const head = document.createElement("div");
      head.className = "comment-head";
      const author = document.createElement("strong");
      author.textContent = comment.author || t("comments.anonymous");
      const time = document.createElement("time");
      const date = new Date(comment.createdAt);
      if (!Number.isNaN(date.getTime())) time.dateTime = date.toISOString();
      time.textContent = formatNodeDate(comment.createdAt);
      head.append(author, time);
      const text = document.createElement("p");
      text.textContent = comment.text;
      item.append(head, text);
      list.appendChild(item);
    }
  }

  async function loadComments() {
    const target = currentTarget;
    if (!target) return;
    const request = ++latestRead;
    elements.commentsList.replaceChildren();
    const loading = document.createElement("li");
    loading.className = "comments-empty";
    loading.textContent = t("comments.loading");
    elements.commentsList.appendChild(loading);
    try {
      const data = await getJson(`/api/comments?key=${encodeURIComponent(target.key)}`);
      if (currentTarget !== target || request !== latestRead) return;
      updateCommentCount(target.key, data.total);
      renderComments(Array.isArray(data.comments) ? data.comments : [], elements.commentsList);
    } catch (error) {
      console.error("Komentáře se nepodařilo načíst", error);
      if (currentTarget !== target || request !== latestRead) return;
      elements.commentsList.replaceChildren();
      const failed = document.createElement("li");
      failed.className = "comments-empty";
      failed.textContent = t("comments.loadFailed");
      elements.commentsList.appendChild(failed);
    }
  }

  async function loadDetailComments(root, node) {
    const list = root.querySelector("[data-detail-comments]");
    const key = String(node.public_key || "").toLowerCase();
    if (!list || !/^[0-9a-f]{64}$/.test(key)) return;
    try {
      const data = await getJson(`/api/comments?key=${encodeURIComponent(key)}`);
      if (!list.isConnected) return;
      updateCommentCount(key, data.total);
      renderComments(Array.isArray(data.comments) ? data.comments : [], list);
    } catch (error) {
      console.error("Komentáře v detailu se nepodařilo načíst", error);
      if (list.isConnected) list.textContent = t("comments.loadFailed");
    }
  }

  function openCommentsDialog(node) {
    const key = String(node.public_key || "").toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(key)) return;
    currentTarget = { key, name: node.name || t("common.unknownNode") };
    saving = false;
    elements.commentsForm.reset();
    elements.commentsSubmit.disabled = false;
    setCommentsStatus("");
    renderCommentsDialog();
    if (!elements.commentsDialog.open) elements.commentsDialog.showModal();
    void loadComments();
  }

  elements.commentsClose.addEventListener("click", () => elements.commentsDialog.close());
  elements.commentsCancel.addEventListener("click", () => elements.commentsDialog.close());
  elements.commentsDialog.addEventListener("click", (event) => {
    if (event.target === elements.commentsDialog) elements.commentsDialog.close();
  });
  elements.commentsDialog.addEventListener("close", () => {
    if (elements.commentsDialog.open) return;
    currentTarget = null;
    saving = false;
    setCommentsStatus("");
  });
  elements.commentsForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (saving) return;
    const target = currentTarget;
    if (!target) return;
    const text = elements.commentsText.value.trim();
    if (text.length < 2) {
      setCommentsStatus(t("comments.tooShort"), true);
      return;
    }
    if (text.length > 500) {
      setCommentsStatus(t("comments.tooLong"), true);
      return;
    }
    saving = true;
    elements.commentsSubmit.disabled = true;
    setCommentsStatus(t("comments.sending"));
    try {
      await postJson("/api/comments", {
        key: target.key,
        text,
        author: elements.commentsName.value.trim(),
      }, { timeout: 15_000, fallbackError: t("comments.failed") });
      if (currentTarget !== target) return;
      elements.commentsForm.reset();
      setCommentsStatus(t("comments.published"));
      await loadComments();
    } catch (error) {
      if (currentTarget !== target) return;
      setCommentsStatus(error.status ? error.message : t("comments.failed"), true);
      console.error("Komentář se nepodařilo odeslat", error);
    } finally {
      if (currentTarget === target) {
        saving = false;
        elements.commentsSubmit.disabled = false;
      }
    }
  });

  return { nodeComments, loadCommentCount, loadDetailComments, openCommentsDialog };
}
