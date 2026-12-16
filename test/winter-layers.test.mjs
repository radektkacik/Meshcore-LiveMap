import assert from "node:assert/strict";
import test from "node:test";
import {
  addWinterTerrainLayers,
  resolveWinterLayerOptions,
  winterContourLabelLayer,
  winterLayerStateKey,
} from "../src/winter-layers.js";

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

test("winter contour labels use available map fonts and theme colors", () => {
  assert.equal(winterContourLabelLayer({ layers: [] }), null);
  const style = {
    glyphs: "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf",
    layers: [
      { id: "background", type: "background" },
      { id: "road-label", type: "symbol", layout: { "text-font": ["Noto Sans Regular"] } },
    ],
  };
  const light = winterContourLabelLayer(style, { theme: "light" });
  assert.equal(light.type, "symbol");
  assert.equal(light["source-layer"], "contours");
  assert.equal(light.minzoom, 13);
  assert.deepEqual(light.filter, ["==", ["get", "level"], 1]);
  assert.deepEqual(light.layout["text-font"], ["Noto Sans Regular"]);
  assert.deepEqual(light.layout["text-field"], ["concat", ["to-string", ["get", "ele"]], " m"]);
  assert.equal(light.layout["symbol-placement"], "line");
  assert.equal(light.layout["text-max-angle"], 45);
  assert.equal(light.paint["text-color"], "#4d5f55");
  const dark = winterContourLabelLayer(style, { theme: "dark" });
  assert.equal(dark.paint["text-color"], "#b8cbc5");
});

test("terrain insertion accepts contour labels and stays above landcover fills", () => {
  const style = {
    sources: {},
    layers: [
      { id: "background", type: "background" },
      { id: "park_outline", type: "line", "source-layer": "park" },
      { id: "landcover_wood", type: "fill", "source-layer": "landcover" },
      { id: "waterway_river", type: "line", "source-layer": "waterway" },
      { id: "water", type: "fill", "source-layer": "water" },
      { id: "aeroway_fill", type: "fill", "source-layer": "aeroway" },
      { id: "aeroway_runway", type: "line", "source-layer": "aeroway" },
      { id: "road", type: "line", "source-layer": "transportation" },
      { id: "place_label", type: "symbol" },
    ],
  };
  addWinterTerrainLayers(style, {
    relief: true,
    contours: true,
    addContours: () => [
      { id: "meshcore-winter-contours", type: "line" },
      { id: "meshcore-winter-contour-labels", type: "symbol" },
    ],
  });
  assert.deepEqual(style.layers.map(layer => layer.id), [
    "background",
    "park_outline",
    "landcover_wood",
    "waterway_river",
    "water",
    "aeroway_fill",
    "meshcore-winter-relief",
    "meshcore-winter-contours",
    "meshcore-winter-contour-labels",
    "aeroway_runway",
    "road",
    "place_label",
  ]);
});
