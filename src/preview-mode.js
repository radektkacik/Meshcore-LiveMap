export const PREVIEW_MODE_VERSION = "2";

export const PREVIEW_WINDOW_MODES = [0, 900000, 3600000, 21600000, 86400000];

const PREVIEW_WINDOW_LABEL_KEYS = {
  0: "preview.live",
  900000: "preview.window15m",
  3600000: "preview.window1h",
  21600000: "preview.window6h",
  86400000: "preview.window24h",
};

export function previewModeFromParams(params, { beta = false } = {}) {
  if (!beta) return null;
  const requested = String(params?.get?.("preview") || "").trim();
  return requested === PREVIEW_MODE_VERSION ? requested : null;
}

export function previewWindowMode(windowMs) {
  const value = Number(windowMs);
  return PREVIEW_WINDOW_MODES.includes(value) ? value : null;
}

export function previewWindowLabelKey(windowMs) {
  return PREVIEW_WINDOW_LABEL_KEYS[previewWindowMode(windowMs)] || "preview.window";
}
