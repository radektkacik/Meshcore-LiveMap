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
  const hud = doc.querySelector("#hud");
  if (!topbar || !nav || !timeline || !headerSlot || !searchSlot || !statusSlot || !navSlot || !hud) {
    return { mount() {}, unmount() {}, syncWindow() {} };
  }
  const header = hud.querySelector(".hud-header");
  const search = hud.querySelector(".node-search");
  const status = hud.querySelector(".status-line");
  const mapActions = hud.querySelector(".map-actions");
  const hudToggle = doc.querySelector("#hud-toggle");
  const originals = [header, search, status, mapActions]
    .filter(Boolean)
    .map((element) => ({ element, parent: element.parentNode, next: element.nextSibling }));
  const badge = doc.querySelector("#preview-version-badge");
  const timeLabel = doc.querySelector("#preview-time-label");
  const modeGroup = doc.querySelector("#preview-timeline-modes");
  const buttons = [...timeline.querySelectorAll("[data-preview-window-ms]")];
  let mounted = false;
  let currentWindowMs = Number(initialWindowMs) || 0;

  function syncLayersToggle() {
    if (!layersToggle) return;
    const expanded = !hud.classList.contains("collapsed");
    layersToggle.setAttribute("aria-expanded", String(expanded));
    layersToggle.classList.toggle("active", expanded);
  }

  if (layersToggle && hudToggle) {
    layersToggle.addEventListener("click", () => {
      hudToggle.click();
      syncLayersToggle();
    });
    hudToggle.addEventListener("click", syncLayersToggle);
  }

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
    if (timeLabel) timeLabel.textContent = t("preview.timeLabel");
    if (modeGroup) modeGroup.setAttribute("aria-label", t("preview.timeWindow"));
    timeline.setAttribute("aria-label", t("preview.timeWindow"));
    nav.setAttribute("aria-label", t("preview.navigation"));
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
    for (const { element, parent, next } of originals) {
      if (!parent) continue;
      if (next && next.parentNode === parent) parent.insertBefore(element, next);
      else parent.appendChild(element);
    }
    topbar.hidden = true;
    nav.hidden = true;
    timeline.hidden = true;
    delete doc.documentElement.dataset.preview;
    mounted = false;
  }

  return { mount, unmount, syncWindow };
}
