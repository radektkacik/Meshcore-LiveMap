import assert from "node:assert/strict";
import test from "node:test";
import {
  labelBoxForNodeText,
  labelBoxesOverlap,
  nodeLabelLimit,
  nodeLabelPriority,
  selectNodeLabels,
} from "../src/node-label-layout.js";

test("node label limit grows with zoom and stays zero below the label zoom", () => {
  assert.equal(nodeLabelLimit(8.9), 0);
  assert.equal(nodeLabelLimit(9), 32);
  for (const zoom of [10, 11, 12, 13, 14, 16]) {
    assert.ok(nodeLabelLimit(zoom) >= nodeLabelLimit(zoom - 1));
  }
  assert.equal(nodeLabelLimit(14), 400);
});

test("label priority prefers top tiers, active nodes and repeaters", () => {
  const top = nodeLabelPriority({ tier: "top", active: true, node: { role: "repeater" } });
  const second = nodeLabelPriority({ tier: "second", active: true, node: { role: "repeater" } });
  const activeRepeater = nodeLabelPriority({ tier: null, active: true, node: { role: "repeater" } });
  const activeCompanion = nodeLabelPriority({ tier: null, active: true, node: { role: "companion" } });
  const inactiveRepeater = nodeLabelPriority({ tier: null, active: false, node: { role: "repeater" } });
  assert.ok(top < second);
  assert.ok(second < activeRepeater);
  assert.ok(activeRepeater < activeCompanion);
  assert.ok(activeRepeater < inactiveRepeater);
});

test("label boxes overlap only when close and selection respects priorities and limits", () => {
  const first = labelBoxForNodeText("Test Alfa", { x: 100, y: 100 }, 1);
  const same = labelBoxForNodeText("Test Beta", { x: 104, y: 102 }, 1);
  const far = labelBoxForNodeText("Test Gama", { x: 220, y: 100 }, 1);
  assert.equal(labelBoxesOverlap(first, same), true);
  assert.equal(labelBoxesOverlap(first, far), false);
  const selected = selectNodeLabels([
    { text: "Test Alfa", point: { x: 100, y: 100 } },
    { text: "Test Beta", point: { x: 104, y: 102 } },
    { text: "Test Gama", point: { x: 220, y: 100 } },
  ], { limit: 2 });
  assert.deepEqual(selected.map(({ text }) => text), ["Test Alfa", "Test Gama"]);
});
