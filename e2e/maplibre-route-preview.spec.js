import { expect } from "@playwright/test";
import { performance } from "node:perf_hooks";
import sharp from "sharp";
import { test, sendPacket } from "./fixtures.js";

test.use({ launchOptions: { args: ["--enable-unsafe-swiftshader"] } });

const center = "&lat=50.030026&lon=14.675&z=9";
const emptyStyle = {
  version: 8,
  sources: {},
  layers: [{ id: "background", type: "background", paint: { "background-color": "#e1eadf" } }],
};

for (const renderer of ["canvas", "maplibre"]) {
  test(`${renderer} renders the live and archived route over the same base`, async ({ page, app }) => {
    await page.clock.install({ time: new Date("2026-06-15T12:00:00Z") });
    await page.route("https://tiles.openfreemap.org/styles/liberty", route => route.fulfill({ json: emptyStyle }));
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.goto(app.origin + "/beta/?base=vector&anim=canvas&routeRenderer=" + renderer + "&preview=0" + center);
    const map = page.locator("#map");
    await expect(map.locator(".maplibregl-canvas")).toBeVisible();
    await expect(page.locator("#health-only-count")).toHaveText(/1\s*\/\s*2/);
    await expect.poll(() => app.streams.size).toBe(1);
    const bounds = await map.boundingBox();
    let attempt = 0;
    const offsets = [0, -3, 3, -6, 6];
    const clickRoute = () => page.mouse.click(bounds.x + bounds.width / 2,
      bounds.y + bounds.height / 2 + offsets[attempt++ % offsets.length]);
    const popup = page.locator(".route-popup-content:visible").last();

    const clip = {
      x: Math.round(bounds.x + bounds.width / 2 - 20),
      y: Math.round(bounds.y + bounds.height / 2 - 12),
      width: 40, height: 24,
    };
    async function routeVisible() {
      const screenshot = await page.screenshot({ clip });
      const { data, info } = await sharp(screenshot).removeAlpha().raw().toBuffer({ resolveWithObject: true });
      for (let i = 0; i < data.length; i += info.channels) {
        if (data[i + 2] > data[i] + 30 && data[i + 2] > data[i + 1] + 12) return true;
      }
      return false;
    }
    async function openRenderedRoute() {
      await expect.poll(async () => {
        await clickRoute();
        return popup.isVisible();
      }, { intervals: [20, 40, 80], timeout: 5000 }).toBe(true);
      await expect(popup).toContainText("Test Alfa");
    }

    expect(await routeVisible()).toBe(false);
    const start = performance.now();
    sendPacket([...app.streams][0]);
    await expect.poll(routeVisible, { intervals: [20, 40, 80], timeout: 5000 }).toBe(true);
    console.log(`${renderer} first visible route sample in ${Math.round(performance.now() - start)} ms`);
    if (renderer === "maplibre") {
      await openRenderedRoute();
      await popup.locator(".route-popup-close").click();
      await expect(popup).toHaveCount(0);
    }

    await page.locator('[data-window-ms="300000"]').evaluate(button => button.click());
    await expect.poll(routeVisible, { intervals: [20, 40, 80], timeout: 5000 }).toBe(true);
    if (renderer === "maplibre") await openRenderedRoute();
    expect(errors).toEqual([]);
  });
}

test("maplibre dashes move only while route animation is enabled", async ({ page, app }) => {
  await page.clock.install({ time: new Date("2026-06-15T12:00:00Z") });
  await page.route("https://tiles.openfreemap.org/styles/liberty", route => route.fulfill({ json: emptyStyle }));
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.goto(app.origin + "/beta/?base=vector&anim=canvas&routeRenderer=maplibre&preview=0" + center);
  const map = page.locator("#map");
  await expect(map.locator(".maplibregl-canvas")).toBeVisible();
  await expect.poll(() => app.streams.size).toBe(1);
  const bounds = await map.boundingBox();
  const clip = {
    x: Math.round(bounds.x + bounds.width / 2 - 20),
    y: Math.round(bounds.y + bounds.height / 2 - 12),
    width: 40, height: 24,
  };
  async function routeVisible() {
    const screenshot = await page.screenshot({ clip });
    const { data, info } = await sharp(screenshot).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    for (let i = 0; i < data.length; i += info.channels) {
      if (data[i + 2] > data[i] + 30 && data[i + 2] > data[i + 1] + 12) return true;
    }
    return false;
  }
  sendPacket([...app.streams][0]);
  await expect.poll(routeVisible, { intervals: [20, 40, 80], timeout: 5000 }).toBe(true);

  const movingA = await page.screenshot({ clip });
  await page.clock.runFor(750);
  const movingB = await page.screenshot({ clip });
  expect(Buffer.compare(movingA, movingB)).not.toBe(0);

  await page.locator("#animation-toggle").uncheck();
  await expect(page.locator("#animation-toggle")).not.toBeChecked();
  await page.clock.runFor(100);
  const pausedA = await page.screenshot({ clip });
  await page.clock.runFor(750);
  const pausedB = await page.screenshot({ clip });
  expect(Buffer.compare(pausedA, pausedB)).toBe(0);
  expect(errors).toEqual([]);
});
