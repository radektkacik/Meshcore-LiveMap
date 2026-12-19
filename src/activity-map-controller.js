import { ACTIVITY_MAP_MODES, createActivityMapLayer } from "./activity-map-layer.js";
import { registerFeatureNotice } from "./feature-notices.js";
import { formatNumber, t } from "./i18n.js";

export function createActivityMapController({ L, map, state, observerPosition, observerHealth, nowMs, getJson, onModeChange = () => {} }) {
  const analyticsMapBlock = document.querySelector("#analytics-map-block");
  if (!analyticsMapBlock) return null;
  const activityLinks = new Map();
  async function loadActivityMapLinks(mode) {
    if (!["links", "snr"].includes(mode)) return;
    const entry = activityLinks.get(mode) || {};
    activityLinks.set(mode, entry);
    if (entry.loading || Date.now() - entry.loadedAt < 120_000) return;
    entry.loading = true;
    entry.failed = false;
    try {
      const order = mode === "links" ? "traffic" : "snr";
      const data = await getJson(`/api/network-health?hours=24&limit=1000&order=${order}`);
      entry.links = data.links || [];
      entry.total = mode === "snr" ? data.summary?.measuredLinks : data.summary?.links;
      entry.loadedAt = Date.now();
    } catch {
      entry.failed = true;
    } finally {
      entry.loading = false;
      if (activityMapLayer.getMode() === mode) activityMapLayer.setLinks(entry.links || []);
    }
  }
  setInterval(() => void loadActivityMapLinks(activityMapLayer?.getMode()), 30_000);
  analyticsMapBlock.hidden = false;
  const title = analyticsMapBlock.querySelector("legend");
  const group = analyticsMapBlock.querySelector(".filter-chips");
  const note = analyticsMapBlock.querySelector("#analytics-map-note");
  if (title) title.textContent = t("activityMap.title");
  if (group) group.setAttribute("aria-label", t("activityMap.title"));
  const modeLabels = {
    "": "activityMap.off",
    traffic: "activityMap.traffic",
    nodes: "activityMap.nodes",
    observers: "activityMap.observers",
    links: "activityMap.links",
    snr: "activityMap.snr",
    telemetry: "activityMap.telemetry",
    growth: "activityMap.growth",
  };
  const modeButtons = [...analyticsMapBlock.querySelectorAll("[data-analytics-mode]")];
  for (const button of modeButtons) {
    button.textContent = t(modeLabels[button.dataset.analyticsMode] || "activityMap.off");
  }
  if (note) note.textContent = t("activityMap.note");
  const activityMapLayer = createActivityMapLayer({
    L,
    map,
    state,
    observerPosition,
    observerHealth,
    now: nowMs,
    onSummary: ({ mode, count, maxWeight }) => {
      if (!note) return;
      const entry = activityLinks.get(mode);
      if (entry?.failed) note.textContent = t("health.failed");
      else if (entry?.loading && !count) note.textContent = t("health.loading");
      else if (!mode) note.textContent = t("activityMap.note");
      else if (!count) note.textContent = t("activityMap.empty");
      else if (mode === "links") note.textContent = t("activityMap.summaryLinks", { count: formatNumber(count), max: formatNumber(maxWeight) });
      else if (mode === "snr") note.textContent = t("activityMap.summarySnr", { count: formatNumber(count) });
      else if (mode === "telemetry") note.textContent = t("activityMap.summaryTelemetry", { count: formatNumber(count) });
      else if (mode === "growth") note.textContent = t("activityMap.summaryGrowth", { count: formatNumber(count) });
      else note.textContent = t("activityMap.summary", {
        count: formatNumber(count),
        max: formatNumber(maxWeight),
      });
      if (entry?.total > count) note.textContent += " " + t("activityMap.total", { total: formatNumber(entry.total) });
    },
  });
  const dot = document.createElement("span");
  dot.className = "settings-new-dot settings-new-dot-corner";
  dot.setAttribute("aria-hidden", "true");
  analyticsMapBlock.querySelector('[data-analytics-mode="links"]').append(dot);
  const markLinksSeen = registerFeatureNotice("meshcoreActivityLinks21Seen", dot, document.querySelector("#hud-feature-dot"));
  function selectMode(nextMode, { notify = false } = {}) {
    const mode = ACTIVITY_MAP_MODES.includes(nextMode) ? nextMode : "";
    state.activityMode = mode;
    for (const candidate of modeButtons) {
      const active = (candidate.dataset.analyticsMode || "") === mode;
      candidate.classList.toggle("active", active);
      candidate.setAttribute("aria-pressed", String(active));
    }
    void loadActivityMapLinks(mode);
    activityMapLayer.setMode(mode, activityLinks.get(mode)?.links || []);
    if (notify) onModeChange(mode);
  }
  for (const button of modeButtons) {
    button.addEventListener("click", () => {
      const mode = button.dataset.analyticsMode || "";
      if (mode === "links") markLinksSeen();
      selectMode(mode, { notify: true });
    });
  }
  if (state.activityMode) selectMode(state.activityMode);
  return Object.assign(activityMapLayer, {
    activateMode(mode) {
      selectMode(mode);
    },
  });
}
