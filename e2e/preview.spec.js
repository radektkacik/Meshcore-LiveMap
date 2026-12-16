import { expect } from "@playwright/test";
import { test } from "./fixtures.js";

test("preview opt-in mounts the 2.0 shell and updates the time window", async ({ map }) => {
  const base = map.url().split("?")[0];
  await map.goto(base + "?anim=canvas&preview=2");
  await expect(map.locator("#packet-rate")).toHaveText("123");
  await expect(map.locator("html")).toHaveAttribute("data-preview", "2");

  await expect(map.locator("#preview-topbar")).toBeVisible();
  await expect(map.locator("#preview-header-slot .hud-header")).toBeVisible();
  await expect(map.locator("#preview-search-slot .node-search")).toBeVisible();
  await expect(map.locator("#preview-status-slot .status-line")).toBeVisible();
  await expect(map.locator("#preview-timeline")).toBeVisible();
  await expect(map.locator('#preview-timeline [data-preview-window-ms="0"]')).toHaveClass(/active/);

  await map.locator('[data-preview-window-ms="900000"]').click();
  await expect(map.locator('[data-preview-window-ms="900000"]')).toHaveClass(/active/);
  await expect(map.locator('[data-preview-window-ms="0"]')).not.toHaveClass(/active/);

  await map.locator("#node-list-toggle").click();
  await map.locator(".node-list-open").first().click();
  const detail = map.getByRole("dialog", { name: "Test Alfa" });
  await expect(detail).toBeVisible();
  const detailBox = await detail.boundingBox();
  const hudBox = await map.locator("#hud").boundingBox();
  expect(detailBox.x).toBeGreaterThan(hudBox.x + hudBox.width);
  await map.locator(".node-detail-close").click();
});

test("preview stays off on narrow screens", async ({ map }) => {
  await map.setViewportSize({ width: 390, height: 844 });
  const base = map.url().split("?")[0];
  await map.goto(base + "?anim=canvas&preview=2");
  await expect(map.locator("#packet-rate")).toHaveText("123");
  await expect(map.locator("html")).not.toHaveAttribute("data-preview", "2");
  await expect(map.locator("#preview-topbar")).toBeHidden();
  await expect(map.locator("#preview-timeline")).toBeHidden();
  await map.locator("#hud-toggle").click();
  await expect(map.locator("#hud .node-search")).toBeVisible();
});
