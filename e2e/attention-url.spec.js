import { expect } from "@playwright/test";
import { sendPacket, test } from "./fixtures.js";

const PAGE_NOW = "2026-06-15T12:00:00Z";
const A = "AA11".repeat(16);
const B = "BB22".repeat(16);
const C = "CC33".repeat(16);

const attentionNodes = [
  {
    name: "Watch Me",
    public_key: A,
    role: "repeater",
    lat: 50.08,
    lon: 14.43,
    hash_size: 2,
    last_seen: PAGE_NOW,
    health: {
      batteryStatus: "critical",
      batteryMv: 3290,
      temperatureC: 20,
      firmware: "v2.0.0",
      stale: false,
      resetReason: "brownout",
      observedAt: PAGE_NOW,
      sampleAt: PAGE_NOW,
    },
  },
  {
    name: "Quiet Node",
    public_key: B,
    role: "companion",
    lat: 49.98,
    lon: 14.92,
    hash_size: 2,
    last_seen: "2026-06-11T20:00:00Z",
  },
  {
    name: "Healthy Node",
    public_key: C,
    role: "room",
    lat: 50.02,
    lon: 15.1,
    hash_size: 2,
    last_seen: PAGE_NOW,
    health: {
      batteryStatus: "ok",
      batteryMv: 4100,
      temperatureC: 21,
      firmware: "v2.0.0",
      stale: false,
    },
  },
];

