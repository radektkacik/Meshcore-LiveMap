import assert from "node:assert/strict";
import test from "node:test";
import { buildActivityMapItems, createActivityMapLayer } from "../src/activity-map-layer.js";

const nodes = [
  { public_key: "a".repeat(64), name: "Alfa", lat: 50, lon: 14, relay_count_24h: 10, advert_count_24h: 5 },
  { public_key: "b".repeat(64), name: "Beta", lat: 51, lon: 15, relay_count_24h: 0, advert_count_24h: 4 },
  { public_key: "c".repeat(64), name: "Bez polohy", lat: 0, lon: 0, relay_count_24h: 9, advert_count_24h: 1 },
];
const observers = [
  { id: "o1", name: "Observer One", iata: "PRG", packetsLastHour: 8, last_seen: "2026-12-17T11:50:00Z" },
  { id: "o2", name: "Observer Two", iata: "PED", packet_count: 3, packetsLastHour: null, last_seen: "2026-12-15T00:00:00Z" },
];
const position = observer => observer.iata === "PRG" ? { lat: 50.1, lon: 14.4 } : { lat: 50.01, lon: 15.7 };

test("activity map items normalize relay traffic, node activity and observers", () => {
  const traffic = buildActivityMapItems({ mode: "traffic", nodes });
  assert.equal(traffic.items.length, 1);
  assert.equal(traffic.items[0].label, "Alfa");
  assert.equal(traffic.items[0].weight, 10);
  assert.equal(traffic.items[0].ratio, 1);

  const activity = buildActivityMapItems({ mode: "nodes", nodes });
  assert.equal(activity.items.length, 2);
  assert.deepEqual(activity.items.map(item => item.weight), [15, 4]);
  assert.equal(activity.maxWeight, 15);

  const observersResult = buildActivityMapItems({
    mode: "observers",
    observers,
    observerPosition: position,
    observerHealth: observer => observer.iata === "PRG" ? "online" : "offline",
  });
  assert.equal(observersResult.items.length, 2);
  assert.equal(observersResult.items[0].weight, 8);
  assert.equal(observersResult.items[1].weight, 3);
  assert.equal(observersResult.maxWeight, 8);
});

test("activity map layer replaces markers and removes itself when switched off", () => {
  const markers = [];
  const layer = {
    cleared: 0,
    addTo(map) { map.layers.add(this); return this; },
    clearLayers() { this.cleared += 1; markers.length = 0; },
  };
  const map = {
    layers: new Set(),
    hasLayer(value) { return this.layers.has(value); },
    removeLayer(value) { this.layers.delete(value); },
  };
  const L = {
    layerGroup: () => layer,
    canvas: options => options,
    circleMarker(latlng, options) {
      const marker = {
        latlng,
        options,
        addTo() { markers.push(marker); return marker; },
        bindTooltip(text) { marker.tooltip = text; return marker; },
      };
      return marker;
    },
  };
  const summaries = [];
  const controller = createActivityMapLayer({
    L,
    map,
    state: { nodeByKey: new Map(nodes.map(node => [node.public_key, node])), observers },
    observerPosition: position,
    observerHealth: () => "online",
    onSummary: summary => summaries.push(summary),
  });
  controller.setMode("traffic");
  assert.equal(markers.length, 1);
  assert.equal(markers[0].options.fillColor, "#246fc4");
  assert.equal(map.hasLayer(layer), true);
  assert.match(markers[0].tooltip, /Alfa/);
  assert.deepEqual(summaries.at(-1), { mode: "traffic", count: 1, maxWeight: 10 });
  controller.setMode("observers");
  assert.equal(markers.length, 2);
  assert.equal(markers[0].options.fillColor, "#d18a1f");
  controller.setMode("");
  assert.equal(markers.length, 0);
  assert.equal(map.hasLayer(layer), false);
  assert.equal(summaries.at(-1).mode, "");
});
