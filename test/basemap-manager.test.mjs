import assert from "node:assert/strict";
import test from "node:test";
import {
  VECTOR_BASE_STYLES,
  createBasemapManager,
  resolveInitialBaseLayer,
} from "../src/basemap-manager.js";
import { keys as settingKeys } from "../src/settings.js";

function createSettings(initial = {}) {
  const values = new Map(Object.entries(initial));
  return {
    values,
    get: key => values.get(key) ?? null,
    set: (key, value) => values.set(key, String(value)),
  };
}

function createFakeL() {
  const created = [];
  return {
    created,
    L: {
      tileLayer(url, options) {
        const layer = {
          url,
          options,
          type: "raster",
          addTo(map) {
            this.map = map;
            map.layers.add(this);
            return this;
          },
        };
        created.push(layer);
        return layer;
      },
    },
  };
}

function createFakeMap() {
  return {
    layers: new Set(),
    added: [],
    removed: [],
    removeLayer(layer) {
      this.removed.push(layer);
      this.layers.delete(layer);
    },
  };
}

function winterStyle() {
  return {
    sources: {},
    layers: [
      { id: "background", type: "background", paint: { "background-color": "#fff" } },
      { id: "landcover_wood", type: "fill", "source-layer": "landcover", paint: { "fill-color": "#000" } },
      { id: "water", type: "fill", "source-layer": "water", paint: { "fill-color": "#00f" } },
      { id: "park_outline", type: "line", "source-layer": "park" },
      { id: "road", type: "line", "source-layer": "transportation" },
      { id: "building", type: "fill-extrusion", "source-layer": "building" },
      {
        id: "place_label", type: "symbol", "source-layer": "place",
        layout: { "text-field": "{name}", "text-size": 10, "text-transform": "uppercase" },
        paint: { "text-color": "#656565", "icon-opacity": 0.7 },
      },
      { id: "water_label", type: "symbol", "source-layer": "water_name", layout: { "text-field": "{name}" } },
      { id: "road_label", type: "symbol", "source-layer": "transportation_name", layout: { "text-field": "{name}", "text-size": 10 } },
      ...["place_city", "place_town", "place_village", "place_suburb", "place_other",
        "label_city", "label_town", "label_village", "label_other"].map(id => ({
        id, type: "symbol", "source-layer": "place", layout: { "text-field": "{name}" },
      })),
      { id: "arrow", type: "symbol", layout: { "icon-image": "oneway" } },
    ],
  };
}

function createHarness({ beta = true, theme = "light", settings = createSettings(), fetchStyle, loadMapLibreLayer } = {}) {
  const fakeL = createFakeL();
  const map = createFakeMap();
  const changes = [];
  const applied = [];
  const stylesFetched = [];
  const maplibreLayers = [];
  const manager = createBasemapManager({
    L: fakeL.L,
    map,
    beta,
    settingsStore: settings,
    getTheme: () => theme,
    onActiveKeyChange: (key, previous) => changes.push([key, previous]),
    onLayerApplied: () => applied.push(manager.getCurrentLayer()),
    fetchStyle: fetchStyle || (async (url) => {
      stylesFetched.push(url);
      return { ok: true, json: async () => winterStyle() };
    }),
    importWinterContours: async () => ({
      addWinterContours: (style) => [
        { id: "meshcore-winter-contours", type: "line", source: "meshcore-winter-contours" },
        { id: "meshcore-winter-contour-labels", type: "symbol", source: "meshcore-winter-contours" },
      ],
    }),
    loadMapLibreLayer: loadMapLibreLayer || (async () => (options) => {
      const layer = {
        options,
        type: "vector",
        addTo(layerMap) {
          this.map = layerMap;
          layerMap.layers.add(this);
          return this;
        },
        getMaplibreMap: () => ({ options }),
      };
      maplibreLayers.push(layer);
      return layer;
    }),
  });
  return { manager, settings, map, fakeL, changes, applied, stylesFetched, maplibreLayers };
}

test("initial base layer defaults to winter and respects URL and explicit stored choices", () => {
  assert.equal(resolveInitialBaseLayer({ params: new URLSearchParams("base=winter"), beta: true }), "winter");
  assert.equal(resolveInitialBaseLayer({ storedBase: "versatiles", theme: "light" }), "winter");
  assert.equal(resolveInitialBaseLayer({
    params: new URLSearchParams("base=winter"), storedBase: "vector", beta: false,
  }), "winter");
  assert.equal(resolveInitialBaseLayer({ storedBase: "winter", beta: false }), "winter");
  assert.equal(resolveInitialBaseLayer({ storedBase: "dark", theme: "light" }), "winter");
  assert.equal(resolveInitialBaseLayer({ storedBase: "dark", theme: "dark" }), "dark");
  assert.equal(resolveInitialBaseLayer({ theme: "dark" }), "winter");
  assert.equal(resolveInitialBaseLayer({}), "winter");
  assert.equal(resolveInitialBaseLayer({ storedBase: "osm" }), "winter");
  assert.equal(resolveInitialBaseLayer({ storedBase: "osm", explicit: true }), "osm");
  assert.equal(resolveInitialBaseLayer({ params: new URLSearchParams("base=osm"), storedBase: "winter" }), "osm");
});

