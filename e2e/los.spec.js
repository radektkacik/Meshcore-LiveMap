import { expect } from "@playwright/test";
import { test } from "./fixtures.js";

async function elevations(route) {
  const count = new URL(route.request().url()).searchParams.get("latitude").split(",").length;
  await route.fulfill({ json: { elevation: Array(count).fill(230) } });
}

async function start(map) {
  await map.locator("#los-toggle").click();
  await map.mouse.click(510, 200);
  await map.mouse.click(710, 200);
  await expect(map.locator("#los-chart svg")).toBeVisible();
}

async function moveB(map, x, y) {
  const box = await map.locator(".los-point").filter({ hasText: "B" }).boundingBox();
  await map.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await map.mouse.down();
  await map.mouse.move(x, y, { steps: 4 });
  await map.mouse.up();
}

test("moving B clears the previous profile and the final position wins", async ({ map }) => {
  let release;
  const wait = new Promise(done => { release = done; });
  let hold = false;
  await map.route("**/api/elevation?*", async route => {
    if (hold) await wait;
    await elevations(route);
  });
  await start(map);
  const old = await map.locator("#los-summary").textContent();
  hold = true;
  const request = map.waitForRequest("**/api/elevation?*");
  await moveB(map, 650, 140);
  await request;
  try {
    await expect(map.locator("#los-chart svg")).toHaveCount(0, { timeout: 1000 });
    await expect(map.locator("#map path[stroke-width='4']")).toHaveCount(0);
    await moveB(map, 580, 180);
  } finally {
    hold = false;
    release();
  }
  await expect(map.locator("#los-chart svg")).toBeVisible();
  await expect(map.locator("#los-summary")).not.toHaveText(old);
});

test("last LOS pair recovers after the elevation cooldown", async ({ map }) => {
  await map.route("**/api/elevation?*", elevations);
  await start(map);
  await map.route("**/api/elevation?*", route => route.fulfill({
    status: 429, headers: { "Retry-After": "15" },
  }), { times: 1 });
  await moveB(map, 650, 150);
  await expect(map.locator("#los-hint")).toContainText("15");
  await moveB(map, 590, 190);
  await map.clock.fastForward(500);
  await expect(map.locator("#los-chart svg")).toHaveCount(0);
  await map.clock.fastForward(16000);
  await expect(map.locator("#los-chart svg")).toBeVisible();
});

test("rapid replacement of A and B draws only the last segment and stops on exit", async ({ map }) => {
  let calls = 0;
  await map.route("**/api/elevation?*", route => {
    calls++;
    return elevations(route);
  });
  await start(map);
  await map.clock.pauseAt(new Date("2026-06-15T12:01:00Z"));
  for (const [x, y] of [[520, 160], [640, 200], [550, 170], [730, 190]]) {
    await map.mouse.click(x, y);
  }
  await map.clock.runFor(250);
  await expect(map.locator("#los-chart svg")).toBeVisible();
  expect(calls).toBe(2);
  const line = map.locator('#map path[stroke-width="4"][stroke-opacity="0.95"]');
  await expect(line.first()).toBeAttached();
  const ends = await line.evaluateAll(paths => [paths[0], paths.at(-1)].map((path, i) => {
    const point = path.getPointAtLength(i ? path.getTotalLength() : 0).matrixTransform(path.getScreenCTM());
    return [Math.round(point.x), Math.round(point.y)];
  }));
  expect(ends).toEqual([[550, 170], [730, 190]]);
  await map.mouse.click(540, 190);
  await map.mouse.click(660, 200);
  await map.locator("#los-toggle").evaluate(button => button.click());
  await map.clock.runFor(500);
  expect(calls).toBe(2);
  await expect(line).toHaveCount(0);
  await expect(map.locator("#los-dialog")).toBeHidden();
});
