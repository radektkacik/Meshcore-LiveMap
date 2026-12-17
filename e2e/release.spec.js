import { expect } from "@playwright/test";
import { test } from "./fixtures.js";

const now = new Date("2026-06-15T12:00:00Z");
const tileSvg = '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="#e1eadf" stroke="#bfd3cc"/></svg>';

function syntheticNodes() {
  return Array.from({ length: 24 }, (_, index) => {
    const column = index % 6;
    const row = Math.floor(index / 6);
    const key = `${(index + 1).toString(16).padStart(2, "0")}${"AB".repeat(31)}`.toUpperCase();
    return {
      name: `Synthetic ${index + 1}`,
      public_key: key,
      lat: 48.9 + row * 0.62,
      lon: 13.1 + column * 0.72,
      role: index % 3 === 0 ? "repeater" : "companion",
      relay_count_24h: index * 3,
      advert_count_24h: index % 4,
      last_seen: now.toISOString(),
      first_seen: new Date(now.getTime() - (index + 1) * 86_400_000).toISOString(),
      hash_size: 2,
      health: index % 2 === 0 ? { batteryMv: 3900 + index, temperatureC: 10 + index / 3 } : undefined,
    };
  });
}

function syntheticPackets(nodes, count) {
  return Array.from({ length: count }, (_, index) => {
    const from = nodes[index % nodes.length];
    const middle = nodes[(index * 7 + 3) % nodes.length];
    const to = nodes[(index * 11 + 5) % nodes.length];
    const path = [from, middle, to].filter((node, position, list) => position === 0 || node.public_key !== list[position - 1].public_key);
    const timestamp = new Date(now.getTime() - (index % 840) * 1_000).toISOString();
    return {
      id: 10_000 + index,
      hash: (0x100000 + index).toString(16).toUpperCase().padStart(8, "0"),
      payload_type: index % 5 === 0 ? 5 : 2,
      timestamp,
      latest: timestamp,
      first_seen: timestamp,
      path_json: JSON.stringify(path.map((node) => node.public_key.slice(0, 4))),
      resolved_path: path.map((node) => node.public_key),
      path_hash_bytes: 2,
      observer_id: "TEST",
      observer_name: "Synthetic observer",
      snr: -2 + (index % 16),
      scope_name: "#synthetic",
    };
  });
}

async function prepareExternalRoutes(page, app) {
  const external = { tileRequests: 0, tileBytes: 0 };
  await page.route("**/*", async (route) => {
    const url = route.request().url();
    if (url.startsWith(app.origin)) return route.continue();
    if (route.request().resourceType() === "image") {
      if (url.includes("tile")) {
        external.tileRequests += 1;
        external.tileBytes += Buffer.byteLength(tileSvg);
      }
      return route.fulfill({ contentType: "image/svg+xml", body: tileSvg });
    }
    return route.abort();
  });
  return external;
}

function percentile(values, quantile) {
  const sorted = [...values].sort((a, b) => a - b);
  if (!sorted.length) return 0;
  return sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * quantile) - 1)];
}

for (const width of [1440, 390]) {
  test(`release preview ${width}px loads a synthetic archive with bounded frames and tasks`, async ({ page, app }, testInfo) => {
    const height = width === 390 ? 844 : 900;
    await page.setViewportSize({ width, height });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.addInitScript(() => {
      window.__releaseMetrics = { longTasks: [] };
      try {
        new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) {
            window.__releaseMetrics.longTasks.push({ startTime: entry.startTime, duration: entry.duration });
          }
        }).observe({ entryTypes: ["longtask"] });
      } catch {}
    });
    const external = await prepareExternalRoutes(page, app);
    const nodes = syntheticNodes();
    const packets = syntheticPackets(nodes, 120);
    await page.route("**/beta/api/nodes*", (route) => route.fulfill({ json: { nodes } }));
    await page.route("**/beta/api/history*", (route) => {
      const url = new URL(route.request().url());
      const response = { packets, count: packets.length, since: Number(url.searchParams.get("since")) || 0, truncated: false };
      if (url.searchParams.has("until")) response.until = Number(url.searchParams.get("until"));
      return route.fulfill({ json: response });
    });
    const started = performance.now();
    await page.goto(app.origin + "/beta/?preview=2&anim=canvas&lang=cs");
    await expect(page.locator("#packet-rate")).toHaveText("123");
    await expect(page.locator("#connection-dot")).toHaveClass(/online/);
    await expect(page.locator(".leaflet-tile-loaded").first()).toHaveCSS("opacity", "1");
    const readyMs = performance.now() - started;
    const navigation = await page.evaluate(() => {
      const [entry] = performance.getEntriesByType("navigation");
      return { domContentLoadedMs: entry?.domContentLoadedEventEnd || 0, loadMs: entry?.loadEventEnd || 0 };
    });
    if (width <= 700) await page.locator("#hud-toggle").click();
    await expect(page.locator("#preview-timeline")).toBeVisible();
    await page.locator('[data-preview-window-ms="900000"]').click();
    await expect.poll(async () => Number((await page.locator("#route-count").textContent() || "0").replace(/\D/g, "")), { timeout: 8_000 }).toBeGreaterThan(0);
    const routeCount = Number((await page.locator("#route-count").textContent() || "0").replace(/\D/g, ""));
    const frameSamples = await page.evaluate(() => new Promise((resolve) => {
      const samples = [];
      let last = performance.now();
      const start = last;
      const step = (timestamp) => {
        samples.push(timestamp - last);
        last = timestamp;
        if (timestamp - start < 1_200) requestAnimationFrame(step);
        else resolve(samples);
      };
      requestAnimationFrame(step);
    }));
    const longTasks = await page.evaluate(() => window.__releaseMetrics.longTasks);
    const metrics = {
      viewport: `${width}x${height}`,
      readyMs: Math.round(readyMs),
      ...navigation,
      routeCount,
      frameP50Ms: Number(percentile(frameSamples, 0.5).toFixed(1)),
      frameP95Ms: Number(percentile(frameSamples, 0.95).toFixed(1)),
      frameMaxMs: Number(percentile(frameSamples, 1).toFixed(1)),
      longTasks: longTasks.length,
      longTaskMaxMs: Number(Math.max(0, ...longTasks.map((entry) => entry.duration)).toFixed(1)),
      tileRequests: external.tileRequests,
      tileBytes: external.tileBytes,
    };
    console.log("RELEASE_PERF", JSON.stringify(metrics));
    await page.screenshot({ path: testInfo.outputPath(`release-preview-${width}.png`) });
    expect(errors).toEqual([]);
    expect(routeCount).toBeGreaterThan(0);
    expect(external.tileRequests).toBeGreaterThan(0);
    expect(metrics.frameP95Ms).toBeLessThan(250);
    expect(metrics.longTaskMaxMs).toBeLessThan(1_000);
  });
}

