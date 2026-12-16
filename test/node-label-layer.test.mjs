import assert from "node:assert/strict";
import test from "node:test";
import { createNodeLabelLayer } from "../src/node-label-layer.js";

function createFakeL() {
  const markers = [];
  const L = {
    divIcon(options) { return options; },
    marker(latlng, options) {
      const marker = {
        latlng,
        options,
        element: {
          style: {},
          getBoundingClientRect: options.icon.className.includes("health")
            ? () => ({ left: 0, top: 0, width: 40, height: 18 })
            : undefined,
        },
        addTo(layer) { layer.children.push(marker); markers.push(marker); return marker; },
        getElement() { return this.element; },
      };
      return marker;
    },
  };
  return { L, markers };
}

function createLayer() {
  return {
    children: [],
    clearLayers() { this.children = []; },
    getLayers() { return this.children; },
  };
}

function createMap() {
  return {
    zoom: 11,
    getZoom() { return this.zoom; },
    getBounds() { return { pad: () => ({ contains: () => true }) }; },
    getSize() { return { x: 1000, y: 700 }; },
    latLngToContainerPoint(latlng) {
      if (Array.isArray(latlng) && latlng[0] === 50) return { x: 100, y: 100 };
      return { x: 400, y: 300 };
    },
  };
}

function node(key, lat, lon, name, role = "repeater") {
  return { public_key: key.repeat(64).slice(0, 64), lat, lon, name, role };
}

test("node label layer prioritizes and de-overlaps normal labels", () => {
  const { L } = createFakeL();
  const layer = createLayer();
  const state = {
    showNodeLabels: true,
    healthOnly: false,
    showHealthValues: false,
    nodeMarkers: [
      { node: node("b", 50, 50, "Overlapped Beta"), tier: null, active: true },
      { node: node("a", 50, 50, "Priority Alfa"), tier: "top", active: true },
      { node: node("c", 49, 14, "Far Gama"), tier: null, active: false },
    ],
  };
  const controller = createNodeLabelLayer({
    L,
    map: createMap(),
    state,
    layer,
    passesFilters: () => true,
    healthSnapshot: () => ({}),
    healthStatus: () => "none",
    fontScale: () => 1,
    fontSizeKey: () => "normal",
    locale: () => "cs-CZ",
  });
  controller.rebuild();
  assert.equal(layer.children.length, 2);
  assert.equal(layer.children[0].options.icon.html, "Priority Alfa");
  assert.equal(layer.children[0].options.icon.className, "node-label");
  assert.equal(layer.children[1].options.icon.html, "Far Gama");
  controller.rebuild();
  assert.equal(layer.children.length, 2);
});

test("node label layer renders health values and hides overlaps", async () => {
  const { L, markers } = createFakeL();
  const layer = createLayer();
  const state = {
    showNodeLabels: false,
    healthOnly: true,
    showHealthValues: true,
    nodeMarkers: [
      { node: { ...node("a", 50, 14, "Alfa"), health: true, battery: 4120, temperature: 23, status: "ok" }, tier: null, active: true },
      { node: { ...node("b", 50, 14.1, "Beta"), health: true, battery: 3100, temperature: 41, status: "warn" }, tier: null, active: true },
    ],
  };
  const controller = createNodeLabelLayer({
    L,
    map: createMap(),
    state,
    layer,
    passesFilters: () => true,
    healthSnapshot: n => ({ health: n.health, battery: n.battery, temperature: n.temperature }),
    healthStatus: n => n.status,
    healthValueMode: () => "temperature",
    fontScale: () => 1,
    fontSizeKey: () => "normal",
    locale: () => "cs-CZ",
  });
  controller.rebuild();
  assert.equal(layer.children.length, 2);
  assert.match(layer.children[0].options.icon.html, /23,0 °C/);
  assert.equal(layer.children[0].options.icon.className, "node-label node-label-health");
  assert.match(layer.children[1].options.icon.html, /tone-alert/);
  assert.match(layer.children[1].options.icon.html, /41,0 °C/);
  await new Promise(resolve => setTimeout(resolve, 5));
  assert.equal(markers.some(marker => Number.parseFloat(marker.element.style.marginLeft) !== 0
    || Number.parseFloat(marker.element.style.marginTop) !== 0), true);
});
