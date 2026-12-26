import { expect } from "@playwright/test";
import sharp from "sharp";
import { test } from "./fixtures.js";

test.use({ markerPreview: true });

test.use({ launchOptions: { args: ["--enable-unsafe-swiftshader"] } });

const center = "&lat=49.98&lon=14.92&z=9";
const emptyStyle = {
  version: 8,
  sources: {},
  layers: [{ id: "background", type: "background", paint: { "background-color": "#e1eadf" } }],
};
const nodeKey = "AA11".repeat(16);
const observer = {
  id: nodeKey,
  name: "Test Observer",
  iata: "PRG",
  last_seen: "2026-06-15T12:00:00Z",
  packet_count: 120,
  packetsLastHour: 12,
  uptime_secs: 7200,
};
const approximateObserver = {
  id: "CC33".repeat(16),
  name: "Airport Observer",
  iata: "PED",
  last_seen: "2026-06-15T12:00:00Z",
  packet_count: 20,
  packetsLastHour: 2,
};

function mercatorY(lat) {
  const radians = lat * Math.PI / 180;
  return (1 - Math.log(Math.tan(Math.PI / 4 + radians / 2)) / Math.PI) / 2;
}

function project(lat, lon) {
  const world = 256 * Math.pow(2, 9);
  return {
    x: 1440 / 2 + (lon - 14.92) / 360 * world,
    y: 900 / 2 + (mercatorY(lat) - mercatorY(49.98)) * world,
  };
}

async function clipPixels(page, point, radius = 5) {
  const screenshot = await page.screenshot({
    clip: {
      x: Math.round(point.x - radius),
      y: Math.round(point.y - radius),
      width: radius * 2,
      height: radius * 2,
    },
  });
  const { data, info } = await sharp(screenshot).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data, info };
}

test("maplibre marker preview draws visible nodes and observers over Leaflet hit testing", async ({ page, app }) => {
  await page.clock.install({ time: new Date("2026-06-15T12:00:00Z") });
  await page.route("https://tiles.openfreemap.org/styles/liberty", route => route.fulfill({ json: emptyStyle }));
  await page.route("**/beta/api/observers*", route => route.fulfill({
    json: { observers: [observer, approximateObserver] },
  }));
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.goto(app.origin + "/beta/?base=vector&markerRenderer=maplibre&observers=1&preview=0" + center);
  const map = page.locator("#map");
  await expect(map).toHaveClass(/webgl-markers-active/);
  await expect(map.locator(".maplibregl-canvas")).toBeVisible();
  await expect.poll(async () => page.evaluate(() => {
    let painted = 0;
    for (const canvas of document.querySelectorAll("#map canvas")) {
      const ctx = canvas.getContext("2d");
      if (!ctx) continue;
      const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
      for (let index = 3; index < data.length; index += 4) {
        if (data[index]) {
          painted += 1;
          break;
        }
      }
    }
    return painted;
  }), { timeout: 5000 }).toBe(0);

  const beta = project(49.98, 14.92);
  await expect.poll(async () => {
    const { data, info } = await clipPixels(page, beta);
    let green = 0;
    for (let i = 0; i < data.length; i += info.channels) {
      if (data[i + 1] > data[i] + 35 && data[i + 1] > data[i + 2] + 12) green += 1;
    }
    return green;
  }, { timeout: 5000 }).toBeGreaterThan(0);

  const airport = project(50.0134, 15.7386);
  const brightAtAirport = async () => {
    const { data, info } = await clipPixels(page, airport);
    let mint = 0;
    for (let i = 0; i < data.length; i += info.channels) {
      if (data[i + 1] > data[i] + 20 && data[i + 1] > data[i + 2] + 8 && data[i + 1] > 235) mint += 1;
    }
    return mint;
  };
  await expect.poll(brightAtAirport, { timeout: 5000 }).toBeGreaterThan(0);

  await page.mouse.click(airport.x, airport.y);
  const observerPopup = page.locator(".observer-popup").last();
  await expect(observerPopup).toBeVisible();
  await expect(observerPopup).toContainText("Airport Observer");
  await observerPopup.locator(".leaflet-popup-close-button").click();
  await expect(page.locator(".observer-popup")).toHaveCount(0);

  await page.locator("#observers-toggle").uncheck();
  await expect.poll(brightAtAirport, { timeout: 5000 }).toBe(0);
  await expect(map).toHaveClass(/webgl-markers-active/);

  await page.mouse.click(beta.x, beta.y);
  const nodePopup = page.locator(".node-popup").last();
  await expect(nodePopup).toBeVisible();
  await expect(nodePopup).toContainText("Test Beta");
  expect(errors).toEqual([]);
});

