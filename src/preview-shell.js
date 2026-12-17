import { registerFeatureNotice } from "./feature-notices.js";
import { t } from "./i18n.js";
import { PREVIEW_WINDOW_MODES, previewWindowLabelKey } from "./preview-mode.js";

export function createPreviewShell({
  doc = document,
  mobileQuery,
  initialWindowMs = 0,
  onSelectWindow = () => {},
  onSelectRange = () => {},
  toggleHud = () => {},
  setActivityVisible = () => {},
  closeContext = () => {},
} = {}) {
  const topbar = doc.querySelector("#preview-topbar");
  const timeline = doc.querySelector("#preview-timeline");
  const settingsSlot = doc.querySelector("#preview-settings-slot");
  const settingsBrand = doc.querySelector("#preview-settings-brand");
  const quickActions = doc.querySelector("#preview-quick-actions");
  const searchSlot = doc.querySelector("#preview-search-slot");
  const statusSlot = doc.querySelector("#preview-status-slot");
  const contextPanel = doc.querySelector("#preview-context");
  const nodeList = doc.querySelector("#node-list-dialog");
  const nodeListToggle = doc.querySelector("#node-list-toggle");
  const hud = doc.querySelector("#hud");
  if (!topbar || !timeline || !settingsSlot || !settingsBrand || !quickActions || !searchSlot || !statusSlot || !hud) {
    return { mount() {}, syncWindow() {}, syncHudToggle() {} };
  }
  const search = hud.querySelector(".node-search");
  const status = hud.querySelector(".status-line");
  const mapActions = hud.querySelector(".map-actions");
  const metrics = hud.querySelector(".metrics");
  const hudToggle = doc.querySelector("#hud-toggle");
  const activityModes = doc.querySelector("#preview-activity-modes");
  const activityMap = doc.querySelector("#preview-activity-map");
  const activityToggle = doc.querySelector("#activity-toggle");
  const activityPanel = doc.querySelector("#activity-panel");
  const activityButtons = ["#activity-history", "#activity-channels"].map(selector => doc.querySelector(selector)).filter(Boolean);
  const badge = doc.querySelector("#preview-version-badge");
  const timeLabel = doc.querySelector("#preview-time-label");
  const modeGroup = doc.querySelector("#preview-timeline-modes");
  const customToggle = doc.querySelector("#preview-custom-toggle");
  const customForm = doc.querySelector("#preview-custom-form");
  const customFrom = doc.querySelector("#preview-custom-from");
  const customTo = doc.querySelector("#preview-custom-to");
  const customError = doc.querySelector("#preview-custom-error");
  const buttons = [...timeline.querySelectorAll("[data-preview-window-ms]")];
  const baseBlock = hud.querySelector("#base-layer-buttons")?.closest(".filter-block");
  const hashBlock = hud.querySelector("#size-toggle-1")?.closest(".filter-block");
  const rolesBlock = hud.querySelector("#role-toggle-repeater")?.closest(".filter-block");
  const nodeLabels = hud.querySelector("#node-labels-toggle")?.closest(".packet-filter");
  const photosRow = hud.querySelector(".photo-filter-row");
  const telemetryFilter = hud.querySelector(".telemetry-filter-with-info");
  const healthBlock = hud.querySelector("#health-status-block");
  const inactiveFilter = hud.querySelector("#inactive-only-toggle")?.closest(".packet-filter");
  const otherTypes = hud.querySelector("#other-types-toggle")?.closest(".packet-filter");
  const animationFilter = hud.querySelector("#animation-toggle")?.closest(".packet-filter");
  const eraseFilter = hud.querySelector("#route-erase-toggle")?.closest(".packet-filter");
  const hideRoutes = hud.querySelector("#hide-routes-toggle")?.closest(".packet-filter");
  const companionTrace = hud.querySelector(".companion-trace-block");
  const analyticsMap = hud.querySelector("#analytics-map-block");
  const legend = hud.querySelector(".legend");
  const viewerLine = hud.querySelector(".viewer-line");
  const layerSections = [
    { key: "base", labelKey: "preview.sectionBase", elements: [baseBlock] },
    {
      key: "nodes",
      labelKey: "preview.sectionNodes",
      elements: [hashBlock, rolesBlock, nodeLabels, photosRow, telemetryFilter, healthBlock, inactiveFilter],
    },
    {
      key: "routes",
      labelKey: "preview.sectionRoutes",
      elements: [otherTypes, animationFilter, eraseFilter, hideRoutes, companionTrace],
    },
    { key: "analytics", labelKey: "preview.sectionAnalytics", elements: [analyticsMap] },
    { key: "legend", labelKey: "preview.sectionLegend", elements: [legend, viewerLine] },
  ]
    .map((section) => ({ ...section, elements: section.elements.filter(Boolean) }))
    .filter((section) => section.elements.length);
  let mounted = false;
  let markNodePanelSeen;
  let markActivitySeen;
  let markCustomSeen;
  let currentWindowMs = Number(initialWindowMs) || 0;
  const localDateTimeValue = (date) => new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);

  function mountLayerSections() {
    if (!layerSections.length) return;
    const layerWrapper = doc.createElement("div");
    layerWrapper.className = "preview-layer-sections";
    layerSections[0].elements[0].before(layerWrapper);
    for (const section of layerSections) {
      const details = doc.createElement("details");
      details.className = "preview-layer-section";
      details.open = true;
      details.dataset.previewLayerSection = section.key;
      const summary = doc.createElement("summary");
      summary.textContent = t(section.labelKey);
      details.appendChild(summary);
      details.append(...section.elements);
      layerWrapper.appendChild(details);
    }
  }

  function mobilePanelOpen() {
    return mobileQuery?.matches && (activityPanel?.hidden === false || contextPanel?.hidden === false);
  }

  function syncHudToggle() {
    const expanded = !hud.classList.contains("collapsed") && !nodeList?.open && !mobilePanelOpen();
    hudToggle?.setAttribute("aria-expanded", String(expanded));
  }

  function showMobilePanel(panel, { keepContext = false } = {}) {
    if (!mounted || !mobileQuery?.matches) return;
    if (!keepContext && contextPanel && !contextPanel.hidden) closeContext();
    if (panel !== nodeList && nodeList?.open) nodeList.close();
    if (panel !== activityPanel && activityPanel && !activityPanel.hidden) setActivityVisible(false);
    syncHudToggle();
  }

  hudToggle?.addEventListener("click", () => {
    const toolsWereOpen = nodeList?.open || mobilePanelOpen();
    if (nodeList?.open) nodeList.close();
    showMobilePanel(hud);
    if (!toolsWereOpen || hud.classList.contains("collapsed")) toggleHud();
    syncHudToggle();
  });

  nodeListToggle?.addEventListener("click", () => {
    if (!mounted) return;
    if (nodeList?.open) {
      markNodePanelSeen?.();
      showMobilePanel(nodeList);
    }
    syncHudToggle();
  });
  nodeList?.addEventListener("close", syncHudToggle);
  activityToggle?.addEventListener("click", () => {
    if (mounted && activityPanel && !activityPanel.hidden) {
      markActivitySeen?.();
      showMobilePanel(activityPanel);
    }
  });
  mobileQuery?.addEventListener("change", () => {
    if (nodeList?.open) showMobilePanel(nodeList, { keepContext: true });
    else if (activityPanel && !activityPanel.hidden) showMobilePanel(activityPanel, { keepContext: true });
    syncHudToggle();
  });

  function syncWindow(windowMs, customRange = null) {
    currentWindowMs = Number(windowMs) || 0;
    for (const button of buttons) {
      const active = !customRange && Number(button.dataset.previewWindowMs) === currentWindowMs;
      button.classList.toggle("active", active);
      button.setAttribute("aria-pressed", String(active));
    }
    customToggle.classList.toggle("active", Boolean(customRange));
    customToggle.setAttribute("aria-pressed", String(Boolean(customRange)));
    if (customRange) {
      customFrom.value = localDateTimeValue(new Date(customRange.from));
      customTo.value = localDateTimeValue(new Date(customRange.to));
    }
  }

  function applyLabels() {
    if (badge) badge.textContent = t("preview.badge");
    if (activityModes) activityModes.setAttribute("aria-label", t("preview.activityModes"));
    if (activityMap) activityMap.textContent = t("preview.activityMap");
    if (timeLabel) timeLabel.textContent = t("preview.timeLabel");
    doc.querySelector("#preview-custom-label").textContent = t("preview.custom");
    doc.querySelector("#preview-custom-from-label").textContent = t("preview.customFrom");
    doc.querySelector("#preview-custom-to-label").textContent = t("preview.customTo");
    doc.querySelector("#preview-custom-apply").textContent = t("preview.customApply");
    customError.textContent = t("preview.customInvalid");
    if (modeGroup) modeGroup.setAttribute("aria-label", t("preview.timeWindow"));
    timeline.setAttribute("aria-label", t("preview.timeWindow"));
    if (contextPanel) contextPanel.setAttribute("aria-label", t("preview.context"));
    if (hudToggle) {
      hudToggle.setAttribute("aria-controls", "hud");
      hudToggle.setAttribute("aria-label", `MeshCore CZ · ${t("preview.tools")}`);
    }
    if (search) {
      const input = search.querySelector("input");
      input.placeholder = t("preview.search");
      input.setAttribute("aria-label", t("preview.search"));
    }
    for (const [id, key] of [
      ["preview-status-live", "preview.statusLive"],
      ["preview-status-offline", "preview.statusOffline"],
      ["preview-status-stale", "preview.statusStale"],
    ]) {
      doc.getElementById(id).textContent = t(key);
    }
    for (const button of buttons) {
      const key = previewWindowLabelKey(Number(button.dataset.previewWindowMs));
      button.textContent = t(key);
      button.setAttribute("aria-label", t(key));
    }
  }

  for (const button of buttons) {
    button.addEventListener("click", () => {
      const windowMs = Number(button.dataset.previewWindowMs);
      if (!PREVIEW_WINDOW_MODES.includes(windowMs)) return;
      onSelectWindow(windowMs);
    });
  }

  customToggle.addEventListener("click", () => {
    customForm.hidden = !customForm.hidden;
    customToggle.setAttribute("aria-expanded", String(!customForm.hidden));
    if (!customForm.hidden && !customTo.value) {
      const now = new Date();
      customTo.value = localDateTimeValue(now);
      customFrom.value = localDateTimeValue(new Date(now.getTime() - 3_600_000));
    }
  });
  customForm.addEventListener("submit", (event) => {
    event.preventDefault();
    const from = new Date(customFrom.value).getTime();
    const to = new Date(customTo.value).getTime();
    if (!Number.isFinite(from) || !Number.isFinite(to) || from >= to || to > Date.now()) {
      customError.hidden = false;
      return;
    }
    customError.hidden = true;
    markCustomSeen?.();
    onSelectRange({ from, to });
    customForm.hidden = true;
    customToggle.setAttribute("aria-expanded", "false");
  });

  function mount() {
    if (mounted) return;
    applyLabels();
    settingsSlot.appendChild(doc.querySelector("#settings-toggle"));
    const themeToggle = doc.querySelector("#theme-toggle");
    const siteLink = doc.querySelector("#meshcore-site-link");
    for (const [control, key] of [[themeToggle, "preview.themeToggle"], [siteLink, "preview.siteLink"]]) {
      control.title = t(key);
      control.setAttribute("aria-label", control.title);
    }
    quickActions.append(themeToggle, doc.querySelector("#lang-toggle"), siteLink);
    settingsBrand.appendChild(doc.querySelector("#beta-badge"));
    settingsBrand.hidden = false;
    if (hudToggle) doc.querySelector("#preview-topbar-start").prepend(hudToggle);
    if (search && search.parentNode !== searchSlot) searchSlot.appendChild(search);
    if (status && status.parentNode !== statusSlot) statusSlot.appendChild(status);
    if (mapActions) timeline.before(mapActions);
    if (metrics) timeline.after(metrics);
    mountLayerSections();
    if (activityModes) {
      activityModes.append(...activityButtons);
      activityModes.hidden = false;
    }
    const activityDot = doc.querySelector("#preview-activity-dot");
    const hudDot = doc.querySelector("#hud-feature-dot");
    markCustomSeen ??= registerFeatureNotice("meshcorePreviewCustomRangeSeen", doc.querySelector("#preview-custom-dot"), hudDot);
    if (activityDot) markActivitySeen ??= registerFeatureNotice("meshcorePreviewActivitySeen", activityDot, hudDot);
    const nodePanelDot = doc.querySelector("#preview-node-panel-dot");
    if (nodePanelDot) markNodePanelSeen ??= registerFeatureNotice("meshcorePreviewNodePanelSeen", nodePanelDot, hudDot);
    const statusDot = doc.querySelector("#preview-status-new-dot");
    const markStatusSeen = registerFeatureNotice("meshcorePreviewStatusSeen", statusDot);
    statusSlot.addEventListener("toggle", (event) => {
      if (event.newState === "open") markStatusSeen();
    });
    topbar.hidden = false;
    timeline.hidden = false;
    doc.documentElement.dataset.preview = "2";
    mounted = true;
    syncWindow(currentWindowMs);
    syncHudToggle();
  }

  return { mount, syncWindow, syncHudToggle };
}
