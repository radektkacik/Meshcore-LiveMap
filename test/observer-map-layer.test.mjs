import assert from "node:assert/strict";
import test from "node:test";
import {
  createObserverMapLayer,
  groupObservers,
  observerClusterPopupHtml,
  observerHealth,
  observerHealthColor,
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

test("observer map layer renders approximate circles, single markers and clusters", () => {
  const added = [];
  let cleared = 0;
  let scheduled = 0;
  function chainable(options) {
    const layer = {
      options,
      addTo(target) { target.layers.push(layer); added.push(layer); return layer; },
      bindTooltip() { return layer; },
      bindPopup() { return layer; },
      on() { return layer; },
      openPopup() {},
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
  const layer = { layers: [], clearLayers() { cleared += 1; this.layers = []; } };
  const state = {
    nodeByKey,
    observers: [
      exact,
      approximate,
      { ...approximate, id: "D".repeat(64), name: "Second Airport" },
    ],
  };
  const controller = createObserverMapLayer({
    L, state, layer, scheduleMarkers: () => { scheduled += 1; },
  });
  controller.render();
  assert.equal(cleared, 1);
  assert.equal(scheduled, 1);
  assert.equal(layer.layers.length, 3);
  assert.equal(layer.layers[0].options.kind, "circleMarker");
  assert.equal(layer.layers[0].options.className, "observer-circle-marker");
  assert.equal(layer.layers[1].options.kind, "circle");
  assert.equal(layer.layers[1].options.className, "observer-approx-circle");
  assert.equal(layer.layers[2].options.kind, "marker");
  assert.equal(layer.layers[2].options.icon.className, "observer-cluster-icon");
  assert.equal(layer.layers[2].options.icon.html, "<span>2</span>");
});
