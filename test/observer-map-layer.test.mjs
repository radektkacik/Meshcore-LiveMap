import assert from "node:assert/strict";
import test from "node:test";
import {
  createObserverMapLayer,
  groupObservers,
  observerClusterPopupHtml,
  observerHealth,
  observerHealthColor,
  observerLayerVisible,
  observerPopupHtml,
  observerPosition,
} from "../src/observer-map-layer.js";

const nodeKey = "A".repeat(64);
const nodeByKey = new Map([[nodeKey, { lat: 50.08, lon: 14.43 }]]);
const exact = {
  id: nodeKey, name: "Exact Observer", iata: "PRG",
  last_seen: "2026-06-15T12:00:00Z", packet_count: 10, packetsLastHour: 4, uptime_secs: 7200,
};
const approximate = {
  id: "B".repeat(64), name: "Airport Observer", iata: "PED",
  last_seen: "2026-06-15T00:00:00Z", packet_count: 2, packetsLastHour: 0, uptime_secs: 172800,
};

test("observer layer follows the observer toggle and active node filters", () => {
  assert.equal(observerLayerVisible({ showObservers: true }), true);
  assert.equal(observerLayerVisible({ showObservers: false }), false);
  assert.equal(observerLayerVisible({ showObservers: true, healthOnly: true }), false);
  assert.equal(observerLayerVisible({ showObservers: true, photosOnly: true }), false);
  assert.equal(observerLayerVisible({ showObservers: true, inactiveOnly: true }), false);
  assert.equal(observerLayerVisible({ showObservers: true, watchedOnly: true }), false);
  assert.equal(observerLayerVisible({ showObservers: true, healthOnly: false, photosOnly: false }), true);
});

test("observer positions, health and grouping come from the shared model", () => {
  assert.deepEqual(observerPosition(exact, nodeByKey), { lat: 50.08, lon: 14.43, approx: false });
  const airport = observerPosition(approximate, nodeByKey);
  assert.equal(airport.approx, true);
  assert.equal(airport.lat, 50.0134);
  assert.equal(observerPosition({ id: "C", iata: "BAD" }, nodeByKey), null);
  const now = Date.parse("2026-06-15T12:10:00Z");
  assert.equal(observerHealth(exact, now), "online");
  assert.equal(observerHealth(approximate, now), "stale");
  assert.equal(observerHealth({ last_seen: "2026-06-01T00:00:00Z" }, now), "offline");
  assert.equal(observerHealth({ last_seen: "2026-06-13T12:00:00Z" }, now), "offline");
  assert.equal(observerHealthColor("online"), "#2e9b63");
  assert.equal(observerHealthColor("stale"), "#d18a1f");
  assert.equal(observerHealthColor("offline"), "#8a8f8c");
  const same = { ...approximate, id: "D".repeat(64) };
  const groups = groupObservers([exact, approximate, same], nodeByKey);
  assert.equal(groups.length, 2);
  assert.equal(groups[0].observers.length, 1);
  assert.equal(groups[1].observers.length, 2);
  assert.equal(groups[1].position.approx, true);
});

test("observer popup and cluster cards include details", () => {
  const position = { lat: 50.0134, lon: 15.7386, approx: true };
  const single = observerPopupHtml(approximate, position);
  assert.match(single, /Airport Observer/);
  assert.match(single, /2 d 0 h/);
  const cluster = observerClusterPopupHtml([approximate, { ...approximate, name: "Second Airport" }], position);
  assert.match(cluster, /observer-cluster-card/);
  assert.match(cluster, /Airport Observer/);
  assert.match(cluster, /Second Airport/);
  assert.match(cluster, /≈ PED · 2 observery/);
});

