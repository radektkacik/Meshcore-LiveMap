import { expect } from "@playwright/test";
import { test } from "./fixtures.js";

async function openNode(map, name = "Test Alfa") {
  await map.locator("#node-list-toggle").click();
  await map.locator(".node-list-open").filter({ hasText: name }).click();
  await expect(map.locator("#node-detail-title")).toHaveText(name);
}

async function closeNode(map) {
  await map.locator("#node-detail-page .node-detail-close").click();
  await expect(map.locator("#node-detail-page")).toBeHidden();
  await expect(map).toHaveURL(/\/beta\/\?anim=/);
}

function gate() {
  let release;
  const wait = new Promise(done => { release = done; });
  return { wait, release };
}

test("late telemetry cannot replace a newer period", async ({ map }) => {
  const first = gate();
  await map.route("**/api/node-health?*", async route => {
    const days = new URL(route.request().url()).searchParams.get("days");
    if (days === "1") await first.wait;
    const battery = [10, 11].map(hour => ({
      at: "2026-06-15T" + hour + ":00:00Z", value: days === "7" ? 4150 : 3500,
    }));
    await route.fulfill({ json: { samples: { battery } } });
  });
  const slow = map.waitForRequest("**/api/node-health?*days=1");
  await openNode(map);
  await slow;
  await map.locator('[data-health-days="7"]').click();
  const summary = map.locator(".node-health-series-battery .node-health-series-head small");
  await expect(summary).toContainText("4,15 V");
  const finished = map.waitForEvent("requestfinished", req => req.url().endsWith("days=1"));
  first.release();
  await finished;
  await expect(summary).toContainText("4,15 V");
  await expect(map.locator('[data-health-days="7"]')).toHaveAttribute("aria-pressed", "true");
  await closeNode(map);
});

test("switching nodes isolates history and analytics and restores the map", async ({ map }) => {
  const first = gate();
  await map.route("**/api/node-detail?*", async route => {
    const alfa = route.request().url().includes("key=aa11");
    if (alfa) await first.wait;
    await route.fulfill({ json: { health: { stats: { totalPackets: alfa ? 777 : 888 } } } });
  });
  await map.route("**/api/node-history?*", route => route.fulfill({ json: {
    samples: [1, 2].map(day => ({ sampledAt: "2026-06-0" + day + "T12:00:00Z", usefulness: day / 10 })),
  } }));
  const slow = map.waitForRequest("**/api/node-detail?key=aa11*");
  await openNode(map);
  await slow;
  await expect(map.locator(".node-history-chart svg")).toBeVisible();
  await closeNode(map);
  await openNode(map, "Test Beta");
  await map.locator('[data-node-detail-tab="network"]').click();
  const body = map.locator(".node-analytics-body");
  await expect(body).toContainText("888");
  const finished = map.waitForEvent("requestfinished", req => req.url().includes("node-detail?key=aa11"));
  first.release();
  await finished;
  await expect(body).not.toContainText("777");
  await closeNode(map);
  await expect(map.locator("#connection-dot")).toHaveClass(/online/);
});

test("late comment submission cannot reset a newly opened draft", async ({ map }) => {
  const pending = gate();
  await map.route("**/api/comments", async route => {
    await pending.wait;
    await route.fulfill({ json: { ok: true } });
  });
  await openNode(map);
  await map.locator('[data-node-detail-tab="comments"]').click();
  const open = map.locator(".node-comments-open");
  await open.click();
  const text = map.locator("#comments-text");
  await text.fill("První komentář");
  const submitted = map.waitForRequest("**/api/comments");
  await map.locator("#comments-submit").click();
  await submitted;
  await map.locator("#comments-cancel").click();
  await open.click();
  await text.fill("Druhý rozepsaný komentář");
  const finished = map.waitForEvent("requestfinished", req => req.url().endsWith("/api/comments"));
  pending.release();
  await finished;
  await map.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await expect(text).toHaveValue("Druhý rozepsaný komentář");
  await expect(map.locator("#comments-status")).toBeEmpty();
});

test("late count does not replace the total from the loaded comment list", async ({ map }) => {
  const count = gate();
  await map.route("**/api/comments/count?*", async route => {
    await count.wait;
    await route.fulfill({ json: { count: 1 } });
  });
  await map.route("**/api/comments?*", route => route.fulfill({ json: { total: 3, comments: [] } }));
  const requested = map.waitForRequest("**/api/comments/count?*");
  await openNode(map);
  await requested;
  await map.locator('[data-node-detail-tab="comments"]').click();
  const badge = map.locator(".node-comments-count");
  await expect(badge).toHaveText("3");
  const finished = map.waitForEvent("requestfinished", req => req.url().includes("comments/count?"));
  count.release();
  await finished;
  await map.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await expect(badge).toHaveText("3");
});