test("preview SSE burst and reconnect keep DOM and heap bounded", async ({ page, app }) => {
  test.setTimeout(90_000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await prepareExternalRoutes(page, app);
  await page.goto(app.origin + "/beta/?preview=2&anim=canvas&lang=cs");
  await expect(page.locator("#packet-rate")).toHaveText("123");
  await expect(page.locator("#connection-dot")).toHaveClass(/online/);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Performance.enable");

  async function snapshot() {
    await cdp.send("HeapProfiler.collectGarbage");
    const { metrics } = await cdp.send("Performance.getMetrics");
    const values = Object.fromEntries(metrics.map((metric) => [metric.name, metric.value]));
    return {
      heapMB: Number((values.JSHeapUsedSize / 1_048_576).toFixed(2)),
      domNodes: values.Nodes ?? await page.evaluate(() => document.querySelectorAll("*").length),
      listeners: values.JSEventListeners ?? 0,
    };
  }

  function packetBatch(start, count) {
    let output = "";
    for (let index = 0; index < count; index += 1) {
      const sequence = start + index;
      const timestamp = new Date().toISOString();
      const packet = {
        id: 20_000 + sequence,
        hash: (0x200000 + sequence).toString(16).toUpperCase().padStart(8, "0"),
        payload_type: sequence % 5 === 0 ? 5 : 2,
        timestamp,
        latest: timestamp,
        first_seen: timestamp,
        path_json: '["AA11","BB22"]',
        resolved_path: ["AA11".repeat(16), "BB22".repeat(16)],
        path_hash_bytes: 2,
        observer_id: "TEST",
        observer_name: "Synthetic observer",
        snr: 7,
      };
      output += `event: packet\ndata: ${JSON.stringify(packet)}\n\n`;
    }
    return output;
  }

  async function burst(stream, start, count) {
    const batchSize = 400;
    for (let offset = 0; offset < count; offset += batchSize) {
      stream.write(packetBatch(start + offset, Math.min(batchSize, count - offset)));
      await page.waitForTimeout(60);
    }
    await page.waitForTimeout(900);
  }

  const baseline = await snapshot();
  const [firstStream] = app.streams;
  await burst(firstStream, 0, 3_200);
  const afterFirstBurst = await snapshot();
  const routeCountAfterBurst = (await page.locator("#route-count").textContent()) || "";
  await burst(firstStream, 3_200, 1_200);
  const afterSecondBurst = await snapshot();

  firstStream.end();
  await expect(page.locator("#connection-label")).toHaveText("Čekám na živé pakety…");
  await expect.poll(() => app.streams.size, { timeout: 8_000 }).toBe(1);
  const [nextStream] = app.streams;
  await burst(nextStream, 4_400, 200);
  await expect(page.locator("#connection-dot")).toHaveClass(/online/);
  const afterReconnect = await snapshot();
  const metrics = {
    baseline,
    afterFirstBurst,
    afterSecondBurst,
    afterReconnect,
    routeCountAfterBurst,
    reconnectStreams: app.streams.size,
  };
  console.log("RELEASE_SSE", JSON.stringify(metrics));
  await cdp.detach();
  expect(errors).toEqual([]);
  expect(Number(routeCountAfterBurst.replace(/\D/g, ""))).toBe(3000);
  expect(afterFirstBurst.domNodes).toBeLessThan(5_000);
  expect(afterSecondBurst.heapMB - afterFirstBurst.heapMB).toBeLessThan(60);
  expect(afterReconnect.domNodes).toBeLessThan(5_000);
  expect(app.streams.size).toBe(1);
});
