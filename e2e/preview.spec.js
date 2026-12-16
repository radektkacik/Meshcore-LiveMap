import { expect } from "@playwright/test";
import { sendPacket, test } from "./fixtures.js";

test("preview opt-in mounts the 2.0 shell and updates the time window", async ({ map }) => {
  const base = map.url().split("?")[0];
  await map.goto(base + "?anim=canvas&preview=2");
  await expect(map.locator("#packet-rate")).toHaveText("123");
  await expect(map.locator("html")).toHaveAttribute("data-preview", "2");

  await expect(map.locator("#preview-topbar")).toBeVisible();
  await expect(map.locator("#preview-header-slot .hud-header")).toBeVisible();
  await expect(map.locator("#preview-search-slot .node-search")).toBeVisible();
  await expect(map.locator("#preview-status-slot .status-line")).toBeVisible();
  await expect(map.locator("#preview-nav")).toBeVisible();
  await expect(map.locator("#preview-nav-slot .map-actions")).toBeVisible();
  await expect(map.locator("#preview-nav-slot #node-list-toggle")).toBeVisible();
  await expect(map.locator("#preview-layers-toggle")).toHaveAttribute("aria-expanded", "true");
  await map.locator("#preview-layers-toggle").click();
  await expect(map.locator("#preview-layers-toggle")).toHaveAttribute("aria-expanded", "false");
  await expect(map.locator("#hud")).toBeHidden();
  await map.locator("#preview-layers-toggle").click();
  await expect(map.locator("#hud")).toBeVisible();
  await expect(map.locator("#preview-timeline")).toBeVisible();
  await expect(map.locator(".preview-layer-section")).toHaveCount(4);
  await expect(map.locator('[data-preview-layer-section="base"] summary')).toContainText("Podklad mapy");
  await expect(map.locator('[data-preview-layer-section="nodes"] #node-labels-toggle')).toBeVisible();
  await expect(map.locator('[data-preview-layer-section="routes"] #hide-routes-toggle')).toBeVisible();
  await map.locator('[data-preview-layer-section="legend"] summary').click();
  await expect(map.locator('[data-preview-layer-section="legend"]')).not.toHaveAttribute("open");
  await map.locator('[data-preview-layer-section="legend"] summary').click();
  const timelineBox = await map.locator("#preview-timeline").boundingBox();
  const hudBox = await map.locator("#hud").boundingBox();
  expect(timelineBox.x).toBeGreaterThanOrEqual(hudBox.x);
  expect(timelineBox.x + timelineBox.width).toBeLessThanOrEqual(hudBox.x + hudBox.width + 1);
  await expect(map.locator('#preview-timeline [data-preview-window-ms="0"]')).toHaveClass(/active/);

  await map.locator('[data-preview-window-ms="900000"]').click();
  await expect(map.locator('[data-preview-window-ms="900000"]')).toHaveClass(/active/);
  await expect(map.locator('[data-preview-window-ms="0"]')).not.toHaveClass(/active/);

  await map.locator("#node-list-toggle").click();
  await map.locator(".node-list-open").first().click();
  const detail = map.getByRole("dialog", { name: "Test Alfa" });
  await expect(detail).toBeVisible();
  const detailBox = await detail.boundingBox();
  const panelBox = await map.locator("#hud").boundingBox();
  expect(detailBox.x).toBeGreaterThan(panelBox.x + panelBox.width);
  await map.locator(".node-detail-close").click();
});

