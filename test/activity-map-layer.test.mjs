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

test("activity map builds link density, SNR, telemetry and growth overlays", () => {
  const now = Date.parse("2026-12-17T12:00:00Z");
  const richNodes = nodes.map((node, index) => ({
    ...node,
    health: index === 0 ? { batteryMv: 4120, temperatureC: 23 } : { batteryMv: 3900, temperatureC: 2 },
    first_seen: index === 0 ? "2026-12-15T12:00:00Z" : "2026-10-01T12:00:00Z",
  }));
  const links = [{
    a: "A".repeat(64),
    b: "B".repeat(64),
    observations: 12,
    continuity: 0.75,
    snr: { samples: 8, avg: 7.5 },
  }, {
    a: "A".repeat(64),
    b: "C".repeat(64),
    observations: 5,
    continuity: 0.5,
    snr: { samples: 4, avg: 12 },
  }];
  const linkResult = buildActivityMapItems({ mode: "links", nodes: richNodes, links });
  assert.equal(linkResult.items.length, 1);
  assert.equal(linkResult.items[0].kind, "line");
  assert.equal(linkResult.items[0].weight, 12);
  assert.equal(linkResult.items[0].color, "#246fc4");
  assert.equal(linkResult.items[0].from.lat, 50);
  assert.equal(linkResult.items[0].to.lat, 51);
  assert.match(linkResult.items[0].label, /Alfa ↔ Beta/);
  assert.match(linkResult.items[0].detail, /12 pozorování/);
  assert.match(linkResult.items[0].detail, /75,0 %/);

  const snrResult = buildActivityMapItems({ mode: "snr", nodes: richNodes, links });
  assert.equal(snrResult.items.length, 1);
  assert.equal(snrResult.items[0].color, "#246fc4");
  assert.match(snrResult.items[0].detail, /SNR ø 7,5 dB/);
  const strongSnr = buildActivityMapItems({
    mode: "snr",
    nodes: richNodes,
    links: [{ ...links[0], snr: { samples: 4, avg: 12 } }],
  });
  assert.equal(strongSnr.items[0].color, "#078e62");

  const telemetry = buildActivityMapItems({ mode: "telemetry", nodes: richNodes });
  assert.equal(telemetry.items.length, 2);
  assert.equal(telemetry.items[0].color, "#d18a1f");
  assert.equal(telemetry.items[1].color, "#078e62");
  assert.match(telemetry.items[0].detail, /4,12 V/);
  assert.match(telemetry.items[0].detail, /23,0 °C/);

  const growth = buildActivityMapItems({ mode: "growth", nodes: richNodes, now });
  assert.equal(growth.items.length, 2);
  assert.equal(growth.maxWeight, 29);
  assert.equal(growth.items[0].color, "#078e62");
  assert.equal(growth.items[1].color, "#246fc4");
  assert.match(growth.items[0].detail, /2 dní/);
});

test("activity map layer draws weighted links and can refresh loaded links", () => {
  const markers = [];
  const lines = [];
  const layer = {
    addTo(map) { map.layers.add(this); return this; },
    clearLayers() { markers.length = 0; lines.length = 0; },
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
      const marker = { latlng, options, addTo() { markers.push(marker); return marker; }, bindTooltip(text) { marker.tooltip = text; return marker; } };
      return marker;
    },
    polyline(latlngs, options) {
      const line = { latlngs, options, addTo() { lines.push(line); return line; }, bindTooltip(text) { line.tooltip = text; return line; } };
      return line;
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
  controller.setMode("links");
  assert.equal(lines.length, 0);
  controller.setLinks([{ a: "A".repeat(64), b: "B".repeat(64), observations: 12, continuity: 0.75 }]);
  assert.equal(lines.length, 1);
  assert.equal(lines[0].options.color, "#246fc4");
  assert.match(lines[0].tooltip, /Alfa ↔ Beta/);
  assert.deepEqual(summaries.at(-1), { mode: "links", count: 1, maxWeight: 12 });
  controller.setMode("snr");
  assert.equal(lines.length, 0);
  controller.setMode("");
  assert.equal(map.hasLayer(layer), false);
});

test("telemetry markers use a pane above node markers while other modes stay below", () => {
  const markers = [];
  const layer = {
    addTo(map) { map.layers.add(this); return this; },
    clearLayers() { markers.length = 0; },
  };
  const map = {
    layers: new Set(),
    hasLayer(value) { return this.layers.has(value); },
    removeLayer(value) { this.layers.delete(value); },
    getPane: name => name === "activityMapPane" ? { style: {} } : null,
  };
  const L = {
    layerGroup: () => layer,
    canvas: options => options,
    circleMarker(latlng, options) {
      const marker = { latlng, options, addTo() { markers.push(marker); return marker; }, bindTooltip() { return marker; } };
      return marker;
    },
  };
  const richNodes = [{ ...nodes[0], health: { batteryMv: 4120, temperatureC: 23 } }];
  const controller = createActivityMapLayer({
    L,
    map,
    state: { nodeByKey: new Map(richNodes.map(node => [node.public_key, node])), observers },
    observerPosition: position,
    observerHealth: () => "online",
  });
  controller.setMode("telemetry");
  assert.equal(markers.length, 1);
  assert.equal(markers[0].options.renderer.pane, "activityMapPane");
  controller.setMode("traffic");
  assert.equal(markers[0].options.renderer.pane, undefined);
});

test("growth skips unknown and future first sightings", () => {
  const now = Date.parse("2026-12-17T00:00:00Z");
  const input = [undefined, "", null, "invalid", "2027-01-01", "2026-12-16"]
    .map(first_seen => ({ ...nodes[0], first_seen }));
  assert.equal(buildActivityMapItems({ mode: "growth", nodes: input, now }).items.length, 1);
});
