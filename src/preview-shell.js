import { t } from "./i18n.js";
import { PREVIEW_WINDOW_MODES, previewWindowLabelKey } from "./preview-mode.js";

export function createPreviewShell({
  doc = document,
  initialWindowMs = 0,
  onSelectWindow = () => {},
} = {}) {
  const topbar = doc.querySelector("#preview-topbar");
  const timeline = doc.querySelector("#preview-timeline");
  const headerSlot = doc.querySelector("#preview-header-slot");
  const searchSlot = doc.querySelector("#preview-search-slot");
  const statusSlot = doc.querySelector("#preview-status-slot");
  const hud = doc.querySelector("#hud");
  if (!topbar || !timeline || !headerSlot || !searchSlot || !statusSlot || !hud) {
    return { mount() {}, unmount() {}, syncWindow() {} };
  }
  const header = hud.querySelector(".hud-header");
  const search = hud.querySelector(".node-search");
  const status = hud.querySelector(".status-line");
  const originals = [header, search, status]
    .filter(Boolean)
    .map((element) => ({ element, parent: element.parentNode, next: element.nextSibling }));
  const badge = doc.querySelector("#preview-version-badge");
  const timeLabel = doc.querySelector("#preview-time-label");
  const modeGroup = doc.querySelector("#preview-timeline-modes");
  const buttons = [...timeline.querySelectorAll("[data-preview-window-ms]")];
  let mounted = false;
  let currentWindowMs = Number(initialWindowMs) || 0;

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
    topbar.hidden = false;
    timeline.hidden = false;
    doc.documentElement.dataset.preview = "2";
    mounted = true;
    syncWindow(currentWindowMs);
  }

  function unmount() {
    if (!mounted) return;
    for (const { element, parent, next } of originals) {
      if (!parent) continue;
      if (next && next.parentNode === parent) parent.insertBefore(element, next);
      else parent.appendChild(element);
    }
    topbar.hidden = true;
    timeline.hidden = true;
    delete doc.documentElement.dataset.preview;
    mounted = false;
  }

  return { mount, unmount, syncWindow };
}
