import assert from "node:assert/strict";
import test from "node:test";
import {
  createMapLibreMarkerPreview,
  markerPreviewIds,
  observerApproxPolygon,
} from "../src/maplibre-marker-preview.js";

const nodes = {
  type: "FeatureCollection",
  features: [{
    type: "Feature",
    properties: { fillColor: "#3b91d9", strokeColor: "#202a33", radius: 7, strokeWidth: 1 },
    geometry: { type: "Point", coordinates: [14.43, 50.08] },
  }],
};
const observers = { type: "FeatureCollection", features: [] };

function createFakeMap() {
  const sources = new Map();
  const layers = new Map();
  const calls = { setData: 0, repaints: 0 };
  const options = new Map();
  let styleLoaded = false;
  const gl = {
    getSource(id) { return sources.get(id); },
    addSource(id, sourceOptions) {
      options.set(id, sourceOptions);
      sources.set(id, {
        data: sourceOptions.data,
        setData(data) {
          calls.setData += 1;
          this.data = data;
        },
        async getClusterExpansionZoom() { return 11; },
      });
    },
    addLayer(layer) { layers.set(layer.id, layer); },
    getLayer(id) { return layers.get(id); },
    isStyleLoaded() { return styleLoaded; },
    triggerRepaint() { calls.repaints += 1; },
    project: () => ({ x: 100, y: 200 }),
    queryRenderedFeatures: () => [],
  };
  return {
    gl,
    sources,
    layers,
    options,
    calls,
    setStyleLoaded(value) { styleLoaded = value; },
  };
}

test("observer approximate anchor polygon is a closed 25 km ring", () => {
  const feature = observerApproxPolygon(50, 14);
  assert.equal(feature.geometry.type, "Polygon");
  const ring = feature.geometry.coordinates[0];
  assert.equal(ring.length, 49);
  assert.deepEqual(ring.at(-1), ring[0]);
  assert.ok(ring[0][1] > 50.2);
  assert.ok(Math.abs(ring[0][0] - 14) < 0.01);
  assert.ok(ring.every(([lon, lat]) => Math.abs(lon - 14) < 0.5 && Math.abs(lat - 50) < 0.3));
});

test("marker preview waits for the map style and uploads each collection only when changed", () => {
  const fake = createFakeMap();
  let currentMap = fake.gl;
  const preview = createMapLibreMarkerPreview({ getMap: () => currentMap });
  assert.equal(preview.update({ enabled: true, nodes, observers }), false);
  assert.equal(fake.sources.size, 0);

  fake.setStyleLoaded(true);
  assert.equal(preview.refresh(), true);
  assert.equal(fake.sources.get(markerPreviewIds.nodeSource).data, nodes);
  assert.equal(fake.sources.get(markerPreviewIds.observerSource).data, observers);
  assert.equal(fake.options.get(markerPreviewIds.nodeSource).cluster, true);
  assert.deepEqual([...fake.layers.keys()], [
    markerPreviewIds.observerFill,
    markerPreviewIds.observerLine,
    markerPreviewIds.nodeClusterLayer,
    markerPreviewIds.nodeLayer,
    markerPreviewIds.observerPoint,
  ]);
  assert.deepEqual(fake.layers.get(markerPreviewIds.nodeClusterLayer).filter, ["has", "point_count"]);
  assert.deepEqual(fake.layers.get(markerPreviewIds.nodeLayer).filter, ["!", ["has", "point_count"]]);
  assert.equal(fake.layers.get(markerPreviewIds.nodeLayer).paint["circle-radius"][0], "get");
  assert.equal(fake.layers.get(markerPreviewIds.observerFill).type, "fill");
  assert.equal(fake.layers.get(markerPreviewIds.observerFill).paint["fill-color"], "#078e62");
  assert.equal(fake.layers.get(markerPreviewIds.observerLine).paint["line-color"], "#078e62");
  assert.equal(fake.layers.get(markerPreviewIds.observerLine).paint["line-dasharray"].join(","), "4,7");
  assert.equal(fake.calls.setData, 0);
  const repaints = fake.calls.repaints;
  assert.equal(preview.refresh(), true);
  assert.equal(fake.calls.setData, 0);
  assert.equal(fake.calls.repaints, repaints);

  const nextNodes = { type: "FeatureCollection", features: [] };
  preview.update({ enabled: true, nodes: nextNodes, observers });
  assert.equal(fake.sources.get(markerPreviewIds.nodeSource).data, nextNodes);
  assert.equal(fake.calls.setData, 1);
  assert.equal(fake.calls.repaints, repaints + 1);

  currentMap = undefined;
  assert.equal(preview.refresh(), false);
  const second = createFakeMap();
  second.setStyleLoaded(true);
  currentMap = second.gl;
  preview.update({ enabled: true, nodes: nextNodes, observers });
  assert.equal(second.sources.size, 2);
  assert.equal(second.layers.size, 5);
  assert.equal(preview.update({ enabled: false, nodes: nextNodes, observers }), false);
});

test("cluster click expands a clustered node through the shared view callback", async () => {
  const fake = createFakeMap();
  const targets = [];
  const preview = createMapLibreMarkerPreview({
    getMap: () => fake.gl,
    onClusterZoom: target => targets.push(target),
  });
  fake.setStyleLoaded(true);
  preview.update({ enabled: true, nodes, observers });
  fake.gl.queryRenderedFeatures = () => [{ properties: { cluster_id: 4 } }];
  assert.equal(preview.clusterClick({ latlng: { lat: 50, lng: 14 } }), true);
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.deepEqual(targets, [{ lat: 50, lon: 14, zoom: 11 }]);
  fake.gl.queryRenderedFeatures = () => [];
  assert.equal(preview.clusterClick({ latlng: { lat: 50, lng: 14 } }), false);
});