test("basemap manager switches raster and vector layers, persists choice and caches the same view", async () => {
  const { manager, settings, map, fakeL, changes, applied, stylesFetched, maplibreLayers } = createHarness();
  assert.equal(manager.getActiveKey(), "winter");
  await manager.setBaseLayer("osm");
  assert.equal(fakeL.created.length, 1);
  assert.equal(fakeL.created[0].url, "https://tile.openstreetmap.org/{z}/{x}/{y}.png");
  assert.equal(fakeL.created[0].options.maxZoom, 19);
  assert.equal(settings.get(settingKeys.baseLayer), "osm");
  assert.equal(applied.length, 1);
  await manager.setBaseLayer("osm");
  assert.equal(fakeL.created.length, 1);
  assert.equal(applied.length, 1);
  assert.equal(changes.at(-1)[0], "osm");

  await manager.setBaseLayer("winter");
  assert.equal(stylesFetched.length, 1);
  assert.equal(stylesFetched[0], VECTOR_BASE_STYLES.vector.light);
  assert.equal(maplibreLayers.length, 1);
  const winter = maplibreLayers[0];
  const place = winter.options.style.layers.find(layer => layer.id === "place_label");
  assert.equal(place.paint["text-color"], "#656565");
  assert.equal(place.layout["text-size"], 10);
  assert.equal(winter.options.pixelRatio, 1);
  assert.equal(winter.options.fadeDuration, 0);
  assert.equal(winter.options.padding, 0.05);
  assert.equal(winter.options.updateInterval, 34);
  assert.equal(winter.options.style.layers[0].paint["background-color"], "#f4f6f7");
  assert.equal(winter.options.style.layers[1].paint["fill-color"], "#dce9e4");
  assert.equal(winter.options.style.layers.some(layer => layer.type === "fill-extrusion"), false);
  assert.equal(winter.options.style.sources["meshcore-winter-dem"].encoding, "terrarium");
  assert.ok(winter.options.style.layers.some(layer => layer.id === "meshcore-winter-relief"));
  assert.ok(winter.options.style.layers.some(layer => layer.id === "meshcore-winter-contours"));
  assert.ok(winter.options.style.layers.some(layer => layer.id === "meshcore-winter-contour-labels"));
  assert.equal(map.removed.length, 1);
  assert.equal(settings.get(settingKeys.baseLayer), "winter");
  assert.equal(manager.getMaplibreMap().options, winter.options);

  await manager.setBaseLayer("vector");
  assert.equal(maplibreLayers.length, 2);
  assert.equal(maplibreLayers[1].options.style, VECTOR_BASE_STYLES.vector.light);
  assert.equal(map.layers.size, 1);
});

test("winter option changes reapply the active winter style and persist flags", async () => {
  const { manager, settings, stylesFetched, maplibreLayers } = createHarness();
  await manager.setBaseLayer("winter");
  await manager.updateWinterOptions({ relief: false, contours: true });
  assert.equal(manager.getWinterOptions().relief, false);
  assert.equal(manager.getWinterOptions().contours, true);
  assert.equal(settings.get(settingKeys.winterRelief), "false");
  assert.equal(settings.get(settingKeys.winterContours), "true");
  assert.equal(stylesFetched.length, 2);
  const contoursOnly = maplibreLayers.at(-1).options.style;
  assert.equal(contoursOnly.layers.some(layer => layer.id === "meshcore-winter-relief"), false);
  assert.equal(contoursOnly.layers.some(layer => layer.id === "meshcore-winter-contours"), true);

  await manager.setBaseLayer("osm");
  await manager.updateWinterOptions({ relief: true, contours: false });
  assert.equal(settings.get(settingKeys.winterRelief), "true");
  assert.equal(settings.get(settingKeys.winterContours), "false");
});

test("basemap switch failure restores the previous layer and key", async () => {
  const fakeL = createFakeL();
  const map = createFakeMap();
  const settings = createSettings();
  const manager = createBasemapManager({
    L: fakeL.L,
    map,
    beta: true,
    settingsStore: settings,
    getTheme: () => "light",
    fetchStyle: async () => ({ ok: true, json: async () => winterStyle() }),
    loadMapLibreLayer: async () => {
      throw new Error("WebGL unavailable");
    },
  });
  await manager.setBaseLayer("osm");
  const previous = manager.getCurrentLayer();
  await assert.rejects(() => manager.setBaseLayer("vector"), /WebGL unavailable/);
  assert.equal(manager.getActiveKey(), "osm");
  assert.equal(settings.get(settingKeys.baseLayer), "osm");
  assert.equal(manager.getCurrentLayer(), previous);
  assert.equal(map.layers.size, 1);
});

