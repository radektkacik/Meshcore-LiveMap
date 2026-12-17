import assert from "node:assert/strict";
import test from "node:test";
import {
  PREVIEW_MODE_CLASSIC,
  PREVIEW_MODE_VERSION,
  PREVIEW_WINDOW_MODES,
  previewModeFromParams,
  previewModeStorageValue,
  previewWindowLabelKey,
  previewWindowMode,
  resolvePreviewFontSize,
  resolvePreviewMode,
} from "../src/preview-mode.js";

test("preview mode is opt-in through the versioned query parameter", () => {
  assert.equal(PREVIEW_MODE_VERSION, "2");
  assert.equal(previewModeFromParams(new URLSearchParams("preview=2")), null);
  assert.equal(previewModeFromParams(new URLSearchParams("preview=2"), { beta: true }), "2");
  assert.equal(previewModeFromParams(new URLSearchParams("preview=1"), { beta: true }), null);
  assert.equal(previewModeFromParams(new URLSearchParams("preview=2x"), { beta: true }), null);
  assert.equal(previewModeFromParams(new URLSearchParams(""), { beta: true }), null);
});

test("stored preview choice is beta-only and can be overridden per session", () => {
  const preview = new URLSearchParams("preview=2");
  const classic = new URLSearchParams("preview=0");
  const empty = new URLSearchParams("");
  assert.equal(resolvePreviewMode({ params: empty, beta: true, stored: "2" }), "2");
  assert.equal(resolvePreviewMode({ params: empty, beta: false, stored: "2" }), null);
  assert.equal(resolvePreviewMode({ params: preview, beta: false, stored: "2" }), null);
  assert.equal(resolvePreviewMode({ params: preview, beta: true, stored: "classic" }), "2");
  assert.equal(resolvePreviewMode({ params: classic, beta: true, stored: "2" }), null);
  assert.equal(resolvePreviewMode({ params: new URLSearchParams("preview=classic"), beta: true, stored: "2" }), null);
  assert.equal(resolvePreviewMode({ params: empty, beta: true, stored: "invalid" }), null);
  assert.equal(previewModeStorageValue(PREVIEW_MODE_VERSION), "2");
  assert.equal(previewModeStorageValue(null), PREVIEW_MODE_CLASSIC);
});

test("preview font size migrates the classic scale without changing it", () => {
  assert.equal(resolvePreviewFontSize({ legacy: "small" }), "normal");
  assert.equal(resolvePreviewFontSize({ legacy: "xlarge" }), "xxlarge");
  assert.equal(resolvePreviewFontSize({ preview: "large", legacy: "xlarge" }), "large");
  assert.equal(resolvePreviewFontSize({ preview: "invalid", legacy: "normal" }), "large");
  assert.equal(resolvePreviewFontSize({ preview: "xxlarge", legacy: "xsmall" }), "xxlarge");
  assert.equal(resolvePreviewFontSize(), "normal");
});

test("preview time window modes map to labels and reject unknown values", () => {
  assert.deepEqual(PREVIEW_WINDOW_MODES, [0, 900000, 3600000, 21600000, 86400000]);
  assert.equal(previewWindowMode(0), 0);
  assert.equal(previewWindowMode("900000"), 900000);
  assert.equal(previewWindowMode(300000), null);
  assert.equal(previewWindowLabelKey(0), "preview.live");
  assert.equal(previewWindowLabelKey(900000), "preview.window15m");
  assert.equal(previewWindowLabelKey(3600000), "preview.window1h");
  assert.equal(previewWindowLabelKey(21600000), "preview.window6h");
  assert.equal(previewWindowLabelKey(86400000), "preview.window24h");
  assert.equal(previewWindowLabelKey(123), "preview.window");
});
