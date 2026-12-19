import assert from "node:assert/strict";
import test from "node:test";
import {
  buildViewParams,
  liveViewUrl,
  mergeLiveViewParams,
  parseRouteWindowParam,
  parseViewParams,
  routeWindowParam,
} from "../src/url-state.js";

test("view params serialize the current map, filters, activity, search and selection", () => {
  const params = buildViewParams({
    lat: 49.817492,
    lon: 15.472962,
    zoom: 8.5,
    roles: ["repeater", "companion", "repeater"],
    sizes: [3, 2, 2],
    lang: "cs",
    base: "winter",
    winterRelief: false,
    winterContours: true,
    preview: "2",
    retention: 30,
    other: false,
    labels: true,
    hide: false,
    animate: true,
    erase: false,
    photos: false,
    health: true,
    healthStatus: "critical",
    healthValues: true,
    healthValue: "voltage",
    inactive: true,
    observers: false,
    watched: true,
    anim: "svg",
    windowMs: 3600000,
    activity: "links",
    query: "  Test Alfa  ",
    packet: "ABCDEF01",
    node: "aa11".repeat(16),
  });
  assert.equal(params.get("lat"), "49.81749");
  assert.equal(params.get("lon"), "15.47296");
  assert.equal(params.get("z"), "8.5");
  assert.equal(params.get("roles"), "repeater,companion");
  assert.equal(params.get("sizes"), "2,3");
  assert.equal(params.get("base"), "winter");
  assert.equal(params.get("winterRelief"), "0");
  assert.equal(params.get("winterContours"), "1");
  assert.equal(params.get("preview"), "2");
  assert.equal(params.get("health"), "1");
  assert.equal(params.get("healthStatus"), "critical");
  assert.equal(params.get("healthValues"), "1");
  assert.equal(params.get("healthValue"), "voltage");
  assert.equal(params.get("watched"), "1");
  assert.equal(params.get("anim"), "svg");
  assert.equal(params.get("window"), "1h");
  assert.equal(params.get("activity"), "links");
  assert.equal(params.get("q"), "Test Alfa");
  assert.equal(params.get("packet"), "abcdef01");
  assert.equal(params.get("node"), "AA11".repeat(16));
});

test("view params omit optional selection and only include health details for telemetry filter", () => {
  const params = buildViewParams({
    preview: null,
    health: false,
    healthStatus: "critical",
    healthValues: true,
    healthValue: "voltage",
    watched: false,
    windowMs: 0,
    activity: "",
    query: "   ",
    base: "osm",
    winterRelief: false,
  });
  assert.equal(params.get("preview"), "0");
  assert.equal(params.get("base"), "osm");
  assert.equal(params.has("winterRelief"), false);
  assert.equal(params.has("healthStatus"), false);
  assert.equal(params.has("healthValues"), false);
  const hiddenValues = buildViewParams({ health: true, healthStatus: "all", healthValues: false });
  assert.equal(hiddenValues.get("healthValues"), "0");
  assert.equal(hiddenValues.has("healthStatus"), false);
  assert.equal(params.has("watched"), false);
  assert.equal(params.has("window"), false);
  assert.equal(params.has("activity"), false);
  assert.equal(params.has("q"), false);
  assert.equal(params.has("packet"), false);
  assert.equal(params.has("node"), false);
});

test("parsing restores view state and preserves compatibility aliases", () => {
  const params = parseViewParams(new URLSearchParams(
    "lat=49.8&lon=15.4&z=9&roles=repeater,unknown&sizes=1,3&preview=classic&base=winter"
    + "&winterRelief=1&winterContours=0&other=0&labels=1&hide=0&animate=1&erase=0"
    + "&photos=1&health=1&healthStatus=warn&healthValues=1&healthValue=voltage"
    + "&inactive=1&observers=0&watched=1&anim=svg&window=15m&activity=snr"
    + "&q=Alfa&packet=ABCDEF01&node=" + "bb22".repeat(16),
  ));
  assert.equal(params.lat, 49.8);
  assert.equal(params.lon, 15.4);
  assert.equal(params.z, 9);
  assert.deepEqual(params.roles, ["repeater", "unknown"]);
  assert.deepEqual(params.sizes, [1, 3]);
  assert.equal(params.preview, "0");
  assert.equal(params.winterRelief, true);
  assert.equal(params.winterContours, false);
  assert.equal(params.health, true);
  assert.equal(params.healthStatus, "warn");
  assert.equal(params.healthValues, true);
  assert.equal(params.healthValue, "voltage");
  assert.equal(params.watched, true);
  assert.equal(params.anim, "svg");
  assert.equal(params.windowMs, 900000);
  assert.equal(params.activity, "snr");
  assert.equal(params.query, "Alfa");
  assert.equal(params.packet, "abcdef01");
  assert.equal(params.node, "BB22".repeat(16));
  assert.equal(parseViewParams(new URLSearchParams("window=live")).windowMs, 0);
  assert.equal(parseViewParams(new URLSearchParams("window=invalid")).windowMs, null);
  assert.equal(parseRouteWindowParam("live"), 0);
  assert.equal(parseRouteWindowParam(null), null);
  assert.equal(routeWindowParam(86400000), "24h");
  assert.equal(routeWindowParam(0), null);
});

test("live URL replaces managed state and preserves LOS, gallery and renderer params", () => {
  const current = new URLSearchParams("gallery=1&galleryNode=AA11&los=1,2,3,4&routeRenderer=maplibre&preview=2&node=OLD&q=old");
  const next = buildViewParams({
    lat: 50,
    lon: 14,
    zoom: 10,
    roles: ["repeater"],
    sizes: [2],
    preview: "2",
    activity: "telemetry",
    query: "new",
  });
  const merged = mergeLiveViewParams(current, next);
  assert.equal(merged.get("gallery"), "1");
  assert.equal(merged.get("galleryNode"), "AA11");
  assert.equal(merged.get("los"), "1,2,3,4");
  assert.equal(merged.get("routeRenderer"), "maplibre");
  assert.equal(merged.get("preview"), "2");
  assert.equal(merged.get("q"), "new");
  assert.equal(merged.has("node"), false);
  const url = liveViewUrl("https://mapa.meshcore.cz/beta/?gallery=1#photo", next);
  assert.equal(url.pathname, "/beta/");
  assert.equal(url.hash, "#photo");
  assert.equal(url.searchParams.get("gallery"), "1");
  assert.equal(url.searchParams.get("lat"), "50.00000");
});
