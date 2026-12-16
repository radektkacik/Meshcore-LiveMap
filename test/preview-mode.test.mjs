import assert from "node:assert/strict";
import test from "node:test";
import {
  PREVIEW_MODE_VERSION,
  PREVIEW_WINDOW_MODES,
  previewModeFromParams,
  previewWindowLabelKey,
  previewWindowMode,
} from "../src/preview-mode.js";

test("preview mode is opt-in through the versioned query parameter", () => {
  assert.equal(PREVIEW_MODE_VERSION, "2");
  assert.equal(previewModeFromParams(new URLSearchParams("preview=2")), null);
  assert.equal(previewModeFromParams(new URLSearchParams("preview=2"), { beta: true }), "2");
  assert.equal(previewModeFromParams(new URLSearchParams("preview=1"), { beta: true }), null);
  assert.equal(previewModeFromParams(new URLSearchParams("preview=2x"), { beta: true }), null);
  assert.equal(previewModeFromParams(new URLSearchParams(""), { beta: true }), null);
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
