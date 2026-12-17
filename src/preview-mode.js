export const PREVIEW_MODE_VERSION = "2";
export const PREVIEW_MODE_CLASSIC = "classic";
export const PREVIEW_FONT_MIGRATION = Object.freeze({
  xsmall: "small",
  small: "normal",
  normal: "large",
  large: "xlarge",
  xlarge: "xxlarge",
});

export const PREVIEW_WINDOW_MODES = [0, 900000, 3600000, 21600000, 86400000];

const PREVIEW_WINDOW_LABEL_KEYS = {
  0: "preview.live",
  900000: "preview.window15m",
  3600000: "preview.window1h",
  21600000: "preview.window6h",
  86400000: "preview.window24h",
};

export function previewModeFromParams(params) {
  const requested = String(params?.get?.("preview") || "").trim();
  return requested === PREVIEW_MODE_VERSION ? requested : null;
}

// 2.0 is the default interface in both environments. The classic interface
// remains selectable in Settings and can be overridden per session with
// ?preview=0 or ?preview=classic. The old beta flag is accepted but ignored.
export function resolvePreviewMode({ params = null, stored = null } = {}) {
  const requested = String(params?.get?.("preview") || "").trim();
  if (requested === PREVIEW_MODE_VERSION) return PREVIEW_MODE_VERSION;
  if (requested === "0" || requested === PREVIEW_MODE_CLASSIC) return null;
  return String(stored || "").trim() === PREVIEW_MODE_CLASSIC ? null : PREVIEW_MODE_VERSION;
}

export function previewModeStorageValue(mode) {
  return mode === PREVIEW_MODE_VERSION ? PREVIEW_MODE_VERSION : PREVIEW_MODE_CLASSIC;
}

export function resolvePreviewFontSize({ preview = null, legacy = null } = {}) {
  const values = ["xsmall", "small", "normal", "large", "xlarge", "xxlarge"];
  if (values.includes(preview)) return preview;
  const migrated = PREVIEW_FONT_MIGRATION[legacy];
  return migrated || "normal";
}

export function previewWindowMode(windowMs) {
  const value = Number(windowMs);
  return PREVIEW_WINDOW_MODES.includes(value) ? value : null;
}

export function previewWindowLabelKey(windowMs) {
  return PREVIEW_WINDOW_LABEL_KEYS[previewWindowMode(windowMs)] || "preview.window";
}
