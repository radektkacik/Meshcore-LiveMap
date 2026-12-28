import { expect } from "@playwright/test";
import sharp from "sharp";
import { test } from "./fixtures.js";

test("node list keeps ordering and range filters when reopened", async ({ map }) => {
  await map.locator("#node-list-toggle").click();
  const names = map.locator(".node-list-open strong");
  const sort = map.locator('#node-list-dialog [data-sort="name"]');
  await sort.click();
  await expect(names).toHaveText(["Test Alfa", "Test Beta"]);
  await sort.click();
  await expect(names).toHaveText(["Test Beta", "Test Alfa"]);
  await map.locator("#node-list-range-metric").selectOption("battery");
  await map.locator("#node-list-range-min").fill("4.1");
  await expect(names).toHaveText(["Test Alfa"]);
  await map.locator("#node-list-close").click();
  await map.locator("#node-list-toggle").click();
  await expect(names).toHaveText(["Test Alfa"]);
  await map.locator("#node-list-range-metric").selectOption("all");
  await expect(names).toHaveText(["Test Beta", "Test Alfa"]);
});

test("packet chart keeps the latest window after a delayed response", async ({ map }) => {
  const delayed = map.waitForRequest("**/packet-history?hours=24");
  let release;
  const gate = new Promise(done => { release = done; });
  await map.route("**/packet-history?*", async route => {
    const daily = route.request().url().endsWith("=8760");
    if (!daily) await gate;
    const series = [1, 2, 3].map(i => ({
      hour: Date.UTC(2026, 5, i), packets: (daily ? 101 : 10) * i,
    }));
    await route.fulfill({ json: { series, granularity: daily ? "day" : "hour" } });
  });
  await map.locator("#packet-rate-card").press("Enter");
  await delayed;
  const annual = map.locator('[data-hours="8760"]');
  await annual.click();
  const summary = map.locator("#packet-history-summary");
  await expect(summary).toContainText("303");
  const finished = map.waitForEvent("requestfinished", req => req.url().endsWith("packet-history?hours=24"));
  release();
  await finished;
  await expect(map.locator("#packet-history-chart .packet-history-line")).toBeVisible();
  await expect(summary).toContainText("303");
  await map.locator("#packet-history-close").click();
  await map.locator("#packet-rate-card").click();
  await expect(annual).toHaveClass(/active/);
  await expect(summary).toContainText("303");
});

test("shared LOS link renders the terrain profile and switches to coverage", async ({ map, app }) => {
  await map.route("**/api/elevation?*", route => {
    const count = new URL(route.request().url()).searchParams.get("latitude").split(",").length;
    return route.fulfill({ json: { elevation: Array(count).fill(230) } });
  });
  await map.goto(app.origin + "/beta/?los=50.08,14.43,50.09,14.48&losA=12&losF=868&preview=0");
  await expect(map.locator("#los-chart svg")).toBeVisible();
  await expect(map.locator("#los-antenna-a")).toHaveValue("12");
  await expect(map.locator("#los-frequency")).toHaveValue("868");
  await map.locator("#los-node-a").fill("Alfa");
  await map.locator("#los-results-a button").click();
  await expect(map.locator("#los-node-a")).toHaveValue("Test Alfa");
  await map.locator("#coverage-toggle").click();
  await expect(map.locator("#los-dialog")).toBeHidden();
  await expect(map.locator("#los-toggle")).toHaveAttribute("aria-pressed", "false");
  await expect(map.locator("#coverage-toggle")).toHaveAttribute("aria-pressed", "true");
  await expect(map.locator("#coverage-radius")).toHaveAttribute("max", "200");
});

test("coverage worker draws the synthetic terrain and clears its overlay on exit", async ({ map }) => {
  // Flat Terrarium tile at 230 m above sea level.
  const tile = await sharp({ create: { width: 256, height: 256, channels: 3,
    background: { r: 128, g: 230, b: 0 } } }).png().toBuffer();
  await map.route("**/api/terrain/**/*.png", route => route.fulfill({ contentType: "image/png", body: tile }));
  await map.locator("#coverage-toggle").click();
  await map.locator("#map").click({ position: { x: 900, y: 450 } });
  await expect(map.locator("#coverage-summary")).toContainText("230 m");
  await expect(map.locator(".coverage-overlay")).toBeVisible();
  await map.locator("#coverage-close").click();
  await expect(map.locator(".coverage-overlay")).toHaveCount(0);
  await expect(map.locator("#coverage-toggle")).toHaveAttribute("aria-pressed", "false");
});

test("opening the editor retries uncached node info after the first read fails", async ({ map }) => {
  let reads = 0;
  await map.route("**/api/node-info?*", route => {
    expect(route.request().method()).toBe("GET");
    if (++reads === 1) return route.fulfill({ status: 503 });
    return route.fulfill({ json: { info: { text: "Testovací popis", protected: true } } });
  });
  await map.locator("#node-list-toggle").click();
  await map.locator(".node-list-open").filter({ hasText: "Test Alfa" }).click();
  await expect(map.locator("#node-detail-page .node-user-info-empty")).toHaveCount(0);
  await map.locator("#node-detail-page .node-user-info-edit").click();
  await expect(map.locator("#node-info-text")).toHaveValue("Testovací popis");
  await expect(map.locator("#node-info-password")).toHaveAttribute("autocomplete", "current-password");
  expect(reads).toBe(2);
  await map.locator("#node-info-cancel").click();
});

