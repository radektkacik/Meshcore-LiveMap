import test from "node:test";
import assert from "node:assert/strict";
import { createMapLibreRoutePreview, routeFeatures } from "../src/maplibre-route-preview.js";

const route = {
  id: "sample", color: "#123456", packetType: 9, shownAt: 10,
  snrValues: [null, 8, 999, null],
  points: [
    { lon: 14, lat: 50 }, { lon: 15, lat: 50 },
    { lon: 16, lat: 50, breakBefore: true }, { lon: 17, lat: 50 },
  ],
};
const snrColor = snr => snr === 8 ? "#ff0000" : "#ffffff";

test("MapLibre uses measured TRACE colors and does not bridge an unknown hop", () => {
  const features = routeFeatures(route, { snrColor });
  assert.deepEqual(features.map(({ geometry }) => geometry.coordinates),
    [[[14, 50], [15, 50]], [[16, 50], [17, 50]]]);
  assert.deepEqual(features.map(({ properties }) => properties.color), ["#ff0000", route.color]);
});

test("live erasure removes complete hops while archive retains the full path", () => {
  const options = { erase: true, now: 4010, snrColor };
  const features = routeFeatures(route, options);
  assert.deepEqual(features.map(({ geometry }) => geometry.coordinates), [[[16, 50], [17, 50]]]);
  assert.equal(routeFeatures(route, { ...options, archive: true }).length, 2);
  assert.deepEqual(routeFeatures(route, { ...options, now: 14010 }), []);
});

test("preview only updates GeoJSON when geometry or trimmed hops change", () => {
  let source;
  let updates = 0;
  let lastData;
  const gl = {
    getSource: () => source,
    isStyleLoaded: () => true,
    addSource(id, { data }) {
      lastData = data;
      source = { setData(data) { updates++; lastData = data; } };
    },
    getStyle: () => ({ layers: [] }),
    addLayer() {},
    setPaintProperty() {},
  };
  const preview = createMapLibreRoutePreview({ getMap: () => gl, snrColor });
  const moving = { ...route };
  preview.update([moving], { erase: true, now: 20 });
  preview.update([moving], { erase: true, now: 30 });
  assert.equal(updates, 0);
  preview.update([moving], { erase: true, now: 4010 });
  assert.equal(updates, 1);
  assert.equal(lastData.features.length, 1);
  moving.points = [...moving.points.slice(0, -1), { lon: 18, lat: 50 }];
  preview.update([moving], { erase: true, now: 4020 });
  assert.equal(updates, 2);
  assert.deepEqual(lastData.features[0].geometry.coordinates, [[16, 50], [18, 50]]);
});
