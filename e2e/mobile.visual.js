import { expect } from "@playwright/test";
import { test } from "./fixtures.js";

test.use({ previewMode: "2" });

test("mobile map and touch controls", async ({ map }, info) => {
  await expect(map.locator("#connection-dot")).toHaveClass(/online/);
  // Leaflet must see a positioned container even before external CSS arrives.
  expect(await map.locator("#map").evaluate(el => el.style.position)).toBe("absolute");

  async function capture(name) {
    const { width, height } = map.viewportSize();
    await expect(map.locator("#map")).toHaveCSS("width", width + "px");
    await expect(map.locator("#map")).toHaveCSS("height", height + "px");
    await expect(map.locator(".leaflet-tile-loaded").first()).toHaveCSS("opacity", "1");
    const options = { animations: "disabled", scale: "css" };
    await map.screenshot({ ...options, path: info.outputPath(name + ".png") });
    if (process.env.VISUAL === "1") {
      await expect(map).toHaveScreenshot(name + ".png", {
        ...options,
        maxDiffPixelRatio: process.env.CI ? 0.02 : 0,
      });
    }
    expect(await map.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(map.viewportSize().width);
  }

  await capture("map");
  await expect(map.locator("#preview-status-toggle")).toBeHidden();
  let right = 0;
  for (const selector of ["#hud-toggle", "#preview-search-toggle", "#settings-toggle"]) {
    const control = map.locator(selector);
    await expect(control).toBeInViewport({ ratio: 1 });
    const box = await control.boundingBox();
    expect(box.x).toBeGreaterThanOrEqual(right);
    right = box.x + box.width;
  }
  const searchToggle = map.locator("#preview-search-toggle");
  const search = map.locator("#node-search");
  await expect(search).toBeHidden();
  await searchToggle.tap();
  await expect(search).toBeFocused();
  await expect(map.locator("#preview-search-dot")).toBeHidden();
  await search.fill("Test Alfa");
  await expect(map.locator("#search-results")).toContainText("Test Alfa");
  await capture("search");
  await search.fill("");
  await map.locator("#map").tap({ position: { x: 10, y: 210 } });
  await expect(search).toBeHidden();
  await map.locator("#hud-toggle").tap();
  await expect(map.locator("#hud")).toBeInViewport({ ratio: 1 });
  await capture("menu");
  await map.locator("#hud-toggle").tap();
  await map.locator("#preview-quick-actions #theme-toggle").tap();
  await expect(map.locator("html")).toHaveAttribute("data-theme", "dark");
  await capture("dark");
  const { width, height } = map.viewportSize();
  await map.setViewportSize({ width: height, height: width });
  await capture("landscape");
});
