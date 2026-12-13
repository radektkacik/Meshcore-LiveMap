import assert from "node:assert/strict";
import test from "node:test";
import { CZ_REGIONS, regionCodeAt, regionName } from "../src/cz-regions.js";

const cities = [
  ["Praha", 50.087, 14.421, "PR"],
  ["Brno", 49.195, 16.606, "JM"],
  ["Ostrava", 49.820, 18.262, "MO"],
  ["Plzeň", 49.738, 13.373, "PL"],
  ["České Budějovice", 48.974, 14.474, "JC"],
  ["Liberec", 50.767, 15.056, "LI"],
  ["Hradec Králové", 50.209, 15.832, "KR"],
  ["Pardubice", 50.034, 15.781, "PA"],
  ["Jihlava", 49.396, 15.591, "VY"],
  ["Olomouc", 49.594, 17.251, "OL"],
  ["Zlín", 49.226, 17.667, "ZL"],
  ["Karlovy Vary", 50.231, 12.872, "KA"],
  ["Ústí nad Labem", 50.661, 14.053, "US"],
  ["Mladá Boleslav", 50.411, 14.903, "ST"],
];

test("every Czech region has a unique code and both labels", () => {
  assert.equal(CZ_REGIONS.length, 14);
  assert.equal(new Set(CZ_REGIONS.map(({ code }) => code)).size, 14);
  for (const region of CZ_REGIONS) {
    assert.match(region.code, /^[A-Z]{2}$/);
    assert.ok(region.cs);
    assert.ok(region.en);
  }
  assert.equal(regionName("PR", "cs-CZ"), "Praha");
  assert.equal(regionName("PR", "en-GB"), "Prague");
  assert.equal(regionName("XX", "cs-CZ"), "");
});

test("regional capitals resolve to their region and foreign points stay outside", () => {
  for (const [name, lat, lon, code] of cities) {
    assert.equal(regionCodeAt(lat, lon), code, name);
  }
  assert.equal(regionCodeAt(48.1486, 17.1077), null, "Bratislava");
  assert.equal(regionCodeAt(51.05, 13.74), null, "Dresden");
  assert.equal(regionCodeAt(48.208, 16.373), null, "Vienna");
  assert.equal(regionCodeAt(null, 14.4), null);
  assert.equal(regionCodeAt(50.08, "invalid"), null);
});
