import { registerFeatureNotice } from "./feature-notices.js";
import { t } from "./i18n.js";
import { PREVIEW_WINDOW_MODES, previewWindowLabelKey } from "./preview-mode.js";

export function createPreviewShell({
  doc = document,
  initialWindowMs = 0,
  onSelectWindow = () => {},
} = {}) {
  const topbar = doc.querySelector("#preview-topbar");
  const nav = doc.querySelector("#preview-nav");
  const timeline = doc.querySelector("#preview-timeline");
  const headerSlot = doc.querySelector("#preview-header-slot");
  const searchSlot = doc.querySelector("#preview-search-slot");
  const statusSlot = doc.querySelector("#preview-status-slot");
  const navSlot = doc.querySelector("#preview-nav-slot");
  const layersToggle = doc.querySelector("#preview-layers-toggle");
  const contextPanel = doc.querySelector("#preview-context");
  const nodeList = doc.querySelector("#node-list-dialog");
  const nodeListToggle = doc.querySelector("#node-list-toggle");
  const hud = doc.querySelector("#hud");
  if (!topbar || !nav || !timeline || !headerSlot || !searchSlot || !statusSlot || !navSlot || !hud) {
    return { mount() {}, unmount() {}, syncWindow() {} };
  }
  const header = hud.querySelector(".hud-header");
  const search = hud.querySelector(".node-search");
  const status = hud.querySelector(".status-line");
  const mapActions = hud.querySelector(".map-actions");
  const hudToggle = doc.querySelector("#hud-toggle");
  const activityModes = doc.querySelector("#preview-activity-modes");
  const activityMap = doc.querySelector("#preview-activity-map");
  const activityToggle = doc.querySelector("#activity-toggle");
  const activityButtons = ["#activity-history", "#activity-channels"].map(selector => doc.querySelector(selector)).filter(Boolean);
  const originals = [header, search, status, mapActions, ...activityButtons]
    .filter(Boolean)
    .map((element) => ({ element, parent: element.parentNode, next: element.nextSibling }));
  const badge = doc.querySelector("#preview-version-badge");
  const timeLabel = doc.querySelector("#preview-time-label");
  const modeGroup = doc.querySelector("#preview-timeline-modes");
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
    { key: "legend", labelKey: "preview.sectionLegend", elements: [legend, viewerLine] },
  ]
    .map((section) => ({ ...section, elements: section.elements.filter(Boolean) }))
    .filter((section) => section.elements.length);
  let mounted = false;
  let markNodePanelSeen;
  let markActivitySeen;
  let currentWindowMs = Number(initialWindowMs) || 0;
  let layerWrapper = null;
  let layerRootMarker = null;
  const layerPlaceholders = [];

  function mountLayerSections() {
    if (layerWrapper || !layerSections.length) return;
    const first = layerSections[0].elements[0];
    const parent = first?.parentNode;
    if (!parent) return;
    layerRootMarker = doc.createComment("preview-layers");
    parent.insertBefore(layerRootMarker, first);
    layerWrapper = doc.createElement("div");
    layerWrapper.className = "preview-layer-sections";
    for (const section of layerSections) {
      const details = doc.createElement("details");
      details.className = "preview-layer-section";
      details.open = true;
      details.dataset.previewLayerSection = section.key;
      const summary = doc.createElement("summary");
      summary.textContent = t(section.labelKey);
      details.appendChild(summary);
      for (const element of section.elements) {
        const placeholder = doc.createComment(`preview-layer-${section.key}`);
        element.parentNode.insertBefore(placeholder, element);
        layerPlaceholders.push({ element, placeholder });
        details.appendChild(element);
      }
      layerWrapper.appendChild(details);
    }
    parent.insertBefore(layerWrapper, layerRootMarker);
  }

  function unmountLayerSections() {
    if (!layerWrapper) return;
    for (const { element, placeholder } of layerPlaceholders) {
      if (!placeholder.parentNode) continue;
      placeholder.parentNode.insertBefore(element, placeholder);
      placeholder.parentNode.removeChild(placeholder);
    }
    layerPlaceholders.length = 0;
    layerWrapper.remove();
    layerWrapper = null;
    if (layerRootMarker?.parentNode) layerRootMarker.parentNode.removeChild(layerRootMarker);
    layerRootMarker = null;
  }

  function syncLayersToggle() {
    if (!layersToggle) return;
    const expanded = !hud.classList.contains("collapsed") && !nodeList?.open;
    layersToggle.setAttribute("aria-expanded", String(expanded));
    layersToggle.classList.toggle("active", expanded);
  }

  if (layersToggle && hudToggle) {
    layersToggle.addEventListener("click", () => {
      const nodeListOpen = nodeList?.open && nodeList.dataset.docked === "true";
      if (nodeListOpen) nodeList.close();
      if (!nodeListOpen || hud.classList.contains("collapsed")) hudToggle.click();
      syncLayersToggle();
    });
    hudToggle.addEventListener("click", syncLayersToggle);
  }

  nodeListToggle?.addEventListener("click", () => {
    if (!mounted) return;
    if (nodeList?.open) markNodePanelSeen?.();
    syncLayersToggle();
  });
  nodeList?.addEventListener("close", syncLayersToggle);
  activityToggle?.addEventListener("click", () => {
    if (mounted && !doc.querySelector("#activity-panel")?.hidden) markActivitySeen?.();
  });

  function syncWindow(windowMs) {
    currentWindowMs = Number(windowMs) || 0;
    for (const button of buttons) {
      const active = Number(button.dataset.previewWindowMs) === currentWindowMs;
      button.classList.toggle("active", active);
      button.setAttribute("aria-pressed", String(active));
    }
  }

  function applyLabels() {
    if (badge) badge.textContent = t("preview.badge");
    if (activityModes) activityModes.setAttribute("aria-label", t("preview.activityModes"));
    if (activityMap) activityMap.textContent = t("preview.activityMap");
    if (timeLabel) timeLabel.textContent = t("preview.timeLabel");
    if (modeGroup) modeGroup.setAttribute("aria-label", t("preview.timeWindow"));
    timeline.setAttribute("aria-label", t("preview.timeWindow"));
    nav.setAttribute("aria-label", t("preview.navigation"));
    if (contextPanel) contextPanel.setAttribute("aria-label", t("preview.context"));
    if (layersToggle) {
      layersToggle.textContent = t("preview.layers");
      layersToggle.setAttribute("aria-label", t("preview.layers"));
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

  function mount() {
    if (mounted) return;
    applyLabels();
    if (header && header.parentNode !== headerSlot) headerSlot.appendChild(header);
    if (search && search.parentNode !== searchSlot) searchSlot.appendChild(search);
    if (status && status.parentNode !== statusSlot) statusSlot.appendChild(status);
    if (mapActions && mapActions.parentNode !== navSlot) navSlot.appendChild(mapActions);
    mountLayerSections();
    if (activityModes) {
      activityModes.append(...activityButtons);
      activityModes.hidden = false;
    }
    const activityDot = doc.querySelector("#preview-activity-dot");
    if (activityDot) markActivitySeen ??= registerFeatureNotice("meshcorePreviewActivitySeen", activityDot);
    const nodePanelDot = doc.querySelector("#preview-node-panel-dot");
    if (nodePanelDot) markNodePanelSeen ??= registerFeatureNotice("meshcorePreviewNodePanelSeen", nodePanelDot);
    topbar.hidden = false;
    nav.hidden = false;
    timeline.hidden = false;
    doc.documentElement.dataset.preview = "2";
    mounted = true;
    syncWindow(currentWindowMs);
    syncLayersToggle();
  }

  function unmount() {
    if (!mounted) return;
    if (nodeList?.open && nodeList.dataset.docked === "true") nodeList.close();
    unmountLayerSections();
    for (const { element, parent, next } of [...originals].reverse()) {
      if (!parent) continue;
      if (next && next.parentNode === parent) parent.insertBefore(element, next);
      else parent.appendChild(element);
    }
    topbar.hidden = true;
    nav.hidden = true;
    timeline.hidden = true;
    if (activityModes) activityModes.hidden = true;
    if (contextPanel) {
      contextPanel.hidden = true;
      doc.querySelector("#preview-context-content")?.replaceChildren();
    }
    delete doc.documentElement.dataset.preview;
    mounted = false;
  }

  return { mount, unmount, syncWindow };
}
