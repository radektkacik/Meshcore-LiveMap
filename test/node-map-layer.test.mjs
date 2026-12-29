import assert from "node:assert/strict";
import test from "node:test";
import {
  createNodeMapLayer,
  nodeMarkerStyle,
  nodeStackRank,
} from "../src/node-map-layer.js";

const NOW = Date.parse("2026-06-15T12:00:00Z");
const OLD_NODE = { role: "repeater", first_seen: "2026-06-01T00:00:00Z" };
const NEW_NODE = { role: "companion", first_seen: "2026-06-14T12:00:00Z" };

test("node marker styles cover roles, new nodes and ranking tiers", () => {
  assert.deepEqual(nodeMarkerStyle(OLD_NODE, null, NOW), {
    radius: 7,
    color: "#202a33",
    fillColor: "#3b91d9",
    fillOpacity: 1,
    opacity: 1,
    weight: 1,
  });
  assert.equal(nodeMarkerStyle({ ...OLD_NODE, role: "room" }, null, NOW).radius, 6);
  assert.equal(nodeMarkerStyle({ ...OLD_NODE, role: "sensor" }, null, NOW).fillColor, "#ab5cc8");
  assert.equal(nodeMarkerStyle(OLD_NODE, "top", NOW).fillColor, "#df5064");
  assert.equal(nodeMarkerStyle(OLD_NODE, "second", NOW).fillColor, "#efa438");
  const fresh = nodeMarkerStyle(NEW_NODE, null, NOW);
  assert.equal(fresh.color, "#f59e0b");
  assert.equal(fresh.weight, 3);
  assert.equal(nodeStackRank({ tier: "top", node: { role: "repeater" } }), 0);
  assert.equal(nodeStackRank({ tier: "second", node: { role: "room" } }), 12);
  assert.equal(nodeStackRank({ tier: null, node: { role: "companion" } }), 21);
});

function createFakeL() {
  const calls = { stopPropagation: 0, popupDisable: 0 };
  function chainable(layer) {
    layer.handlers = {};
    layer.addTo = (target) => {
      target.addLayer(layer);
      return layer;
    };
    layer.bindTooltip = (content, options) => {
      layer.tooltip = { content, options };
      layer.tooltipContent = content;
      return layer;
    };
    layer.bindPopup = (content, options) => {
      layer.popup = { content, options };
      return layer;
    };
    layer.on = (type, handler) => {
      layer.handlers[type] = handler;
      return layer;
    };
    layer.off = (type, handler) => {
      if (handler && layer.handlers[type] === handler) delete layer.handlers[type];
      return layer;
    };
    layer.setLatLng = (latlng) => {
      layer.latlng = latlng;
    };
    layer.setTooltipContent = (content) => {
      layer.tooltipContent = content;
    };
    layer.setStyle = (style) => {
      layer.style = style;
      layer.styleCalls = (layer.styleCalls || 0) + 1;
    };
    layer.closePopup = () => {};
    layer.openPopup = () => {};
    layer.bringToFront = () => {};
    layer.bringToBack = () => {};
    layer.isPopupOpen = () => false;
    layer.getLatLng = () => layer.latlng;
    return layer;
  }
  const L = {
    circleMarker(latlng, options) {
      return chainable({ kind: "circleMarker", latlng, options });
    },
    marker(latlng, options) {
      const marker = chainable({ kind: "marker", latlng, options, icon: options.icon });
      marker.iconCalls = 0;
      marker.setIcon = (icon) => {
        marker.iconCalls += 1;
        marker.icon = icon;
      };
      return marker;
    },
    divIcon: options => options,
    DomEvent: {
      stopPropagation() { calls.stopPropagation += 1; },
      disableClickPropagation() { calls.popupDisable += 1; },
      disableScrollPropagation() { calls.popupDisable += 1; },
    },
  };
  return { L, calls };
}

function createLayer() {
  const items = new Set();
  return {
    items,
    addLayer(layer) { items.add(layer); return this; },
    removeLayer(layer) { items.delete(layer); return this; },
    clearLayers() { items.clear(); },
    hasLayer(layer) { return items.has(layer); },
  };
}