test("node info deletion without password or token offers administrator approval", async ({ map }) => {
  const nodeKey = "aa11".repeat(16);
  const requests = [];
  await map.route("**/api/node-info?*", route => route.fulfill({
    json: { info: { text: "Chráněný popis nodu", protected: true, author: "Tester" } },
  }));
  await map.route("**/api/node-info/delete-request", route => {
    requests.push(JSON.parse(route.request().postData() || "{}"));
    return route.fulfill({ json: { ok: true, requested: true } });
  });
  await map.locator("#node-list-toggle").click();
  await map.locator(".node-list-open").filter({ hasText: "Test Alfa" }).click();
  await map.locator("#node-detail-page .node-user-info-edit").click();
  const dialog = map.locator("#node-info-dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog.locator("#node-info-request")).toBeVisible();
  await dialog.locator("#node-info-delete").click();
  const reason = dialog.locator("#node-info-request-reason");
  await expect(reason).toBeVisible();
  await expect(map.locator("#node-info-status")).toContainText("důvod smazání");
  await reason.fill("Chci smazat zastaralé info nodu.");
  map.once("dialog", prompt => prompt.accept());
  await dialog.locator("#node-info-request").click();
  await expect(map.locator("#node-info-status")).toContainText("Žádost o smazání byla odeslána správci");
  expect(requests).toHaveLength(1);
  expect(requests[0].key).toBe(nodeKey);
  expect(requests[0].message).toBe("Chci smazat zastaralé info nodu.");
  await expect(dialog.locator("#node-info-request")).toBeDisabled();
});

test("photo deletion without stored token offers administrator approval", async ({ map }) => {
  const photoId = "11111111-1111-4111-8111-111111111111";
  const reports = [];
  await map.route("**/api/photos?key=*", route => route.fulfill({
    json: {
      photos: [{
        author: "Tester",
        caption: "Testovací fotka",
        createdAt: Date.UTC(2026, 5, 15),
        id: photoId,
        likes: 0,
        dislikes: 0,
        myVote: 0,
      }],
    },
  }));
  await map.route(`**/api/photos/${photoId}/manage`, route => route.fulfill({
    status: 403,
    json: { error: "Nesprávný přístupový token nebo heslo." },
  }));
  await map.route("**/api/photos/report", route => {
    reports.push(JSON.parse(route.request().postData() || "{}"));
    return route.fulfill({ json: { ok: true } });
  });
  await map.locator("#node-list-toggle").click();
  await map.locator(".node-list-open").filter({ hasText: "Test Alfa" }).click();
  await map.locator('[data-node-detail-tab="photos"]').click();
  await expect(map.locator(".node-photo")).toHaveCount(1);
  await map.locator(".node-photo").click();
  await expect(map.locator("#photo-lightbox")).toBeVisible();
  await map.locator("#photo-manage-open").click();
  const dialog = map.locator("#photo-manage-dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog.locator("#photo-manage-request")).toBeVisible();
  await dialog.locator("#photo-manage-delete").click();
  const reason = dialog.locator("#photo-manage-request-reason");
  await expect(reason).toBeVisible();
  await expect(map.locator("#photo-manage-status")).toContainText("důvod smazání");
  await reason.fill("Fotka už není aktuální.");
  map.once("dialog", prompt => prompt.accept());
  await dialog.locator("#photo-manage-request").click();
  await expect(map.locator("#photo-manage-status")).toContainText("Žádost o smazání byla odeslána správci");
  expect(reports).toHaveLength(1);
  expect(reports[0]).toMatchObject({ photoId, reason: "owner" });
  expect(reports[0].message).toBe("Fotka už není aktuální.");
  await expect(dialog.locator("#photo-manage-request")).toBeDisabled();
});

test("late node info keeps the draft already typed in the editor", async ({ map }) => {
  let reads = 0;
  let release;
  const gate = new Promise(done => { release = done; });
  await map.route("**/api/node-info?*", async route => {
    if (++reads === 1) return route.fulfill({ status: 503 });
    await gate;
    return route.fulfill({ json: { info: { text: "Starší popis", author: "Test" } } });
  });
  await map.locator("#node-list-toggle").click();
  await map.locator(".node-list-open").filter({ hasText: "Test Alfa" }).click();
  await expect(map.locator("#node-detail-page .node-user-info-empty")).toHaveCount(0);
  await map.locator("#node-detail-page .node-user-info-edit").click();
  await map.locator("#node-info-text").fill("Rozpracovaný popis");
  release();
  await expect(map.locator("#node-info-author")).toHaveValue("Test");
  await expect(map.locator("#node-info-text")).toHaveValue("Rozpracovaný popis");
  await map.locator("#node-info-cancel").click();
});
