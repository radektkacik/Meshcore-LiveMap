import { expect } from "@playwright/test";
import { test, sendPacket } from "./fixtures.js";

for (const width of [1440, 390]) {
  test.describe("viewport " + width, () => {
    test.use({ viewport: { width, height: width === 390 ? 844 : 900 } });
    test("map and controls", async ({ map }, info) => {
      await expect(map.locator("#map.leaflet-container")).toBeVisible();
      await expect(map.locator(".leaflet-tile-loaded").first()).toHaveCSS("opacity", "1");
      if (width === 390) await map.locator("#hud-toggle").click();
      await expect(map.locator("#node-list-toggle")).toBeVisible();
      await expect(map.locator("#data-stale")).toBeHidden();
      if (process.env.VISUAL === "1") {
        await expect(map).toHaveScreenshot("map-" + width + ".png");
      } else {
        await map.screenshot({ path: info.outputPath("map.png"), animations: "disabled" });
      }
      await map.locator("#node-list-toggle").click();
      await expect(map.locator(".node-list-open")).toHaveCount(2);
      await map.locator("#node-list-close").click();
    });
  });
}

test("filters, telemetry and node detail", async ({ map }) => {
  await map.locator("#node-list-toggle").click();
  await map.locator("#node-list-role").selectOption("repeater");
  await expect(map.locator(".node-list-open")).toHaveCount(1);
  await map.locator(".node-list-open").click();
  const detail = map.getByRole("dialog", { name: "Test Alfa" });
  await expect(detail).toBeVisible();
  await expect(detail).toContainText("4,12 V");
  await expect(detail).toContainText("23,0 °C");
  await expect(detail).toContainText("TEST-1.2");
});

test("node list notices disappear after opening and stay hidden after reload", async ({ map }) => {
  const toggleDot = map.locator("#node-list-toggle-new-dot");
  const regionDot = map.locator("#node-list-region-new-dot");
  await expect(toggleDot).toBeVisible();
  await map.locator("#node-list-toggle").click();
  await expect(toggleDot).toBeHidden();
  await expect(regionDot).toBeHidden();
  expect(await map.evaluate(() => localStorage.getItem("meshcoreNodeListRegionSeen"))).toBe("1");
  await map.reload();
  await expect(toggleDot).toBeHidden();
  await expect(regionDot).toBeHidden();
});

test("statistics notices disappear after opening and stay hidden after reload", async ({ map }) => {
  const toggleDot = map.locator("#stats-toggle-new-dot");
  const metricDot = map.locator("#usefulness-change-new-dot");
  await expect(toggleDot).toBeVisible();
  await map.locator("#stats-toggle").click();
  await expect(toggleDot).toBeHidden();
  await expect(metricDot).toBeHidden();
  expect(await map.evaluate(() => localStorage.getItem("meshcore.usefulnessChangeSeen"))).toBe("1");
  await map.locator("#stats-close").click();
  await map.reload();
  await expect(toggleDot).toBeHidden();
  await expect(metricDot).toBeHidden();
});

test("statistics and language switch", async ({ map }) => {
  await map.locator("#stats-toggle").click();
  await expect(map.locator("#network-summary")).toContainText("456");
  await map.locator("#stats-close").click();
  await map.locator("#lang-toggle").click();
  await expect(map.locator("html")).toHaveAttribute("lang", "en");
  await expect(map.locator("#stats-toggle-label")).toHaveText("Statistics");
});

test("packet history and search", async ({ map }) => {
  await map.locator("#activity-toggle").click();
  await map.locator("#activity-history").click();
  const feed = map.locator("#route-feed");
  await expect(feed).toContainText("Test Alfa");
  await map.locator("#history-search").fill("missing");
  await expect(feed).not.toContainText("Test Alfa");
  await map.locator("#history-search").fill("ABCDEF01");
  await expect(feed).toContainText("Test Beta");
});

test("partial statistics are marked until a successful retry", async ({ map }) => {
  await map.route("**/beta/api/stats", route => route.fulfill({
    json: { packetsLastHour: 42, partial: true },
  }), { times: 1 });
  await map.reload();
  const rate = map.locator("#packet-rate");
  await expect(rate).toHaveText("42");
  await expect(rate).toHaveClass(/metric-stale/);
  await map.clock.fastForward(61_000);
  await expect(rate).toHaveText("123");
  await expect(rate).not.toHaveClass(/metric-stale/);
});

for (const animation of ["canvas", "svg"]) {
  test.describe(animation, () => {
    test.use({ animation });
    test("native SSE reconnect and subsequent route", async ({ map, app }) => {
      const [first] = app.streams;
      first.end();
      await expect(map.locator("#connection-label")).toHaveText("Čekám na živé pakety…");
      await expect(map.locator("#connection-dot")).toHaveClass(/online/);
      const [next] = app.streams;
      expect(next).not.toBe(first);
      await map.locator("#activity-toggle").click();
      sendPacket(next);
      await expect(map.locator("#route-feed [data-packet-hash=ABCDEF02]")).toContainText("Test Alfa");
      if (animation === "svg") {
        await expect(map.locator(".route-svg-path").first()).toHaveAttribute("d", /L/);
      }
    });
  });
}