test("returning to the already displayed raster invalidates a pending winter style", async () => {
  let complete;
  const { manager, settings } = createHarness({
    fetchStyle: () => new Promise(resolve => { complete = resolve; }),
  });
  await manager.setBaseLayer("osm");
  const raster = manager.getCurrentLayer();

  const winter = manager.setBaseLayer("winter");
  await manager.setBaseLayer("osm");
  complete({ ok: true, json: async () => winterStyle() });
  await winter;

  assert.equal(manager.getActiveKey(), "osm");
  assert.equal(manager.getCurrentLayer(), raster);
  assert.equal(settings.get(settingKeys.baseLayer), "osm");
});

test("reverting winter options cancels an outstanding style change", async () => {
  let complete;
  let loads = 0;
  const { manager } = createHarness({
    fetchStyle: () => ++loads === 1
      ? Promise.resolve({ ok: true, json: async () => winterStyle() })
      : new Promise(resolve => { complete = resolve; }),
  });
  await manager.setBaseLayer("winter");
  const original = manager.getCurrentLayer();
  const options = manager.getWinterOptions();
  const updating = manager.updateWinterOptions({ ...options, relief: !options.relief });
  await manager.updateWinterOptions(options);
  complete({ ok: true, json: async () => winterStyle() });
  await updating;

  assert.deepEqual(manager.getWinterOptions(), options);
  assert.equal(manager.getCurrentLayer(), original);
});

test("winter map uses the dark style and dark palette with relief and contour labels", async () => {
  const { manager, stylesFetched, maplibreLayers } = createHarness({ theme: "dark" });
  await manager.setBaseLayer("winter");
  assert.equal(stylesFetched[0], VECTOR_BASE_STYLES.vector.dark);
  const style = maplibreLayers.at(-1).options.style;
  const byId = (id) => style.layers.find((layer) => layer.id === id);
  assert.equal(byId("background").paint["background-color"], "#212d37");
  assert.equal(byId("water").paint["fill-color"], "#253f59");
  assert.equal(byId("landcover_wood").paint["fill-color"], "#2c413d");
  const place = byId("place_label");
  assert.equal(place.paint["text-color"], "#d2dce5");
  assert.equal(place.paint["text-halo-color"], "#101b27");
  assert.equal(place.paint["text-halo-width"], 1.5);
  assert.equal(place.paint["icon-opacity"], 0.7);
  assert.equal(place.layout["text-size"], 10);
  assert.equal(place.layout["text-transform"], "none");
  assert.equal(byId("water_label").paint["text-color"], "#b5dfff");
  assert.equal(byId("road_label").layout["text-size"], 11);
  assert.equal(byId("arrow").paint, undefined);
  const relief = byId("meshcore-winter-relief");
  assert.equal(relief.paint["hillshade-shadow-color"], "#101b27");
  assert.equal(relief.paint["hillshade-highlight-color"], "#92a9ba");
});

test("manual base choice is persisted as explicit and overrides the winter default", async () => {
  const settings = createSettings({ [settingKeys.baseLayer]: "osm" });
  const { manager } = createHarness({ settings });
  assert.equal(manager.getActiveKey(), "winter");
  await manager.setBaseLayer("osm");
  assert.equal(manager.getActiveKey(), "osm");
  assert.equal(settings.get(settingKeys.baseLayer), "osm");
  assert.equal(settings.get(settingKeys.baseLayerExplicit), "1");
  const next = createHarness({ settings });
  assert.equal(next.manager.getActiveKey(), "osm");
});

for (const theme of ["light", "dark"]) {
  test(`winter ${theme} reveals smaller settlements as the map zooms in`, async () => {
    const { manager, maplibreLayers } = createHarness({ theme });
    await manager.setBaseLayer("winter");
    const { layers } = maplibreLayers.at(-1).options.style;
    const prefix = theme === "dark" ? "place" : "label";
    const layer = name => layers.find(item => item.id === `${prefix}_${name}`);
    assert.equal(layer("city").minzoom, undefined);
    assert.equal(layer("town").minzoom, 8);
    assert.equal(layer("village").minzoom, 11);
    if (theme === "dark") assert.equal(layer("suburb").minzoom, 12);
    assert.equal(layer("other").minzoom, theme === "dark" ? 13 : 12);
    assert.equal(layer("town").layout["text-field"], "{name}");
  });
}
