import { escapeHtml } from "../html.mjs";
import { formatDateTime, formatDecimal, formatNumber, t } from "./i18n.js";
import { haversineKm } from "./los.js";
import { validCoords } from "./node-model.js";

const LINK_ANALYTICS_TTL_MS = 2 * 60 * 1000;
const LINK_ANALYTICS_DAYS = [1, 7, 30];

export function createLinkAnalyticsController({ getJson, getNode, onOpenLos = () => {} }) {
  const dialog = document.querySelector("#link-analytics-dialog");
  const title = document.querySelector("#link-analytics-title");
  const subtitle = document.querySelector("#link-analytics-subtitle");
  const body = document.querySelector("#link-analytics-body");
  const closeButton = document.querySelector("#link-analytics-close");
  const losButton = document.querySelector("#link-analytics-los");
  if (!dialog || !title || !subtitle || !body || !closeButton) return { open() {} };
  const buttons = [...dialog.querySelectorAll("[data-link-days]")];
  const cache = new Map();
  let fromKey = null;
  let toKey = null;
  let days = 7;
  let requestId = 0;

  function nodeFor(key) {
    return getNode(String(key || "").toUpperCase()) || null;
  }

  function nodeName(key) {
    const node = nodeFor(key);
    return node?.name || String(key || "").slice(0, 8).toUpperCase();
  }

  function setActiveDays() {
    for (const button of buttons) {
      const active = Number(button.dataset.linkDays) === days;
      button.classList.toggle("active", active);
      button.setAttribute("aria-pressed", String(active));
    }
  }

  function render(data) {
    const fromNode = nodeFor(fromKey);
    const toNode = nodeFor(toKey);
    const distance = validCoords(fromNode?.lat, fromNode?.lon) && validCoords(toNode?.lat, toNode?.lon)
      ? haversineKm(fromNode, toNode)
      : null;
    const directions = data.directions || {};
    const snr = data.snr || {};
    const observations = Number(data.observations) || 0;
    const notes = [];
    if (snr.samples) {
      notes.push(t("link.snrRange", {
        min: formatDecimal(Number(snr.min), 1),
        max: formatDecimal(Number(snr.max), 1),
      }));
    }
    if (data.oldest && data.since < data.oldest) {
      notes.push(t("link.coverage", { from: formatDateTime(data.oldest) }));
    }
    if (!observations) {
      body.innerHTML = `
        <p class="link-analytics-empty">${escapeHtml(t("link.noData"))}</p>
        ${notes.length ? `<p class="link-analytics-note">${escapeHtml(notes.join(" · "))}</p>` : ""}
      `;
      return;
    }
    const metrics = [
      [t("link.observations"), formatNumber(observations)],
      [t("link.forward", { from: nodeName(fromKey), to: nodeName(toKey) }), formatNumber(Number(directions.forward) || 0)],
      [t("link.backward", { from: nodeName(toKey), to: nodeName(fromKey) }), formatNumber(Number(directions.backward) || 0)],
      [t("link.unique"), formatNumber(Number(data.uniqueHashes) || 0)],
      [t("link.distance"), distance == null ? "—" : `${formatDecimal(distance, 1)} km`],
      [t("link.lastSeen"), data.lastAt ? formatDateTime(data.lastAt) : "—"],
      [t("link.snrMedian"), snr.samples ? `${formatDecimal(Number(snr.median), 1)} dB` : "—"],
      [t("link.snrVariance"), snr.samples ? `${formatDecimal(Number(snr.variance), 2)} dB²` : "—"],
      [t("link.snrSamples"), formatNumber(Number(snr.samples) || 0)],
    ];
    body.innerHTML = `
      <div class="link-analytics-grid">${metrics.map(([label, value]) => `
        <div><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>
      `).join("")}</div>
      ${notes.length ? `<p class="link-analytics-note">${escapeHtml(notes.join(" · "))}</p>` : ""}
    `;
  }

  async function load(nextDays = days, { force = false } = {}) {
    days = LINK_ANALYTICS_DAYS.includes(Number(nextDays)) ? Number(nextDays) : 7;
    setActiveDays();
    const cacheKey = `${fromKey}:${toKey}:${days}`;
    const cached = cache.get(cacheKey);
    if (!force && cached && Date.now() - cached.at < LINK_ANALYTICS_TTL_MS) {
      render(cached.data);
      return;
    }
    const currentRequest = String(++requestId);
    body.innerHTML = `<p class="link-analytics-empty">${escapeHtml(t("link.loading"))}</p>`;
    try {
      const data = await getJson(`/api/link-analytics?from=${encodeURIComponent(fromKey)}&to=${encodeURIComponent(toKey)}&days=${days}`);
      if (currentRequest !== String(requestId) || !dialog.open) return;
      cache.set(cacheKey, { at: Date.now(), data });
      render(data);
    } catch (error) {
      console.error("Link Analytics se nepodařilo načíst", error);
      if (currentRequest !== String(requestId) || !dialog.open) return;
      body.innerHTML = `<p class="link-analytics-empty">${escapeHtml(t("link.failed"))}</p>`;
    }
  }

  function open(from, to) {
    fromKey = String(from || "").toLowerCase();
    toKey = String(to || "").toLowerCase();
    if (!fromKey || !toKey) return;
    title.textContent = t("link.title");
    subtitle.textContent = `${nodeName(fromKey)} ↔ ${nodeName(toKey)}`;
    const fromNode = nodeFor(fromKey);
    const toNode = nodeFor(toKey);
    const canLos = Boolean(validCoords(fromNode?.lat, fromNode?.lon) && validCoords(toNode?.lat, toNode?.lon));
    losButton.hidden = !canLos;
    if (!dialog.open) dialog.showModal();
    void load(7);
  }

  for (const button of buttons) {
    button.addEventListener("click", () => void load(Number(button.dataset.linkDays)));
  }
  closeButton.addEventListener("click", () => dialog.close());
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) dialog.close();
  });
  losButton?.addEventListener("click", () => {
    if (!fromKey || !toKey) return;
    dialog.close();
    onOpenLos(fromKey, toKey);
  });

  return { open };
}
