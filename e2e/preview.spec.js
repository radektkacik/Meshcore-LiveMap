import { expect } from "@playwright/test";
import { sendPacket, test } from "./fixtures.js";

test.use({ launchOptions: { args: ["--enable-unsafe-swiftshader"] } });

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

test("preview keeps the open node list and filter when the viewport changes", async ({ map }) => {
  const base = map.url().split("?")[0];
  await map.goto(base + "?anim=canvas&preview=2");
  await map.locator("#node-list-toggle").click();
  const panel = map.locator("#node-list-dialog");
  await map.locator("#node-list-filters-toggle").click();
  await map.locator("#node-list-role").selectOption("repeater");

  await map.setViewportSize({ width: 390, height: 844 });
  await expect(map.locator("#preview-nav")).toBeVisible();
  await expect(panel).toBeVisible();
  await expect(map.locator("#node-list-role")).toHaveValue("repeater");
  const [sheetBox, navBox] = await Promise.all([panel.boundingBox(), map.locator("#preview-nav").boundingBox()]);
  expect(sheetBox.width).toBeGreaterThan(350);
  expect(sheetBox.y + sheetBox.height).toBeLessThan(navBox.y);

  await map.setViewportSize({ width: 1440, height: 900 });
  await expect(panel).toBeVisible();
  await expect(map.locator("#node-list-role")).toHaveValue("repeater");
  const dockedBox = await panel.boundingBox();
  expect(dockedBox.width).toBeLessThan(sheetBox.width);
  expect(dockedBox.y).toBeLessThan(sheetBox.y);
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
  const routeDetail = map.locator("#preview-context .route-popup-card:not(.packet-popup-card)");
  await expect(routeDetail).toBeVisible();
  await map.setViewportSize({ width: 390, height: 844 });
  await expect(routeDetail).toBeVisible();
  await map.locator("#preview-context .route-popup-close").click();
  await expect(map.locator("#preview-context")).toBeHidden();
});

test("mobile preview switches bottom panels and keeps tools reachable in dark mode", async ({ map, app }) => {
  await map.setViewportSize({ width: 320, height: 720 });
  const base = map.url().split("?")[0];
  await map.goto(base + "?anim=canvas&preview=2");
  await expect(map.locator("#connection-dot")).toHaveClass(/online/);
  const nav = map.locator("#preview-nav");
  const layers = map.locator("#preview-layers-toggle");
  const activity = map.locator("#activity-panel");
  const search = map.locator("#preview-topbar input");
  await expect(search).toBeVisible();
  await expect(search).toHaveCSS("font-size", "16px");
  expect((await layers.boundingBox()).height).toBeGreaterThanOrEqual(44);
  await expect(map.locator("#hud")).toBeHidden();
  await layers.click();
  await expect(map.locator("#preview-timeline")).toBeVisible();

  await map.locator("#activity-toggle").click();
  await expect(map.locator("#hud")).toBeHidden();
  await expect(activity).toBeVisible();
  sendPacket([...app.streams][0]);
  const packet = activity.locator('[data-packet-hash="ABCDEF02"]');
  await expect(packet).toBeVisible();
  await packet.click();
  const context = map.locator("#preview-context");
  await expect(context.locator(".packet-popup-card")).toBeVisible();
  await expect(activity).toBeHidden();
  await context.locator(".packet-occurrence").click();
  await expect(context.locator(".route-popup-card:not(.packet-popup-card)")).toBeVisible();
  await context.locator(".route-popup-close").click();
  await expect(activity).toBeVisible();

  await map.locator("#node-list-toggle").click();
  await expect(activity).toBeHidden();
  await map.locator(".node-list-open").first().click();
  const nodeDetail = map.getByRole("dialog", { name: "Test Alfa" });
  await expect(nodeDetail).toBeVisible();
  await nodeDetail.locator(".node-qr-toggle").click();
  await expect(map.locator("#node-qr-canvas")).toBeInViewport();
  await map.locator("#node-qr-close").click();
  await map.locator(".node-detail-close").click();
  await map.locator("#theme-toggle").click();
  await expect(map.locator("html")).toHaveAttribute("data-theme", "dark");
  const initialControlSize = await layers.evaluate(element => parseFloat(getComputedStyle(element).fontSize));
  await map.locator("#settings-toggle").click();
  await map.locator("#font-size-select").selectOption("xlarge");
  await map.locator("#settings-dialog button[type=submit]").click();
  expect(await layers.evaluate(element => parseFloat(getComputedStyle(element).fontSize))).toBeGreaterThan(initialControlSize);
  expect(await search.evaluate(element => parseFloat(getComputedStyle(element).fontSize))).toBeGreaterThan(16);

  const feedbackButton = map.locator("#feedback-toggle");
  await feedbackButton.scrollIntoViewIfNeeded({ timeout: 5000 });
  expect(await nav.evaluate(element => element.scrollLeft)).toBeGreaterThan(0);
  await expect(feedbackButton).toBeInViewport();
  await feedbackButton.click();
  await expect(map.locator("#feedback-dialog")).toBeVisible();
  await map.locator("#feedback-close").click();
});

