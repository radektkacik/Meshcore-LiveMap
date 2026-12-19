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

test("CzHealth telemetry link uses the node prefix and its notice hides after use", async ({ map }) => {
  await openNode(map);
  const link = map.locator(".node-czhealth-link");
  await expect(link).toHaveAttribute("href", "https://tools.meshcore.cz/czhealth#aa11aa11aa11aa11");
  await expect(link).toHaveAttribute("target", "_blank");
  await expect(link).toHaveAttribute("rel", "noreferrer");
  const dot = link.locator(".node-czhealth-dot");
  await expect(dot).toBeVisible();
  await link.evaluate((element) => {
    element.addEventListener("click", (event) => event.preventDefault(), { once: true });
    element.click();
  });
  await expect(dot).toBeHidden();
  expect(await map.evaluate(() => localStorage.getItem("meshcoreNodeCzHealthSeen"))).toBe("1");
  await closeNode(map);
  await openNode(map, "Test Beta");
  await expect(map.locator(".node-czhealth-link")).toHaveCount(0);
  await closeNode(map);
  await map.reload();
  await openNode(map);
  await expect(map.locator(".node-czhealth-link .node-czhealth-dot")).toBeHidden();
});

test("CzHealth notice marks the compact node detail opener", async ({ map }) => {
  await map.locator("#node-search").fill("Test Alfa");
  await map.locator("#search-results").getByText("Test Alfa", { exact: true }).click();
  const openDetail = map.locator(".node-popup .node-detail-open");
  await expect(openDetail).toBeVisible();
  await expect(openDetail.locator(".node-czhealth-opener-dot")).toBeVisible();
  await openDetail.click();
  const detail = map.getByRole("dialog", { name: "Test Alfa" });
  await expect(detail).toBeVisible();
  await expect(detail.locator(".node-czhealth-link .node-czhealth-dot")).toBeVisible();
  await detail.locator(".node-czhealth-link").evaluate((element) => {
    element.addEventListener("click", (event) => event.preventDefault(), { once: true });
    element.click();
  });
  await expect(detail.locator(".node-czhealth-link .node-czhealth-dot")).toBeHidden();
  expect(await map.evaluate(() => localStorage.getItem("meshcoreNodeCzHealthSeen"))).toBe("1");
});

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

test("node activity switches archive windows and reports limited coverage", async ({ map }) => {
  const now = await map.evaluate(() => Date.now());
  const oldest = now - 7 * 86_400_000;
  const requests = [];
  await map.route("**/api/node-activity?*", async route => {
    const url = new URL(route.request().url());
    const days = Number(url.searchParams.get("days"));
    requests.push(days);
    const observations = days === 7 ? 70 : days === 30 ? 300 : 10;
    await route.fulfill({
      json: {
        key: "aa11".repeat(16).toLowerCase(),
        days,
        since: now - days * 86_400_000,
        until: now,
        oldest,
        activity: {
          observations,
          uniqueHashes: observations - 2,
          observers: 3,
          adverts: 2,
          snr: { samples: 10, avg: 6.5, min: 2, max: 9 },
          firstAt: now - 60 * 60 * 1000,
          lastAt: now - 5 * 60 * 1000,
        },
      },
    });
  });
  await openNode(map);
  await map.locator('[data-node-detail-tab="network"]').click();
  const body = map.locator(".node-activity-body");
  await expect(body).toContainText("Výskyty v trasách");
  await expect(body).toContainText("10");
  await expect(body).toContainText("6,5 dB");
  await map.locator('[data-node-activity-days="7"]').click();
  await expect(map.locator('[data-node-activity-days="7"]')).toHaveAttribute("aria-pressed", "true");
  await expect(body).toContainText("70");
  await map.locator('[data-node-activity-days="30"]').click();
  await expect(body).toContainText("300");
  await expect(body).toContainText("Archiv pokrývá jen od");
  expect(requests).toEqual(expect.arrayContaining([1, 7, 30]));
  await closeNode(map);
});

test("link analytics shows direction, SNR statistics and opens LOS", async ({ map }) => {
  const now = await map.evaluate(() => Date.now());
  const oldest = now - 7 * 86_400_000;
  const requests = [];
  await map.route("**/api/node-neighbors?*", route => route.fulfill({
    json: { neighbors: [{ key: "bb22".repeat(16), count: 12, lastAt: now - 1_000 }] },
  }));
  await map.route("**/api/link-analytics?*", async route => {
    const url = new URL(route.request().url());
    const days = Number(url.searchParams.get("days"));
    requests.push({ from: url.searchParams.get("from"), to: url.searchParams.get("to"), days });
    await route.fulfill({
      json: {
        from: "aa11".repeat(16),
        to: "bb22".repeat(16),
        days,
        since: now - days * 86_400_000,
        until: now,
        oldest,
        observations: days === 30 ? 300 : 12,
        uniqueHashes: 9,
        directions: { forward: 8, backward: 4 },
        snr: { samples: 10, median: 6.5, variance: 2.25, stdDev: 1.5, mean: 6.4, min: 2, max: 9 },
        firstAt: now - 3_600_000,
        lastAt: now - 1_000,
      },
    });
  });
  await openNode(map);
  const linkButton = map.locator(".node-neighbor-link");
  await expect(linkButton).toBeVisible();
  await linkButton.click();
  const dialog = map.locator("#link-analytics-dialog");
  await expect(dialog).toBeVisible();
  await expect(map.locator("#link-analytics-subtitle")).toHaveText("Test Alfa ↔ Test Beta");
  const body = map.locator("#link-analytics-body");
  await expect(body).toContainText("Pozorování");
  await expect(body).toContainText("12");
  await expect(body).toContainText("Test Alfa → Test Beta");
  await expect(body).toContainText("8");
  await expect(body).toContainText("Test Beta → Test Alfa");
  await expect(body).toContainText("4");
  await expect(body).toContainText("Medián SNR");
  await expect(body).toContainText("6,5 dB");
  await expect(body).toContainText("2,25 dB²");
  await expect(linkButton).toBeVisible();
  await map.locator('[data-link-days="30"]').click();
  await expect(body).toContainText("300");
  await expect(body).toContainText("Archiv pokrývá jen od");
  expect(requests[0]).toMatchObject({ days: 7 });
  expect(requests.at(-1)).toMatchObject({ days: 30 });
  await expect(map.locator("#link-analytics-los")).toBeVisible();
  await map.locator("#link-analytics-los").click();
  await expect(dialog).toBeHidden();
  await expect(map.locator("#node-detail-page")).toBeHidden();
  await expect(map.locator("#los-dialog")).toBeVisible();
  await map.locator("#los-close").click();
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
