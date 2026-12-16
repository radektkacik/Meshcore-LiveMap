import assert from "node:assert/strict";
import test from "node:test";
import { addWinterTerrainLayers, resolveWinterLayerOptions, winterLayerStateKey } from "../src/winter-layers.js";

test("winter layer switches resolve from storage, URL previews and defaults", () => {
  assert.deepEqual(resolveWinterLayerOptions(), { relief: true, contours: true });
  assert.deepEqual(resolveWinterLayerOptions({
    storedRelief: "false", storedContours: "true",
  }), { relief: false, contours: true });
  assert.deepEqual(resolveWinterLayerOptions({
    storedRelief: "true", storedContours: "true", params: new URLSearchParams("winterDetail=0"),
  }), { relief: false, contours: false });
  assert.deepEqual(resolveWinterLayerOptions({
    storedRelief: "false", storedContours: "false", params: new URLSearchParams("winterDetail=1"),
  }), { relief: true, contours: true });
  assert.deepEqual(resolveWinterLayerOptions({
    storedRelief: "false", storedContours: "false",
    params: new URLSearchParams("winterRelief=1&winterContours=1"),
  }), { relief: true, contours: true });
  assert.deepEqual(resolveWinterLayerOptions({
    storedRelief: "invalid", storedContours: null,
  }), { relief: true, contours: true });
  assert.equal(winterLayerStateKey({ relief: true, contours: false }), "r-");
  assert.equal(winterLayerStateKey({ relief: true, contours: true }), "rc");
});

test("terrain layers can be added independently and stay below roads", () => {
  const style = () => ({
    sources: {},
    layers: [
      { id: "background", type: "background" },
      { id: "road", type: "line" },
    ],
  });
  const reliefOnly = style();
  assert.equal(addWinterTerrainLayers(reliefOnly, { relief: true, contours: false, theme: "dark" }), true);
  assert.equal(reliefOnly.sources["meshcore-winter-dem"].encoding, "terrarium");
  assert.deepEqual(reliefOnly.layers.map(layer => layer.id), ["background", "meshcore-winter-relief", "road"]);
  assert.equal(reliefOnly.layers[1].paint["hillshade-shadow-color"], "#101b27");

  const contoursOnly = style();
  let called = null;
  assert.equal(addWinterTerrainLayers(contoursOnly, {
    relief: false,
    contours: true,
    theme: "light",
    addContours: (target, source, theme) => {
      called = { target, source, theme };
      return { id: "contours", type: "line", source: "meshcore-winter-contours" };
    },
  }), true);
  assert.equal(called.target, contoursOnly);
  assert.equal(called.source, "meshcore-winter-dem");
  assert.equal(called.theme, "light");
  assert.deepEqual(contoursOnly.layers.map(layer => layer.id), ["background", "contours", "road"]);
  assert.equal(contoursOnly.layers.some(layer => layer.type === "hillshade"), false);

  const both = style();
  addWinterTerrainLayers(both, {
    relief: true,
    contours: true,
    addContours: () => ({ id: "contours", type: "line" }),
  });
  assert.deepEqual(both.layers.map(layer => layer.id), ["background", "meshcore-winter-relief", "contours", "road"]);

  const none = style();
  assert.equal(addWinterTerrainLayers(none, { relief: false, contours: false }), false);
  assert.deepEqual(none.sources, {});
  assert.equal(none.layers.length, 2);
});
