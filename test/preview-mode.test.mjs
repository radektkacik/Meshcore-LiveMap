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

test("preview mode 2.0 is the default and the classic mode can be forced by query", () => {
  assert.equal(PREVIEW_MODE_VERSION, "2");
  assert.equal(previewModeFromParams(new URLSearchParams("preview=2")), "2");
  assert.equal(previewModeFromParams(new URLSearchParams("preview=1")), null);
  assert.equal(previewModeFromParams(new URLSearchParams("preview=2x")), null);
  assert.equal(previewModeFromParams(new URLSearchParams("")), null);
});

test("stored classic choice and per-session override work in both environments", () => {
  const preview = new URLSearchParams("preview=2");
  const classic = new URLSearchParams("preview=0");
  const empty = new URLSearchParams("");
  assert.equal(resolvePreviewMode({ params: empty, stored: "2" }), "2");
  assert.equal(resolvePreviewMode({ params: empty, stored: null }), "2");
  assert.equal(resolvePreviewMode({ params: empty, stored: "classic" }), null);
  assert.equal(resolvePreviewMode({ params: preview, stored: "classic" }), "2");
  assert.equal(resolvePreviewMode({ params: classic, stored: "2" }), null);
  assert.equal(resolvePreviewMode({ params: new URLSearchParams("preview=classic"), stored: "2" }), null);
  assert.equal(resolvePreviewMode({ params: empty, stored: "invalid" }), "2");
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