test("activity keeps its caption inside the button at enlarged font sizes", async ({ map, app }) => {
  await map.addInitScript(() => localStorage.setItem("meshcoreFontSize", "xlarge"));
  await map.goto(app.origin + "/beta/?preview=2");
  const activity = map.getByRole("button", { name: "Aktivita", exact: true });
  for (const width of [1440, 768, 320]) {
    await map.setViewportSize({ width, height: 800 });
    await activity.click();
    await expect(activity).toHaveAttribute("aria-pressed", "true");
    const [label, button] = await Promise.all([activity.locator("#activity-toggle-label").boundingBox(), activity.boundingBox()]);
    expect(label.y).toBeGreaterThanOrEqual(button.y);
    expect(label.y + label.height).toBeLessThanOrEqual(button.y + button.height);
    await activity.click();
    await expect(activity).toHaveAttribute("aria-pressed", "false");
  }
});

test("terrain controls use the same typography as the map controls", async ({ map, app }) => {
  await map.route("**/beta/api/terrain/**/*.png", route => route.fulfill({ status: 503 }));
  await map.goto(app.origin + "/beta/?preview=2");
  await map.locator("#coverage-toggle").click();
  await map.locator("#map").click({ position: { x: 900, y: 450 } });
  const coverage = map.locator("#coverage-dialog");
  await expect(coverage).toBeVisible();
  const typography = await map.locator("#coverage-toggle").evaluate(element => {
    const { fontSize, fontFamily } = getComputedStyle(element);
    return { fontSize, fontFamily };
  });
  for (const selector of [".coverage-controls label", "#coverage-antenna", "#coverage-status", ".coverage-legend", ".coverage-note", "#coverage-recompute"]) {
    const element = coverage.locator(selector).first();
    await expect(element).toHaveCSS("font-family", typography.fontFamily);
    await expect(element).toHaveCSS("font-size", typography.fontSize);
  }
  await expect(map.locator(".preview-layer-section summary").first()).toHaveCSS("font-size", typography.fontSize);
  await expect(map.locator(".metrics strong").first()).toHaveCSS("font-family", typography.fontFamily);
  await map.locator("#coverage-close").click();
});

test("map popups fit a narrow preview with an enlarged font", async ({ map, app }) => {
  await map.setViewportSize({ width: 320, height: 720 });
  await map.addInitScript(() => localStorage.setItem("meshcoreFontSize", "xlarge"));
  const observer = "Test Observer s dlouhým názvem stanice";
  await map.route("**/beta/api/observers", route => route.fulfill({
    json: { observers: [{ id: "TEST", name: observer, iata: "PRG" }] },
  }));
  await map.goto(app.origin + "/beta/?preview=2&observers=1");
  const search = map.locator("#node-search");
  const results = map.locator("#search-results");
  await search.fill("Test Alfa");
  await results.getByRole("button", { name: /Test Alfa/ }).click();
  const quickNode = map.locator("#mobile-sheet .node-popup-card");
  await expect(quickNode.getByRole("heading", { name: /Test Alfa/ })).toBeVisible();
  const openDetail = quickNode.locator(".node-detail-open");
  await openDetail.scrollIntoViewIfNeeded();
  await expect(openDetail).toBeInViewport();
  await map.locator("#mobile-sheet-close").click();

  await search.fill(observer);
  await results.getByRole("button", { name: new RegExp(observer) }).click();
  const observerCard = map.locator("#mobile-sheet .observer-popup-card");
  await expect(observerCard.getByRole("heading", { name: observer })).toBeVisible();
  await expect(map.locator("#mobile-sheet-close")).toBeInViewport();
  await map.locator("#mobile-sheet-close").click();
});