test("preview restores the default controls when the viewport becomes narrow", async ({ map }) => {
  const base = map.url().split("?")[0];
  await map.goto(base + "?anim=canvas&preview=2");
  await expect(map.locator("html")).toHaveAttribute("data-preview", "2");
  await map.setViewportSize({ width: 390, height: 844 });
  await expect(map.locator("html")).not.toHaveAttribute("data-preview", "2");
  await expect(map.locator("#preview-topbar")).toBeHidden();
  await expect(map.locator("#preview-nav")).toBeHidden();
  await expect(map.locator(".preview-layer-sections")).toHaveCount(0);
  await expect(map.locator("#hud .node-search")).toBeAttached();
  await expect(map.locator("#hud .map-actions")).toBeAttached();
  const order = await map.evaluate(() => {
    const body = document.querySelector("#hud .hud-body");
    const children = [...body.children];
    return {
      headerFirst: document.querySelector("#hud")?.firstElementChild?.classList.contains("hud-header"),
      statusBeforeMetrics: children.indexOf(document.querySelector(".status-line")) < children.indexOf(document.querySelector(".metrics")),
      searchBeforeActions: children.indexOf(document.querySelector(".node-search")) < children.indexOf(document.querySelector(".map-actions")),
      actionsBeforeBase: children.indexOf(document.querySelector(".map-actions")) < children.indexOf(document.querySelector("#base-layer-buttons")?.closest(".filter-block")),
    };
  });
  expect(order).toEqual({ headerFirst: true, statusBeforeMetrics: true, searchBeforeActions: true, actionsBeforeBase: true });
});

test("preview docks route and packet details in the right context panel", async ({ map, app }) => {
  const base = map.url().split("?")[0];
  await map.goto(base + "?anim=canvas&preview=2");
  await expect(map.locator("#packet-rate")).toHaveText("123");
  await map.locator("#activity-toggle").click();
  const [stream] = app.streams;
  sendPacket(stream);
  const item = map.locator('#route-feed [data-packet-hash="ABCDEF02"]');
  await expect(item).toBeVisible();
  await item.click();
  await expect(map.locator("#preview-context")).toBeVisible();
  await expect(map.locator("#preview-context .packet-popup-card")).toBeVisible();
  await expect(map.locator("#preview-context .packet-occurrence")).toHaveCount(1);
  await map.locator("#preview-context .packet-occurrence").click();
  await expect(map.locator("#preview-context .route-popup-card:not(.packet-popup-card)")).toBeVisible();
  await map.locator("#preview-context .route-popup-close").click();
  await expect(map.locator("#preview-context")).toBeHidden();
});

test("preview stays off on narrow screens", async ({ map }) => {
  await map.setViewportSize({ width: 390, height: 844 });
  const base = map.url().split("?")[0];
  await map.goto(base + "?anim=canvas&preview=2");
  await expect(map.locator("#packet-rate")).toHaveText("123");
  await expect(map.locator("html")).not.toHaveAttribute("data-preview", "2");
  await expect(map.locator("#preview-topbar")).toBeHidden();
  await expect(map.locator("#preview-nav")).toBeHidden();
  await expect(map.locator("#preview-timeline")).toBeHidden();
  await expect(map.locator(".preview-layer-sections")).toHaveCount(0);
  await expect(map.locator("#hud .map-actions")).toHaveCount(1);
  await map.locator("#hud-toggle").click();
  await expect(map.locator("#hud .map-actions")).toBeVisible();
  await expect(map.locator("#hud .node-search")).toBeVisible();
});

test("preview reports an incomplete archive and clears the notice in live mode", async ({ map }) => {
  const base = map.url().split("?")[0];
  await map.route("**/beta/api/history?*", route =>
    route.fulfill({ json: { packets: [], count: 0, truncated: true } }));
  await map.goto(base + "?preview=2");
  await map.locator('[data-preview-window-ms="900000"]').click();
  const status = map.locator("#map-status");
  await expect(status).toBeVisible();
  await expect(status).toContainText("Dosažen limit paketů");
  const { y } = await status.boundingBox();
  const topbar = await map.locator("#preview-topbar").boundingBox();
  expect(y).toBeGreaterThanOrEqual(topbar.y + topbar.height);
  await map.locator('[data-preview-window-ms="0"]').click();
  await expect(status).not.toContainText("Dosažen limit paketů");
});
