import assert from "node:assert/strict";
import test from "node:test";
import { createMapLayers } from "../src/map-layers.js";

function createFakeLeaflet() {
  const map = {
    layers: new Set(),
    panes: new Map(),
    containerClasses: new Set(),
    hasLayer(layer) { return this.layers.has(layer); },
    removeLayer(layer) { this.layers.delete(layer); },
    createPane(name) {
      if (!this.panes.has(name)) this.panes.set(name, { style: {} });
    },
    getPane(name) { return this.panes.get(name); },
    getContainer() {
      const classes = this.containerClasses;
      return {
        classList: {
          contains: value => classes.has(value),
          toggle: (value, next) => {
            if (next) classes.add(value);
            else classes.delete(value);
          },
        },
      };
    },
  };
  const originalCalls = [];
  function makeLayer() {
    return {
      children: [],
      addTo(layerMap) {
        layerMap.layers.add(this);
        this.map = layerMap;
        return this;
      },
      clearLayers() { this.children = []; },
    };
  }
  const L = {
    layerGroup: makeLayer,
    tileLayer: () => { throw new Error("not used"); },
    canvas(options) {
      return {
        type: "canvas",
        options,
        _fillStroke(ctx, layer) {
          originalCalls.push({ ctx, layer });
        },
      };
    },
    svg(options) { return { type: "svg", options }; },
    Canvas: {
      prototype: {
        _fillStroke(ctx, layer) {
          originalCalls.push({ ctx, layer });
        },
      },
    },
  };
  return { L, map, originalCalls };
}

test("map layers create panes, layer groups and route renderers", () => {
  const { L, map } = createFakeLeaflet();
  const layers = createMapLayers({ L, map });
  assert.equal(layers.nodeLayer.map, map);
  assert.equal(layers.routeLayer.map, map);
  assert.equal(layers.companionTraceLayer.map, map);
  assert.equal(layers.selectedRouteLayer.map, map);
  assert.equal(layers.snrLabelLayer.map, map);
  assert.equal(layers.nodeLabelLayer.map, map);
  assert.equal(layers.healthLayer.map, map);
  assert.equal(layers.observerLayer.map, undefined);
  assert.equal(layers.neighborLayer.map, undefined);
  assert.equal(map.layers.size, 7);
  assert.deepEqual(map.panes.get("snrLabelPane").style, { zIndex: "450", pointerEvents: "none" });
  assert.deepEqual(map.panes.get("observerPane").style, { zIndex: "590" });
  assert.deepEqual(map.panes.get("activityMapPane").style, { zIndex: "610" });
  assert.deepEqual(layers.routeRenderer.options, { padding: 0.3, tolerance: 8 });
  assert.deepEqual(layers.routeSvgRenderer.options, { padding: 0.3 });
  assert.equal(layers.routeRenderer._dashOffset, 0);

  layers.setRouteLayerVisible(false);
  layers.setSelectedRouteLayerVisible(false);
  assert.equal(map.layers.has(layers.routeLayer), false);
  assert.equal(map.layers.has(layers.selectedRouteLayer), false);
  layers.setRouteLayerVisible(true);
  layers.setSelectedRouteLayerVisible(true);
  assert.equal(map.layers.has(layers.routeLayer), true);
  assert.equal(map.layers.has(layers.selectedRouteLayer), true);
  layers.setObserverLayerVisible(true);
  assert.equal(map.layers.has(layers.observerLayer), true);
  layers.setObserverLayerVisible(false);
  assert.equal(map.layers.has(layers.observerLayer), false);
  layers.setNeighborLayerVisible(true);
  assert.equal(map.layers.has(layers.neighborLayer), true);
  layers.setNeighborLayerVisible(false);
  assert.equal(map.layers.has(layers.neighborLayer), false);
});

test("route renderer applies the shared dash offset and respects the WebGL hit-target skip", () => {
  const { L, map, originalCalls } = createFakeLeaflet();
  const layers = createMapLayers({ L, map });
  const routeRenderer = layers.routeRenderer;
  routeRenderer._dashOffset = -4;
  const ctx = { lineDashOffset: 0 };
  const dashed = { options: { dashArray: "6 10", routeTrimOffset: 12 } };
  routeRenderer._fillStroke(ctx, dashed);
  assert.equal(ctx.lineDashOffset, 8);
  const solid = { options: {} };
  routeRenderer._fillStroke(ctx, solid);
  assert.equal(ctx.lineDashOffset, 0);
  assert.equal(originalCalls.length, 2);

  const hitMarker = { options: { webglHitOnly: true } };
  L.Canvas.prototype._fillStroke(ctx, hitMarker);
  assert.equal(originalCalls.length, 3);
  map.containerClasses.add("webgl-markers-active");
  L.Canvas.prototype._fillStroke(ctx, hitMarker);
  assert.equal(originalCalls.length, 3);
  const route = { options: { dashArray: "6 10" } };
  L.Canvas.prototype._fillStroke(ctx, route);
  assert.equal(originalCalls.length, 4);
});