test("observer map layer renders approximate rings, single markers and clusters", () => {
  const added = [];
  let cleared = 0;
  let scheduled = 0;
  function chainable(options) {
    const layer = {
      popupOpened: false,
      options,
      addTo(target) { target.layers.push(layer); added.push(layer); return layer; },
      bindTooltip() { return layer; },
      bindPopup() { return layer; },
      on() { return layer; },
      openPopup() { layer.popupOpened = true; },
    };
    return layer;
  }
  const L = {
    circle: (_latlng, options) => chainable({ kind: "circle", ...options }),
    circleMarker: (_latlng, options) => chainable({ kind: "circleMarker", ...options }),
    marker: (_latlng, options) => chainable({ kind: "marker", ...options }),
    divIcon: options => options,
    DomEvent: {
      stopPropagation() {},
      disableClickPropagation() {},
      disableScrollPropagation() {},
    },
  };
  const map = {
    handlers: {},
    on(type, handler) { this.handlers[type] = handler; },
    hasLayer: () => true,
    latLngToContainerPoint(latlng) { return { x: latlng.lon * 10, y: latlng.lat * 10 }; },
  };
  const layer = { layers: [], clearLayers() { cleared += 1; this.layers = []; } };
  const state = {
    nodeByKey,
    observers: [
      exact,
      approximate,
      { ...approximate, id: "D".repeat(64), name: "Second Airport" },
    ],
    showObservers: true,
  };
  const controller = createObserverMapLayer({
    L, map, state, layer, scheduleMarkers: () => { scheduled += 1; },
  });
  controller.render();
  assert.equal(cleared, 1);
  assert.equal(scheduled, 1);
  assert.equal(layer.layers.length, 2);
  assert.equal(layer.layers[0].options.kind, "circleMarker");
  assert.equal(layer.layers[0].options.className, "observer-circle-marker");
  assert.equal(layer.layers[0].options.radius, 11);
  assert.equal(layer.layers[0].options.color, "#078e62");
  assert.equal(layer.layers[0].options.weight, 1.4);
  assert.equal(layer.layers[0].options.fillColor, "#7bd6b0");
  assert.equal(layer.layers[0].options.pane, "observerPane");
  assert.equal(layer.layers[1].options.kind, "circleMarker");
  assert.equal(layer.layers[1].options.className, "observer-circle-marker observer-cluster-marker");
  assert.equal(layer.layers[1].options.radius, 11);
  assert.equal(layer.layers[1].options.color, "#078e62");
  assert.equal(layer.layers[1].options.weight, 1.4);
  assert.equal(layer.layers[1].options.fillColor, "#7bd6b0");
  assert.equal(layer.layers[1].options.fillOpacity, 0.28);
  assert.equal(layer.layers[1].options.dashArray, "3 3");
  assert.equal(layer.layers[1].options.pane, "observerPane");
  assert.equal(layer.layers[1].options.icon, undefined);
  assert.equal(layer.layers.some((entry) => entry.options.kind === "circle"), false);

  layer.layers = [];
  const approximateOnly = createObserverMapLayer({
    L,
    map,
    state: { nodeByKey, observers: [approximate], showObservers: true },
    layer,
    scheduleMarkers: () => { scheduled += 1; },
  });
  approximateOnly.render();
  assert.equal(layer.layers.length, 1);
  assert.equal(layer.layers[0].options.kind, "circleMarker");
  assert.equal(layer.layers[0].options.radius, 11);
  assert.equal(layer.layers[0].options.color, "#078e62");
  assert.equal(layer.layers[0].options.fillColor, "#7bd6b0");
  assert.equal(layer.layers[0].options.weight, 1.4);
  assert.equal(layer.layers[0].options.fillOpacity, 0.28);
  assert.equal(layer.layers[0].options.dashArray, "3 3");
  assert.equal(layer.layers[0].options.pane, "observerPane");
  assert.equal(typeof map.handlers.click, "function");
  const approximatePoint = observerPosition(approximate, nodeByKey);
  map.handlers.click({ containerPoint: { x: approximatePoint.lon * 10, y: approximatePoint.lat * 10 } });
  assert.equal(layer.layers[0].popupOpened, true);
});