test("watched nodes, attention overview and watched filters survive reload", async ({ map, app }) => {
  let nodesPayload = attentionNodes;
  await map.route("**/beta/api/nodes*", route => route.fulfill({ json: { nodes: nodesPayload } }));
  await map.goto(app.origin + "/beta/?preview=2&anim=canvas");
  await expect(map.locator("#packet-rate")).toHaveText("123");

  const attentionCount = map.locator("#attention-count");
  await expect(map.locator("#attention-toggle")).toContainText("Upozornění");
  await expect(attentionCount).toBeHidden();
  await expect(map.locator("#attention-new-dot")).toBeVisible();
  await expect(map.locator("#watched-only-new-dot")).toBeVisible();
  await map.locator("#attention-toggle").click();

  const dialog = map.locator("#attention-dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog.locator("#attention-title")).toHaveText("Upozornění");
  await expect(dialog).toContainText("Vyžaduje pozornost");
  await expect(dialog.locator(".attention-row").filter({ hasText: "Watch Me" })).toContainText("Kritická baterie");
  await expect(dialog.locator(".attention-row").filter({ hasText: "Watch Me" })).toContainText("Pokles napájení");
  await expect(dialog.locator(".attention-row").filter({ hasText: "Quiet Node" })).toContainText("Dlouho bez aktivity");
  await expect(dialog.locator(".attention-row").filter({ hasText: "Healthy Node" })).toHaveCount(0);
  await expect(map.locator("#attention-new-dot")).toBeHidden();
  expect(await map.evaluate(() => localStorage.getItem("meshcoreNodeAttentionSeen"))).toBe("1");

  await dialog.locator(".attention-row").filter({ hasText: "Watch Me" }).click();
  await expect(dialog).toBeHidden();
  const detail = map.locator("#node-detail-page");
  await expect(detail).toBeVisible();
  await expect(detail.locator("#node-detail-title")).toHaveText("Watch Me");
  const watchButton = detail.locator(".node-detail-watch");
  await expect(watchButton).toBeVisible();
  await expect(watchButton).toHaveAttribute("aria-pressed", "false");
  await expect(detail.locator(".node-watch-dot")).toBeVisible();
  await watchButton.click();
  await expect(watchButton).toHaveAttribute("aria-pressed", "true");
  await expect(detail.locator(".node-watch-dot")).toBeHidden();
  await expect(map.locator("#watched-only-new-dot")).toBeHidden();
  await expect(attentionCount).toBeVisible();
  await expect(attentionCount).toHaveText("1");
  await expect.poll(() => map.evaluate(key => JSON.parse(localStorage.getItem("meshcoreWatchedNodes") || "[]").includes(key), A)).toBe(true);
  expect(await map.evaluate(() => localStorage.getItem("meshcoreNodeWatchSeen"))).toBe("1");
  await detail.locator(".node-detail-close").click();
  await expect(detail).toBeHidden();

  await map.locator("#attention-toggle").click();
  const watchedSection = dialog.locator(".attention-section").filter({ hasText: "Hlídané nody" });
  const attentionSection = dialog.locator(".attention-section").filter({ hasText: "Vyžaduje pozornost" });
  await expect(watchedSection).toContainText("Watch Me");
  await expect(attentionSection).not.toContainText("Watch Me");
  await expect(attentionSection).toContainText("Quiet Node");
  await expect(attentionCount).toBeHidden();
  expect(await map.evaluate(() => JSON.parse(localStorage.getItem("meshcoreNodeAttentionAcknowledged") || "[]").length)).toBeGreaterThan(0);
  await dialog.locator("#attention-close").click();
  await expect(dialog).toBeHidden();

  await map.locator("#watched-only-toggle").check();
  await expect.poll(() => new URL(map.url()).searchParams.get("watched")).toBe("1");
  await map.locator("#node-list-toggle").click();
  await map.locator("#node-list-filters-toggle").click();
  await map.locator("#node-list-data").selectOption("watched");
  await expect(map.locator("#node-list-dialog .node-list-open")).toHaveCount(1);
  await expect(map.locator("#node-list-dialog .node-list-open")).toContainText("Watch Me");
  await expect(map.locator("#node-list-dialog .node-list-watch")).toHaveText("★");
  await map.locator("#node-list-close").click();

  await map.reload();
  await expect(map.locator("#packet-rate")).toHaveText("123");
  await map.waitForTimeout(500);
  await expect(map.locator("#watched-only-toggle")).toBeChecked();
  await expect(attentionCount).toBeHidden();
  expect(await map.evaluate(key => JSON.parse(localStorage.getItem("meshcoreWatchedNodes") || "[]").includes(key), A)).toBe(true);
  expect(await map.evaluate(() => localStorage.getItem("meshcoreNodeWatchSeen"))).toBe("1");

  nodesPayload = attentionNodes.map(node => node.public_key === A
    ? { ...node, health: { ...node.health, stale: true } }
    : node);
  await map.reload();
  await expect(map.locator("#packet-rate")).toHaveText("123");
  await expect(attentionCount).toBeVisible();
  await expect(attentionCount).toHaveText("1");
  await map.locator("#attention-toggle").click();
  await expect(dialog.locator(".attention-row").filter({ hasText: "Watch Me" })).toContainText("Stará telemetrie");
  await expect(attentionCount).toBeHidden();
  await dialog.locator("#attention-close").click();
  await map.reload();
  await expect(map.locator("#packet-rate")).toHaveText("123");
  await map.waitForTimeout(500);
  await expect(attentionCount).toBeHidden();
});

test("firmware changes appear in the attention overview", async ({ map, app }) => {
  await map.addInitScript(({ key }) => {
    localStorage.setItem("meshcoreNodeFirmwareBaseline", JSON.stringify({ [key]: "v1.0.0" }));
  }, { key: A });
  await map.route("**/beta/api/nodes*", route => route.fulfill({ json: { nodes: attentionNodes } }));
  await map.goto(app.origin + "/beta/?preview=2&anim=canvas");
  await expect(map.locator("#attention-count")).toBeHidden();
  await map.locator("#attention-toggle").click();
  await expect(map.locator("#attention-dialog")).toContainText("Změna firmware: v1.0.0 → v2.0.0");
  await expect(map.locator("#attention-dialog")).toContainText("Vyžaduje pozornost: 2");
  const stored = await map.evaluate(() => JSON.parse(localStorage.getItem("meshcoreNodeFirmwareChanges") || "{}"));
  expect(Object.values(stored)[0].to).toBe("v2.0.0");
});

test("live URL stores filters, activity, query, window and node selection and restores them", async ({ map, app }) => {
  const base = app.origin + "/beta/";
  await map.goto(base + "?preview=2&anim=canvas&base=osm");
  await expect(map.locator("#packet-rate")).toHaveText("123");
  await map.locator("#health-only-toggle").check();
  await expect.poll(() => new URL(map.url()).searchParams.get("health")).toBe("1");
  await map.locator('[data-analytics-mode="traffic"]').click();
  await expect.poll(() => new URL(map.url()).searchParams.get("activity")).toBe("traffic");
  await map.locator('[data-preview-window-ms="3600000"]').click();
  await expect.poll(() => new URL(map.url()).searchParams.get("window")).toBe("1h");

  await map.locator("#preview-search-toggle").click();
  const search = map.locator("#node-search");
  await search.fill("Test Alfa");
  await expect.poll(() => new URL(map.url()).searchParams.get("q")).toBe("Test Alfa");
  await map.locator("#search-results").getByText("Test Alfa", { exact: true }).click();
  await expect.poll(() => new URL(map.url()).searchParams.get("node")).toBe(A);
  await expect.poll(() => new URL(map.url()).searchParams.get("lat")).not.toBeNull();
  const firstUrl = new URL(map.url());
  expect(firstUrl.searchParams.get("preview")).toBe("2");
  expect(firstUrl.searchParams.get("health")).toBe("1");
  expect(firstUrl.searchParams.get("activity")).toBe("traffic");
  expect(firstUrl.searchParams.get("window")).toBe("1h");
  expect(firstUrl.searchParams.get("q")).toBe("Test Alfa");

  await map.reload();
  await expect(map.locator("#packet-rate")).toHaveText("123");
  await expect(map.locator("#health-only-toggle")).toBeChecked();
  await expect(map.locator('[data-analytics-mode="traffic"]')).toHaveAttribute("aria-pressed", "true");
  await expect(map.locator('[data-preview-window-ms="3600000"]')).toHaveClass(/active/);
  await expect(map.locator("#node-search")).toHaveValue("Test Alfa");
  await expect(map.locator(".node-popup .node-popup-card")).toContainText("Test Alfa");

  await map.locator(".node-popup .node-detail-open").click();
  const detail = map.locator("#node-detail-page");
  await expect(detail).toBeVisible();
  let detailUrl = new URL(map.url());
  expect(detailUrl.pathname).toBe(`/beta/nod/${A.toLowerCase()}`);
  expect(detailUrl.searchParams.get("health")).toBe("1");
  expect(detailUrl.searchParams.get("activity")).toBe("traffic");
  expect(detailUrl.searchParams.get("window")).toBe("1h");
  expect(detailUrl.searchParams.get("q")).toBe("Test Alfa");
  await detail.locator(".node-detail-close").click();
  await expect(detail).toBeHidden();
  await expect.poll(() => new URL(map.url()).searchParams.get("health")).toBe("1");

  await map.goBack();
  await expect.poll(() => new URL(map.url()).searchParams.get("health")).toBe("0");
  await expect(map.locator("#health-only-toggle")).not.toBeChecked();
  await expect(map.locator('[data-analytics-mode="traffic"]')).toHaveAttribute("aria-pressed", "false");
  await expect(map.locator("#node-search")).toHaveValue("");

  await map.goForward();
  await expect.poll(() => new URL(map.url()).searchParams.get("health")).toBe("1");
  await expect(map.locator("#health-only-toggle")).toBeChecked();
  await expect(map.locator('[data-analytics-mode="traffic"]')).toHaveAttribute("aria-pressed", "true");
  await expect(map.locator("#node-search")).toHaveValue("Test Alfa");
});

test("selected packet is written to the live URL and removed when closed", async ({ map, app }) => {
  await map.goto(app.origin + "/beta/?preview=2&anim=canvas");
  await expect(map.locator("#packet-rate")).toHaveText("123");
  await map.locator("#activity-toggle").click();
  const [stream] = app.streams;
  sendPacket(stream);
  const item = map.locator('#route-feed [data-packet-hash="ABCDEF02"]');
  await expect(item).toBeVisible();
  await item.click();
  const context = map.locator("#preview-context");
  await expect(context.locator(".packet-popup-card")).toBeVisible();
  await expect.poll(() => new URL(map.url()).searchParams.get("packet")).toBe("abcdef02");
  await context.locator(".packet-popup-close").click();
  await expect(context).toBeHidden();
  await expect.poll(() => new URL(map.url()).searchParams.get("packet")).toBeNull();
});