test("maplibre marker preview clusters nearby nodes and leaves the Leaflet canvas empty", async ({ page, app }) => {
  await page.clock.install({ time: new Date("2026-06-15T12:00:00Z") });
  await page.route("https://tiles.openfreemap.org/styles/liberty", route => route.fulfill({ json: emptyStyle }));
  await page.route("**/beta/api/nodes*", route => route.fulfill({
    json: {
      nodes: [
        { name: "Cluster Alfa", public_key: "AA11".repeat(16), lat: 49.98, lon: 14.92, role: "repeater",
          last_seen: "2026-06-15T12:00:00Z", hash_size: 2 },
        { name: "Cluster Beta", public_key: "BB22".repeat(16), lat: 49.982, lon: 14.922, role: "companion",
          last_seen: "2026-06-15T12:00:00Z", hash_size: 2 },
        { name: "Far Gama", public_key: "CC33".repeat(16), lat: 49.98, lon: 15.5, role: "room",
          last_seen: "2026-06-15T12:00:00Z", hash_size: 2 },
      ],
    },
  }));
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.goto(app.origin + "/beta/?base=vector&markerRenderer=maplibre&labels=1&preview=0" + center);
  const map = page.locator("#map");
  await expect(map).toHaveClass(/webgl-markers-active/);
  const beta = project(49.98, 14.92);
  await expect.poll(async () => {
    const { data, info } = await clipPixels(page, beta, 8);
    let clusterPixels = 0;
    for (let i = 0; i < data.length; i += info.channels) {
      if (data[i + 2] > data[i + 1] + 15 && data[i + 2] > data[i] + 50) clusterPixels += 1;
    }
    return clusterPixels;
  }, { timeout: 5000 }).toBeGreaterThan(0);
  await expect(map.locator(".node-label")).toHaveCount(2);
  await expect(map.locator(".node-label").first()).toContainText(/Cluster Alfa|Far Gama/);
  await expect(map.locator(".node-label")).toContainText(["Cluster Alfa", "Far Gama"]);
  expect(errors).toEqual([]);
});

test("marker preview falls back to Leaflet canvas on a raster base", async ({ page, app }) => {
  await page.clock.install({ time: new Date("2026-06-15T12:00:00Z") });
  await page.route("https://tile.openstreetmap.org/**", route => route.fulfill({
    contentType: "image/svg+xml",
    body: '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="#e1eadf"/></svg>',
  }));
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.goto(app.origin + "/beta/?base=osm&markerRenderer=maplibre&preview=0" + center);
  const map = page.locator("#map");
  await expect(map).not.toHaveClass(/webgl-markers-active/);
  const beta = project(49.98, 14.92);
  await expect.poll(async () => {
    const { data, info } = await clipPixels(page, beta);
    let green = 0;
    for (let i = 0; i < data.length; i += info.channels) {
      if (data[i + 1] > data[i] + 35 && data[i + 1] > data[i + 2] + 12) green += 1;
    }
    return green;
  }, { timeout: 5000 }).toBeGreaterThan(0);
  await page.mouse.click(beta.x, beta.y);
  await expect(page.locator(".node-popup").last()).toContainText("Test Beta");
  expect(errors).toEqual([]);
});
