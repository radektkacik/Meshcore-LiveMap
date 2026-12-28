import assert from "node:assert/strict";
import test from "node:test";
import { resolveInitialBaseLayer } from "../src/basemap-manager.js";
import { createSettings, keys } from "../src/settings.js";
import {
  PREVIEW_MODE_CLASSIC,
  resolvePreviewFontSize,
  resolvePreviewMode,
  previewWindowMode,
} from "../src/preview-mode.js";
import { resolveWinterLayerOptions } from "../src/winter-layers.js";

test("persisted keys remain stable for shared beta and production storage", () => {
  assert.deepEqual(keys, {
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
  });
});

test("old, removed and unknown stored layer values fall back safely", () => {
  assert.equal(resolveInitialBaseLayer({ storedBase: "versatiles", theme: "light" }), "osm");
  assert.equal(resolveInitialBaseLayer({ storedBase: "versatiles", theme: "dark" }), "osm");
  assert.equal(resolveInitialBaseLayer({ params: new URLSearchParams("base=versatiles"), beta: true }), "osm");
  assert.equal(resolveInitialBaseLayer({ storedBase: "unknown", theme: "dark" }), "osm");
  assert.equal(resolveInitialBaseLayer({ storedBase: "winter", beta: false, theme: "light" }), "winter");
  assert.equal(resolveInitialBaseLayer({ storedBase: "winter", beta: true, theme: "light" }), "winter");
  assert.equal(resolveInitialBaseLayer({ storedBase: "vector", beta: false, theme: "light" }), "vector");
  assert.equal(resolveInitialBaseLayer({ storedBase: "osm" }), "osm");
  assert.equal(resolveInitialBaseLayer({ storedBase: "osm", explicit: true }), "osm");
  assert.equal(resolveInitialBaseLayer({ params: new URLSearchParams("base=osm"), storedBase: "winter" }), "osm");
});

test("preview and font migration keep classic values untouched", () => {
  assert.equal(resolvePreviewMode({ params: new URLSearchParams(), beta: false, stored: "2" }), "2");
  assert.equal(resolvePreviewMode({ params: new URLSearchParams(), beta: true, stored: "2" }), "2");
  assert.equal(resolvePreviewMode({ params: new URLSearchParams(), beta: false, stored: "classic" }), null);
  assert.equal(resolvePreviewMode({ params: new URLSearchParams(), beta: true, stored: "classic" }), null);
  assert.equal(resolvePreviewFontSize({ legacy: "xlarge" }), "xxlarge");
  assert.equal(resolvePreviewFontSize({ preview: "large", legacy: "xlarge" }), "large");
  assert.equal(resolvePreviewFontSize({ preview: "unknown", legacy: "unknown" }), "normal");
  assert.equal(previewWindowMode("900000"), 900000);
  assert.equal(previewWindowMode("not-a-window"), null);
  assert.equal(previewWindowMode(123), null);
  const storage = createSettings({
    getItem: () => "xlarge",
    setItem: () => {},
    removeItem: () => {},
  });
  assert.equal(storage.get(keys.fontSize), "xlarge");
  storage.set(keys.previewFontSize, "xxlarge");
  assert.equal(storage.get(keys.fontSize), "xlarge");
});

test("winter options accept legacy booleans and default invalid values safely", () => {
  assert.deepEqual(resolveWinterLayerOptions({ storedRelief: "false", storedContours: "true" }), {
    relief: false,
    contours: true,
  });
  assert.deepEqual(resolveWinterLayerOptions({ storedRelief: "invalid", storedContours: null }), {
    relief: true,
    contours: true,
  });
  assert.deepEqual(resolveWinterLayerOptions({ params: new URLSearchParams("winterDetail=0") }), {
    relief: false,
    contours: false,
  });
  assert.deepEqual(resolveWinterLayerOptions({ storedRelief: "false", storedContours: "false", params: new URLSearchParams("winterRelief=1") }), {
    relief: true,
    contours: false,
  });
});