test("node map layer owns markers, updates, stacking, membership and health badges", () => {
  const { L, calls } = createFakeL();
  const layer = createLayer();
  const healthLayer = createLayer();
  const state = {
    healthOnly: true,
    nodeMarkers: [],
    nodeMarkerByKey: new Map(),
  };
  let inBounds = true;
  let refreshed = 0;
  let popupOpened = 0;
  let clicked = 0;
  const map = {
    getBounds: () => ({ pad: () => ({ contains: () => inBounds }) }),
  };
  const key = "A".repeat(64);
  const node = {
    ...OLD_NODE,
    public_key: key,
    lat: 50.08,
    lon: 14.43,
    name: "Alfa",
    health: {
      batteryStatus: "ok",
      batteryMv: 4120,
      batteryType: "liion",
      batteryCells: 1,
      voltageSource: "ina",
      temperatureC: 21.5,
    },
  };
  const controller = createNodeMapLayer({
    L,
    map,
    state,
    layer,
    healthLayer,
    now: () => NOW,
    isActive: () => true,
    passesFilters: candidate => candidate.enabled !== false,
    tooltipContent: candidate => `tip:${candidate.name}`,
    popupContent: entry => `popup:${entry.node.name}`,
    onPopupOpen: () => { popupOpened += 1; },
    onClick: () => { clicked += 1; },
    afterRefresh: () => { refreshed += 1; },
    healthSnapshot: candidate => ({
      health: candidate.health,
      battery: candidate.health?.batteryMv ?? null,
      temperature: candidate.health?.temperatureC ?? null,
    }),
    healthStatus: candidate => candidate.health?.batteryStatus || "none",
    healthSampleText: () => "",
    locale: () => "cs-CZ",
  });

  const entry = controller.add(node);
  assert.equal(entry.shown, true);
  assert.equal(state.nodeMarkers.length, 1);
  assert.equal(state.nodeMarkerByKey.get(key), entry);
  assert.equal(layer.hasLayer(entry.marker), true);
  assert.equal(entry.marker.options.className, "node-circle-marker");
  assert.equal(entry.marker.tooltipContent(), "tip:Alfa");
  assert.equal(entry.marker.popup.content(), "popup:Alfa");
  entry.marker.handlers.popupopen({ popup: { getElement: () => ({}) } });
  assert.equal(popupOpened, 1);
  assert.equal(calls.popupDisable, 2);
  entry.marker.handlers.click({});
  assert.equal(clicked, 1);
  assert.equal(calls.stopPropagation, 1);

  assert.equal(healthLayer.items.size, 1);
  assert.equal(entry.healthMarker.icon.className, "node-health-map-icon");
  assert.match(entry.healthMarker.icon.html, /node-health-ring ok/);
  assert.match(entry.healthMarker.icon.html, /100%/);
  assert.match(entry.healthMarker.icon.html, /Odhad nabití: 100 %/);
  assert.match(entry.healthMarker.icon.html, /4,12 V/);
  assert.deepEqual(entry.healthMarker.icon.iconAnchor, [18, 18]);
  assert.deepEqual(entry.healthMarker.icon.iconSize, [36, 36]);
  assert.equal(entry.healthMarker.iconCalls, 0);

  node.lat = 50.1;
  node.name = "Alfa 2";
  node.health.batteryStatus = "warn";
  node.health.batteryMv = 3500;
  controller.refreshPresentation(entry);
  assert.deepEqual(entry.marker.latlng, [50.1, 14.43]);
  assert.equal(entry.marker.tooltipContent(), "tip:Alfa 2");
  assert.deepEqual(entry.healthMarker.latlng, [50.1, 14.43]);
  assert.match(entry.healthMarker.icon.html, /node-health-ring warn/);
  assert.match(entry.healthMarker.icon.html, /28%/);
  assert.equal(entry.healthMarker.iconCalls, 1);
  controller.refreshPresentation(entry);
  assert.equal(entry.healthMarker.iconCalls, 1);
  assert.equal(refreshed, 2);

  const styleCalls = entry.marker.styleCalls || 0;
  controller.applyStyle(entry, "top");
  assert.equal(entry.tier, "top");
  assert.equal(entry.marker.style.fillColor, "#df5064");
  assert.equal(entry.marker.styleCalls, styleCalls + 1);
  controller.applyStyle(entry, "top");
  assert.equal(entry.marker.styleCalls, styleCalls + 1);

  inBounds = false;
  controller.applyMembership();
  assert.equal(layer.hasLayer(entry.marker), false);
  assert.equal(entry.shown, false);
  controller.reveal(entry);
  assert.equal(layer.hasLayer(entry.marker), true);
  assert.equal(entry.shown, true);

  state.healthOnly = false;
  controller.syncHealthBadges();
  assert.equal(healthLayer.items.size, 0);
  assert.equal(entry.healthMarker, null);

  controller.remove(entry);
  assert.equal(layer.hasLayer(entry.marker), false);
  assert.equal(state.nodeMarkers.length, 0);
  assert.equal(state.nodeMarkerByKey.has(key), false);
});