test("mobile without preview keeps the standard controls", async ({ map }) => {
  await map.setViewportSize({ width: 390, height: 844 });
  const base = map.url().split("?")[0];
  await map.goto(base + "?anim=canvas");
  await expect(map.locator("html")).not.toHaveAttribute("data-preview", "2");
  await expect(map.locator("#preview-nav")).toBeHidden();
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

test("shared node link keeps the winter layer choices and preview", async ({ map }) => {
  const base = map.url().split("?")[0];
  await map.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: async text => { window.copiedMapLink = text; } },
    });
  });
  await map.route("https://tiles.openfreemap.org/styles/liberty", route => route.fulfill({
    json: { version: 8, sources: {}, layers: [{ id: "background", type: "background" }] },
  }));
  await map.goto(base + "?base=winter&winterRelief=0&winterContours=0&preview=2&routeRenderer=maplibre");
  await expect(map.locator('[data-layer="winter"]')).toHaveClass(/active/);
  const search = map.locator("#node-search");
  await search.fill("Test Alfa");
  await map.locator("#search-results").getByText("Test Alfa", { exact: true }).click();
  await map.locator(".node-link-copy").click();

  const copied = await map.evaluate(() => window.copiedMapLink);
  const params = new URL(copied).searchParams;
  expect(params.get("base")).toBe("winter");
  expect(params.get("winterRelief")).toBe("0");
  expect(params.get("winterContours")).toBe("0");
  expect(params.get("preview")).toBe("2");
  expect(params.get("routeRenderer")).toBe("maplibre");
  expect(params.get("node")).toBe("AA11".repeat(16));
});

test("docked node panel keeps the map interactive and preserves filters in table mode", async ({ map }) => {
  const base = map.url().split("?")[0];
  await map.goto(base + "?preview=2");
  const nodes = map.locator("#node-list-toggle");
  await expect(map.locator("#preview-node-panel-dot")).toBeVisible();
  await nodes.click();

  const panel = map.locator("#node-list-dialog");
  await expect(panel).toBeVisible();
  expect(await panel.evaluate(dialog => dialog.matches(":modal"))).toBe(false);
  await expect(map.locator("#preview-node-panel-dot")).toBeHidden();
  await expect(map.locator("#node-list-role")).toBeHidden();
  await map.locator("#node-list-filters-toggle").click();
  await map.locator("#node-list-role").selectOption("repeater");
  await expect(panel.locator(".node-list-open")).toHaveCount(1);

  const pane = map.locator(".leaflet-map-pane");
  const before = await pane.evaluate(element => element.style.transform);
  await map.mouse.move(900, 520);
  await map.mouse.down();
  await map.mouse.move(1050, 550, { steps: 8 });
  await map.mouse.up();
  await expect.poll(() => pane.evaluate(element => element.style.transform)).not.toBe(before);

  const layout = map.locator("#node-list-layout");
  await layout.click();
  await expect(layout).toHaveAttribute("aria-pressed", "true");
  await expect(panel.locator(".node-list-table th").first()).toBeVisible();
  await expect(map.locator("#node-list-role")).toHaveValue("repeater");
  await layout.click();
  await expect(layout).toHaveAttribute("aria-pressed", "false");
  await expect(map.locator("#node-list-role")).toHaveValue("repeater");

  await map.locator("#preview-layers-toggle").click();
  await expect(panel).toBeHidden();
  await expect(map.locator("#hud")).toBeVisible();
});

test("docked activity switches views and ignores a late history response", async ({ map, app }) => {
  const base = map.url().split("?")[0];
  let releaseHistory;
  const waiting = new Promise(resolve => { releaseHistory = resolve; });
  await map.route("**/beta/api/history?*", async route => {
    await waiting;
    await route.fulfill({ json: { packets: [], count: 0, truncated: false } });
  });
  await map.goto(base + "?preview=2");
  await expect(map.locator("#connection-dot")).toHaveClass(/online/);
  const dock = map.locator("#activity-panel");
  const mapMode = dock.locator("#preview-activity-map");
  const historyMode = dock.locator("#activity-history");
  const feed = dock.locator("#route-feed");
  try {
    await expect(map.locator("#preview-activity-dot")).toBeVisible();
    await map.locator("#activity-toggle").click();
    await expect(map.locator("#preview-activity-dot")).toBeHidden();
    await expect(dock).toBeVisible();
    await expect(mapMode).toHaveAttribute("aria-pressed", "true");
    sendPacket([...app.streams][0]);
    await map.mouse.move(735, 520);
    await expect(feed.locator('[data-packet-hash="ABCDEF02"]')).toBeVisible();

    const request = map.waitForRequest(request => request.url().includes("/api/history?"));
    await historyMode.click();
    await request;
    await expect(dock.locator("#history-filters")).toBeVisible();
    await expect(historyMode).toHaveAttribute("aria-pressed", "true");
    await mapMode.click();
    await expect(dock.locator("#history-filters")).toBeHidden();
    await expect(feed.locator('[data-packet-hash="ABCDEF02"]')).toBeVisible();

    const response = map.waitForResponse(response => response.url().includes("/api/history?"));
    releaseHistory();
    await response;
    await expect(feed.locator('[data-packet-hash="ABCDEF02"]')).toBeVisible();
    await expect(mapMode).toHaveAttribute("aria-pressed", "true");
  } finally {
    releaseHistory();
  }
});
