// Accessing localStorage itself can throw when site storage is blocked.
export function browserStorage() {
  try {
    return globalThis.localStorage;
  } catch {
    return null;
  }
}

export function createSettings(storage) {
  function get(key) {
    try {
      return storage?.getItem(key) ?? null;
    } catch {
      return null;
    }
  }

  function set(key, value) {
    if (!storage) return false;
    try {
      storage.setItem(key, String(value));
      return true;
    } catch {
      return false;
    }
  }

  function remove(key) {
    try {
      storage?.removeItem(key);
    } catch {
      // The control still works for the current page.
    }
  }

  function flag(key, fallback = false) {
    const value = get(key);
    return value === "true" || (value !== "false" && fallback);
  }

  return { get, set, remove, flag };
}

export const settings = createSettings(browserStorage());

// Keep the persisted names stable across releases.
export const keys = {
  activitySize: "meshcoreActivitySize",
  animateRoutes: "meshcoreAnimateRoutes",
  attentionAcknowledged: "meshcoreNodeAttentionAcknowledged",
  baseLayer: "meshcoreBaseLayer",
  baseLayerExplicit: "meshcoreBaseLayerExplicit",
  eraseRoutes: "meshcoreEraseLiveRoutes",
  firmwareBaseline: "meshcoreNodeFirmwareBaseline",
  firmwareChanges: "meshcoreNodeFirmwareChanges",
  fontSize: "meshcoreFontSize",
  previewMode: "meshcorePreviewMode",
  previewFontSize: "meshcorePreviewFontSize",
  healthMode: "meshcoreHealthValueMode",
  hideRoutes: "meshcoreHideRoutes",
  hudCollapsed: "meshcoreHudCollapsed",
  lightTheme: "meshcoreLightTheme",
  locale: "meshcoreLocale",
  otherTypes: "meshcoreShowOtherPacketTypes",
  retention: "meshcoreRouteRetentionMs",
  showHealth: "meshcoreShowHealthValues",
  showLabels: "meshcoreShowNodeLabels",
  theme: "meshcoreTheme",
  watchedNodes: "meshcoreWatchedNodes",
  winterContours: "meshcoreWinterContours",
  winterRelief: "meshcoreWinterRelief",
};
