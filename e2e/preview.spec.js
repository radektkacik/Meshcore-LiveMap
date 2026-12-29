import { expect } from "@playwright/test";
import { sendPacket, test } from "./fixtures.js";

test.use({ launchOptions: { args: ["--enable-unsafe-swiftshader"] } });

test("desktop zoom controls stay in the bottom-left corner below the panel", async ({ map }) => {
  const base = map.url().split("?")[0];
  for (const preview of ["0", "2"]) {
    await map.goto(base + "?anim=canvas&preview=" + preview);
    const zoom = map.locator(".leaflet-control-zoom");
    const hud = map.locator("#hud");
    await expect(zoom).toBeVisible();
    await expect(hud).toBeVisible();
    const [zoomBox, hudBox] = await Promise.all([zoom.boundingBox(), hud.boundingBox()]);
    expect(Math.abs(zoomBox.x - hudBox.x)).toBeLessThanOrEqual(1);
    expect(zoomBox.y).toBeGreaterThanOrEqual(hudBox.y + hudBox.height - 1);
    expect(zoomBox.y + zoomBox.height).toBeLessThanOrEqual(900);
  }
});

test("mobile zoom controls stay visible bottom-left in both interfaces", async ({ map }) => {
  await map.setViewportSize({ width: 390, height: 844 });
  const base = map.url().split("?")[0];
  for (const preview of ["0", "2"]) {
    await map.goto(base + "?anim=canvas&preview=" + preview);
    await map.evaluate(() => localStorage.removeItem("meshcoreHudCollapsed"));
    await map.reload();
    const zoom = map.locator(".leaflet-control-zoom");
    const credits = map.locator(".leaflet-control-attribution");
    await expect(zoom).toBeVisible();
    const [zoomBox, creditsBox] = await Promise.all([zoom.boundingBox(), credits.boundingBox()]);
    expect(zoomBox.x).toBeLessThanOrEqual(12);
    expect(zoomBox.y + zoomBox.height).toBeLessThanOrEqual(creditsBox.y - 6);
    for (const button of await zoom.locator("a").all()) {
      const box = await button.boundingBox();
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.height).toBeGreaterThanOrEqual(44);
    }
    await map.locator("#hud-toggle").click();
    const hud = map.locator("#hud");
    await expect(hud).toBeVisible();
    const [hudBox, openZoomBox] = await Promise.all([hud.boundingBox(), zoom.boundingBox()]);
    expect(openZoomBox.y).toBeGreaterThanOrEqual(hudBox.y + hudBox.height - 1);
    await expect(zoom).toBeVisible();
  }
});

test("mobile zoom controls stay above wrapped map credits", async ({ map }) => {
  await map.setViewportSize({ width: 320, height: 568 });
  const base = map.url().split("?")[0];
  for (const preview of ["0", "2"]) {
    await map.goto(base + "?anim=canvas&preview=" + preview);
    const credits = map.locator(".leaflet-control-attribution");
    await credits.evaluate(el => el.append(" © OpenFreeMap © OpenMapTiles Data © OpenStreetMap contributors · Mapzen Terrain Tiles / AWS"));
    await expect.poll(async () => (await credits.boundingBox())?.height ?? 0).toBeGreaterThan(24);
    await expect.poll(async () => {
      const [zoomBox, creditsBox] = await Promise.all([
        map.locator(".leaflet-control-zoom").boundingBox(),
        credits.boundingBox(),
      ]);
      return zoomBox.y + zoomBox.height - creditsBox.y;
    }).toBeLessThanOrEqual(-6);
  }
});

test("2.0 is the default interface and Settings switches to the original interface", async ({ map }) => {
  const base = map.url().split("?")[0];
  await map.evaluate(() => localStorage.removeItem("meshcorePreviewMode"));
  await map.goto(base + "?anim=canvas");
  await expect(map.locator("html")).toHaveAttribute("data-preview", "2");
  await expect(map.locator("#preview-topbar")).toBeVisible();
  expect(await map.evaluate(() => localStorage.getItem("meshcorePreviewMode"))).toBeNull();
  await map.locator("#settings-toggle").click();
  await expect(map.locator("#preview-mode-block")).toBeVisible();
  await expect(map.locator("#preview-mode-select")).toHaveValue("2");
  await map.locator("#preview-mode-select").selectOption("classic");
  await expect(map.locator("html")).not.toHaveAttribute("data-preview", "2");
  expect(await map.evaluate(() => localStorage.getItem("meshcorePreviewMode"))).toBe("classic");
  await map.reload();
  await expect(map.locator("html")).not.toHaveAttribute("data-preview", "2");
  await map.locator("#settings-toggle").click();
  await expect(map.locator("#preview-mode-select")).toHaveValue("classic");
  await map.locator("#preview-mode-select").selectOption("2");
  await expect(map.locator("html")).toHaveAttribute("data-preview", "2");
  expect(await map.evaluate(() => localStorage.getItem("meshcorePreviewMode"))).toBe("2");
});

test("beta stores the preview choice and returns to the original UI without losing classic settings", async ({ map }) => {
  const base = map.url().split("?")[0];
  await map.evaluate(() => {
    localStorage.setItem("meshcoreFontSize", "xlarge");
    localStorage.setItem("meshcorePreviewMode", "classic");
  });
  await map.goto(base + "?anim=canvas");
  await expect(map.locator("html")).not.toHaveAttribute("data-preview", "2");
  await map.locator("#settings-toggle").click();
  await expect(map.locator("#preview-mode-block")).toBeVisible();
  await expect(map.locator("#preview-mode-select")).toHaveValue("classic");
  await expect(map.locator("#preview-exit-button")).toBeHidden();
  await map.locator("#preview-mode-select").selectOption("2");
  await expect(map.locator("html")).toHaveAttribute("data-preview", "2");
  await expect(map.locator("#packet-rate")).toHaveText("123");
  expect(await map.evaluate(() => localStorage.getItem("meshcorePreviewMode"))).toBe("2");
  expect(await map.evaluate(() => localStorage.getItem("meshcoreFontSize"))).toBe("xlarge");
  expect(await map.evaluate(() => localStorage.getItem("meshcorePreviewFontSize"))).toBe("xxlarge");
  await map.locator("#settings-toggle").click();
  await expect(map.locator("#preview-mode-select")).toHaveValue("2");
  await expect(map.locator("#preview-exit-button")).toBeVisible();
  await map.locator("#preview-exit-button").click();
  await expect(map.locator("html")).not.toHaveAttribute("data-preview", "2");
  await expect(map.locator("#packet-rate")).toHaveText("123");
  expect(await map.evaluate(() => localStorage.getItem("meshcorePreviewMode"))).toBe("classic");
  expect(await map.evaluate(() => localStorage.getItem("meshcoreFontSize"))).toBe("xlarge");
  await map.locator("#settings-toggle").click();
  await expect(map.locator("#preview-mode-select")).toHaveValue("classic");
  await expect(map.locator("#font-size-select")).toHaveValue("xlarge");
});

test("preview=0 overrides a stored preview choice without changing it", async ({ map }) => {
  const base = map.url().split("?")[0];
  await map.evaluate(() => localStorage.setItem("meshcorePreviewMode", "2"));
  await map.goto(base + "?preview=0");
  await expect(map.locator("html")).not.toHaveAttribute("data-preview", "2");
  expect(await map.evaluate(() => localStorage.getItem("meshcorePreviewMode"))).toBe("2");
  await map.locator("#settings-toggle").click();
  await expect(map.locator("#preview-mode-select")).toHaveValue("classic");
});

test("OSM is the default base layer and manual choices stay persisted", async ({ map }) => {
  const base = map.url().split("?")[0];
  await map.route("https://tiles.openfreemap.org/styles/liberty", route => route.fulfill({
    json: { version: 8, sources: {}, layers: [{ id: "background", type: "background", paint: { "background-color": "#f4f6f7" } }] },
  }));
  await map.evaluate(() => {
    localStorage.removeItem("meshcoreBaseLayer");
    localStorage.removeItem("meshcoreBaseLayerExplicit");
  });
  await map.goto(base + "?anim=canvas");
  await expect(map.locator('[data-layer="osm"]')).toHaveClass(/active/);
  await expect(map.locator("#winter-layer-options")).toBeHidden();
  expect(await map.evaluate(() => localStorage.getItem("meshcoreBaseLayer"))).toBeNull();
  await map.locator('[data-layer="winter"]').click();
  await expect(map.locator("#winter-layer-options")).toBeVisible();
  await expect.poll(() => map.evaluate(() => localStorage.getItem("meshcoreBaseLayer"))).toBe("winter");
  expect(await map.evaluate(() => localStorage.getItem("meshcoreBaseLayerExplicit"))).toBe("1");
  await map.reload();
  await expect(map.locator('[data-layer="winter"]')).toHaveClass(/active/);
});

test("legacy stored settings from older builds load cleanly in Preview", async ({ map }) => {
  const base = map.url().split("?")[0];
  await map.addInitScript(() => {
    localStorage.setItem("meshcoreBaseLayer", "versatiles");
    localStorage.setItem("meshcoreFontSize", "xlarge");
    localStorage.setItem("meshcorePreviewMode", "2");
    localStorage.setItem("meshcoreTheme", "dark");
    localStorage.setItem("meshcoreRouteRetentionMs", "60000");
    localStorage.setItem("meshcoreShowNodeLabels", "true");
  });
  await map.goto(base + "?anim=canvas");
  await expect(map.locator("html")).toHaveAttribute("data-preview", "2");
  await expect(map.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(map.locator("html")).toHaveAttribute("data-font-size", "xxlarge");
  await expect(map.locator("#font-size-select")).toHaveValue("xxlarge");
  expect(await map.evaluate(() => localStorage.getItem("meshcoreFontSize"))).toBe("xlarge");
  await expect(map.locator('[data-layer="osm"]')).toHaveClass(/active/);
  await expect(map.locator('#base-layer-buttons [data-layer="versatiles"]')).toHaveCount(0);
  await expect(map.locator("#observers-toggle")).toBeChecked();
  await map.goto(base + "?preview=0&anim=canvas");
  await expect(map.locator("html")).not.toHaveAttribute("data-preview", "2");
  await expect(map.locator("#font-size-select")).toHaveValue("xlarge");
  await expect(map.locator('#base-layer-buttons [data-layer="versatiles"]')).toHaveCount(0);
  expect(await map.evaluate(() => localStorage.getItem("meshcoreFontSize"))).toBe("xlarge");
});

test("activity map switches traffic and node intensity modes", async ({ map }) => {
  const base = map.url().split("?")[0];
  await map.goto(base + "?preview=2&anim=canvas");
  await expect(map.locator("#packet-rate")).toHaveText("123");
  const block = map.locator("#analytics-map-block");
  await expect(block).toBeVisible();
  await expect(map.locator('[data-preview-layer-section="analytics"]')).toBeVisible();
  await map.locator('[data-analytics-mode="traffic"]').click();
  await expect(map.locator('[data-analytics-mode="traffic"]')).toHaveAttribute("aria-pressed", "true");
  await expect(map.locator("#analytics-map-note")).toContainText("Zobrazeno 2 bodů");
  await expect(map.locator("#analytics-map-note")).toContainText("maximum 12");
  await map.locator('[data-analytics-mode="nodes"]').click();
  await expect(map.locator("#analytics-map-note")).toContainText("maximum 14");
  await map.locator('[data-analytics-mode=""]').click();
  await expect(map.locator("#analytics-map-note")).toContainText("Velikost kruhů odpovídá aktivitě");
});

test("activity map shows link density, SNR, telemetry and network growth modes", async ({ map }) => {
  const base = map.url().split("?")[0];
  const nodeNow = "2026-06-15T12:00:00Z";
  const nodeTime = Date.parse(nodeNow);
  await map.route("**/beta/api/nodes*", route => route.fulfill({
    json: {
      nodes: [
        {
          name: "Test Alfa",
          public_key: "AA11".repeat(16),
          lat: 50.08,
          lon: 14.43,
          role: "repeater",
          relay_count_24h: 12,
          advert_count_24h: 2,
          health: { batteryMv: 4120, temperatureC: 23 },
          last_seen: nodeNow,
          first_seen: new Date(nodeTime - 2 * 86_400_000).toISOString(),
          hash_size: 2,
        },
        {
          name: "Test Beta",
          public_key: "BB22".repeat(16),
          lat: 49.98,
          lon: 14.92,
          role: "companion",
          relay_count_24h: 4,
          advert_count_24h: 0,
          last_seen: nodeNow,
          first_seen: new Date(nodeTime - 60 * 86_400_000).toISOString(),
          hash_size: 2,
        },
      ],
    },
  }));
  await map.route("**/beta/api/network-health**", route => route.fulfill({
    json: {
      links: [{
        a: "AA11".repeat(16),
        b: "BB22".repeat(16),
        observations: 12,
        continuity: 0.75,
        buckets: 72,
        bucketCount: 96,
        gapCount: 1,
        maxGapMs: 900_000,
        snr: { samples: 8, avg: 7.5, deltaDb: null },
      }],
    },
  }));
  await map.goto(base + "?preview=2&anim=canvas");
  const note = map.locator("#analytics-map-note");
  const newLinks = map.locator('[data-analytics-mode="links"] .settings-new-dot');
  await expect(newLinks).toBeVisible();
  await map.locator('[data-analytics-mode="links"]').click();
  await expect(newLinks).toBeHidden();
  expect(await map.evaluate(() => localStorage.getItem("meshcoreActivityLinks21Seen"))).toBe("1");
  await expect(map.locator('[data-analytics-mode="links"]')).toHaveAttribute("aria-pressed", "true");
  await expect(note).toContainText("Zobrazeno 1 spojů");
  await expect(note).toContainText("maximum 12 pozorování");
  await map.locator('[data-analytics-mode="snr"]').click();
  await expect(note).toContainText("Zobrazeno 1 spojů se SNR");
  await map.locator('[data-analytics-mode="telemetry"]').click();
  await expect(note).toContainText("Zobrazeno 1 nodů s telemetrií");
  await map.locator('[data-analytics-mode="growth"]').click();
  await expect(note).toContainText("Zobrazeno 2 nodů podle stáří v síti");
});

test("preview history playback pauses, steps, changes speed and compares windows", async ({ map }) => {
  const base = map.url().split("?")[0];
  const now = await map.evaluate(() => Date.now());
  let counter = 0;
  const packetFor = (timestamp) => {
    counter += 1;
    const iso = new Date(timestamp).toISOString();
    return {
      id: counter,
      hash: counter.toString(16).padStart(8, "0").toUpperCase(),
      payload_type: 2,
      timestamp: iso,
      first_seen: iso,
      latest: iso,
      path_json: '["AA11","BB22"]',
      resolved_path: ["AA11".repeat(16), "BB22".repeat(16)],
      observer_id: "TEST",
      observer_name: "Test Observer",
      snr: 7,
    };
  };
  await map.route("**/beta/api/history**", async (route) => {
    const url = new URL(route.request().url());
    const hasUntil = url.searchParams.has("until");
    const since = Number(url.searchParams.get("since"));
    const until = hasUntil ? Number(url.searchParams.get("until")) : now;
    const mid = Math.floor((since + until) / 2);
    await route.fulfill({
      json: {
        packets: [packetFor(mid)],
        since,
        truncated: false,
        ...(hasUntil ? { until } : {}),
      },
    });
  });
  const overviewRequests = [];
  await map.route("**/beta/api/network-overview**", async (route) => {
    const url = new URL(route.request().url());
    const until = Number(url.searchParams.get("until"));
    overviewRequests.push({ hours: Number(url.searchParams.get("hours")), until });
    const current = until >= now - 1000;
    await route.fulfill({
      json: {
        packets: {
          total: current ? 120 : 60,
          uniqueHashes: current ? 80 : 60,
          observers: current ? 3 : 2,
          snr: { samples: 10, avg: current ? 6 : 3 },
          hops: { samples: 10, avg: 2 },
        },
      },
    });
  });
  await map.goto(base + "?preview=2&anim=canvas");
  await map.clock.pauseAt(new Date(now + 60_000));
  await expect(map.locator("#preview-playback")).toBeHidden();
  await map.locator('[data-preview-window-ms="3600000"]').click();
  const playback = map.locator("#preview-playback");
  const status = map.locator("#preview-playback-status");
  await expect(playback).toBeVisible();
  await expect(map.locator("#preview-playback-dot")).toBeVisible();

  await map.locator("#preview-playback-prev").click();
  await expect(map.locator("#preview-playback-dot")).toBeHidden();
  expect(await map.evaluate(() => localStorage.getItem("meshcorePreviewPlaybackSeen"))).toBe("1");
  await expect(status).toContainText("11/12");
  await expect(status).toContainText("trasy v úseku: 1");
  await expect(map.locator("#preview-playback-note")).toContainText("odvozené");
  await expect(map.locator("#route-count")).toHaveText("11");
  await map.locator("#preview-playback-next").click();
  await expect(status).toContainText("12/12");
  await expect(map.locator("#route-count")).toHaveText("12");
  await expect(map.locator("#preview-playback-next")).toBeDisabled();

  await map.locator("#preview-playback-reset").click();
  await expect(status).toContainText("Přehrávání se spustí");
  await map.locator("#preview-playback-speed").selectOption("8");
  await map.locator("#preview-playback-toggle").click();
  await expect(map.locator("#preview-playback-toggle")).toHaveAttribute("aria-pressed", "true");
  await map.clock.runFor(1000);
  await expect(status).toContainText("5/12");
  await expect(map.locator("#preview-playback-toggle")).toHaveAttribute("aria-pressed", "true");
  await map.locator("#preview-playback-toggle").click();
  await expect(map.locator("#preview-playback-toggle")).toHaveAttribute("aria-pressed", "false");
  const pausedTime = await map.locator("#preview-playback-time").textContent();
  await map.clock.runFor(1000);
  await expect(map.locator("#preview-playback-time")).toHaveText(pausedTime);
  await map.locator("#preview-playback-toggle").click();
  await map.clock.runFor(4000);
  await expect(map.locator("#preview-playback-toggle")).toHaveAttribute("aria-pressed", "false");
  await expect(status).toContainText("12/12");
  await expect(map.locator("#route-count")).toHaveText("12");

  await map.locator("#preview-playback-compare").click();
  const compare = map.locator("#preview-playback-compare-panel");
  await expect(compare).toBeVisible();
  await expect(compare).toContainText("Porovnání časových oken");
  await expect(compare).toContainText("120");
  await expect(compare).toContainText("60");
  await expect(compare).toContainText("+100 %");
  expect(overviewRequests).toHaveLength(2);
  expect(overviewRequests.every(request => request.hours === 1)).toBe(true);
  const untils = overviewRequests.map(request => request.until).sort((a, b) => a - b);
  expect(untils[1] - untils[0]).toBe(3_600_000);
  await map.locator('#preview-timeline [data-preview-window-ms="0"]').click();
  await expect(playback).toBeHidden();
});

test("observers are visible on the map by default and can still be hidden", async ({ map }) => {
  const base = map.url().split("?")[0];
  const now = await map.evaluate(() => new Date().toISOString());
  await map.route("**/beta/api/observers*", route => route.fulfill({
    json: {
      observers: [{
        id: "AA11".repeat(16),
        name: "Default Observer",
        iata: "PRG",
        last_seen: now,
        packet_count: 10,
        packetsLastHour: 4,
      }],
    },
  }));
  await map.goto(base + "?preview=2&anim=canvas");
  await expect(map.locator("#observers-toggle")).toBeChecked();
  await expect(map.locator("#map")).toHaveClass(/observers-visible/);
  await map.locator("#observers-toggle").uncheck();
  await expect(map.locator("#map")).not.toHaveClass(/observers-visible/);
  await map.locator("#observers-toggle").check();
  await expect(map.locator("#map")).toHaveClass(/observers-visible/);
  await map.goto(base + "?preview=2&anim=canvas&observers=0");
  await expect(map.locator("#observers-toggle")).not.toBeChecked();
  await expect(map.locator("#map")).not.toHaveClass(/observers-visible/);
  await map.goto(base + "?preview=2&anim=canvas&health=1");
  await expect(map.locator("#observers-toggle")).toBeChecked();
  await expect(map.locator("#map")).not.toHaveClass(/observers-visible/);
  await map.locator("#health-only-toggle").uncheck();
  await expect(map.locator("#map")).toHaveClass(/observers-visible/);
});

test("network health shows documented continuity, outages and unusual changes", async ({ map }) => {
  const base = map.url().split("?")[0];
  const now = await map.evaluate(() => Date.now());
  await map.route("**/beta/api/network-health**", async (route) => {
    const url = new URL(route.request().url());
    expect(url.searchParams.get("hours")).toBe("24");
    await route.fulfill({
      json: {
        generatedAt: new Date(now).toISOString(),
        since: now - 86_400_000,
        until: now,
        hours: 24,
        bucketMs: 900_000,
        bucketCount: 96,
        filters: { types: "all", minHashBytes: 1 },
        method: {
          bucketMs: 900_000,
          bucketCount: 96,
          minObservations: 5,
          minSnrSamples: 4,
          snrDeltaDb: 6,
          activityChangeRatio: 2,
          activityMinHalfObservations: 2,
          rules: { continuity: "observed_buckets / bucket_count" },
        },
        summary: {
          packets: 120,
          observations: 340,
          links: 4,
          linksWithGaps: 2,
          outages: 3,
          anomalies: 2,
          snrChanges: 1,
          activityChanges: 1,
          averageContinuity: 0.875,
        },
        links: [
          { a: "AA11".repeat(16), b: "BB22".repeat(16), observations: 20, continuity: 0.75, buckets: 72, bucketCount: 96, gapCount: 1, maxGapMs: 900_000, snr: { avg: 7.5, deltaDb: 6.5 } },
          { a: "BB22".repeat(16), b: "CC33".repeat(16), observations: 12, continuity: 0.5, buckets: 48, bucketCount: 96, gapCount: 2, maxGapMs: 1_800_000, snr: { avg: 5, deltaDb: null } },
        ],
        outages: [{
          a: "AA11".repeat(16),
          b: "BB22".repeat(16),
          from: now - 86_400_000 + 1_000,
          to: now - 86_400_000 + 901_000,
          durationMs: 900_000,
          missingBuckets: 1,
        }],
        anomalies: [
          { type: "snr_shift", a: "AA11".repeat(16), b: "BB22".repeat(16), observations: 20, firstHalfAvgDb: 4, secondHalfAvgDb: 10.5, deltaDb: 6.5, firstHalfSamples: 10, secondHalfSamples: 10, thresholdDb: 6 },
          { type: "activity_change", a: "BB22".repeat(16), b: "CC33".repeat(16), observations: 12, firstHalfObservations: 4, secondHalfObservations: 12, ratio: 3, changePercent: 200, thresholdRatio: 2 },
        ],
        truncated: { links: false, outages: false, anomalies: false },
      },
    });
  });
  await map.goto(base + "?preview=2&anim=canvas");
  await map.locator("#stats-toggle").click();
  const health = map.locator("#network-health");
  await expect(health).toBeVisible();
  await expect(health).toContainText("Zdraví sítě");
  await expect(health).toContainText("Průměrná spojitost");
  await expect(health).toContainText("87,5 %");
  await expect(health).toContainText("Test Alfa ↔ Test Beta");
  await expect(health).toContainText("75,0 %");
  await expect(health).toContainText("SNR 4,0 → 10,5 dB (+6,5)");
  await expect(health).toContainText("Aktivita 4 → 12 (+200 %)");
  await expect(health).toContainText("Výpočet: úseky 15 min");
  await expect(health).toContainText("spojitost = pozorované úseky / všechny úseky");
  await expect(health).toContainText("posun průměru SNR ≥ 6 dB");
  const fontSize = async locator => parseFloat(await locator.evaluate(element => getComputedStyle(element).fontSize));
  expect(await fontSize(health.locator(".network-health-list li > span").first())).toBeGreaterThanOrEqual(12);
  expect(await fontSize(health.locator(".network-health-list li > small").first())).toBeGreaterThanOrEqual(12);
  expect(await fontSize(health.locator(".network-health-method"))).toBeGreaterThanOrEqual(12);
  const healthBox = await health.boundingBox();
  expect(healthBox.width).toBeGreaterThan(320);
});

test("statistics panel uses one scroll area and keeps visitor peaks visible", async ({ map }) => {
  await map.setViewportSize({ width: 390, height: 844 });
  const base = map.url().split("?")[0];
  const now = await map.evaluate(() => Date.now());
  const key = (index) => index.toString(16).padStart(2, "0").repeat(32);
  await map.route("**/beta/api/visit-stats**", route => route.fulfill({
    json: {
      today: { visits: 1234, uniqueVisitors: 789, peakViewers: 55 },
      totals: { visits: 98765, peakViewers: 91 },
      series: [],
    },
  }));
  await map.route("**/beta/api/network-overview**", route => route.fulfill({
    json: {
      packets: {
        total: 611800,
        uniqueHashes: 123456,
        byType: Array.from({ length: 12 }, (_, index) => ({ type: index, count: 25000 - index * 1700 })),
        snr: { samples: 500, avg: 7.2, min: -5, max: 15 },
        hops: { samples: 400, avg: 2.1, min: 1, max: 6 },
      },
      resources: {
        mqtt: { connected: true },
        nodes: { present: true, stale: false },
        stats: { present: true, stale: false },
        storedPackets: 500416,
      },
    },
  }));
  await map.route("**/beta/api/network-health**", route => route.fulfill({
    json: {
      generatedAt: new Date(now).toISOString(),
      since: now - 86_400_000,
      until: now,
      hours: 24,
      bucketMs: 900_000,
      bucketCount: 96,
      filters: { types: "all", minHashBytes: 1 },
      method: {
        bucketMs: 900_000, bucketCount: 96, minObservations: 5,
        snrDeltaDb: 6, activityChangeRatio: 2,
        rules: { continuity: "observed_buckets / bucket_count" },
      },
      summary: {
        packets: 500416, observations: 80772, links: 2126, linksWithGaps: 2114,
        outages: 23246, anomalies: 734, snrChanges: 0, activityChanges: 734,
        averageContinuity: 0.201,
      },
      links: Array.from({ length: 6 }, (_, index) => ({
        a: key(index), b: key(index + 1), observations: 20, continuity: 0.5,
        buckets: 48, bucketCount: 96, gapCount: 2, maxGapMs: 1_800_000,
      })),
      outages: Array.from({ length: 4 }, (_, index) => ({
        a: key(index), b: key(index + 1), from: now - 3_600_000, to: now - 2_700_000,
        durationMs: 900_000, missingBuckets: 1,
      })),
      anomalies: Array.from({ length: 4 }, (_, index) => ({
        type: "snr_shift", a: key(index), b: key(index + 1), observations: 20,
        firstHalfAvgDb: 4, secondHalfAvgDb: 10.5, deltaDb: 6.5,
        firstHalfSamples: 10, secondHalfSamples: 10, thresholdDb: 6,
      })),
      truncated: { links: false, outages: false, anomalies: false },
    },
  }));

  await map.goto(base + "?preview=2&anim=canvas");
  await map.locator("#hud-toggle").click();
  await map.locator("#stats-toggle").click();
  await map.locator("#preview-collapse").click();

  const panel = map.locator("#stats-panel");
  const visits = map.locator("#stats-visits");
  await expect(panel).toBeVisible();
  await expect(visits).toBeVisible();
  await expect(visits).toBeInViewport();
  await expect(visits).toContainText("Max návštěvníků");
  await expect(visits).toContainText(/dnes\s55/);
  await expect(visits).toContainText(/celkem\s91/);
  await expect(visits).toContainText(/1\s234 návštěv/);
  await expect(visits).toContainText(/789 unikátních/);
  await expect(visits).toContainText(/98\s765 návštěv/);

  const layout = await panel.evaluate((element) => {
    const scroll = element.querySelector(".stats-scroll");
    const nestedScrolls = [...element.querySelectorAll("*")].filter((node) => {
      if (node === scroll) return false;
      const overflowY = getComputedStyle(node).overflowY;
      return (overflowY === "auto" || overflowY === "scroll")
        && node.scrollHeight > node.clientHeight + 1;
    }).map(node => node.id || node.className || node.tagName);
    const panelBox = element.getBoundingClientRect();
    const scrollBox = scroll.getBoundingClientRect();
    const visitsBox = element.querySelector("#stats-visits").getBoundingClientRect();
    return {
      nestedScrolls,
      overflowY: getComputedStyle(scroll).overflowY,
      scrollHeight: scroll.scrollHeight,
      clientHeight: scroll.clientHeight,
      panelTop: panelBox.top,
      panelBottom: panelBox.bottom,
      scrollBottom: scrollBox.bottom,
      visitsTop: visitsBox.top,
      visitsBottom: visitsBox.bottom,
      viewportHeight: window.innerHeight,
    };
  });
  expect(layout.nestedScrolls).toEqual([]);
  expect(layout.overflowY).toBe("auto");
  expect(layout.scrollHeight).toBeGreaterThan(layout.clientHeight);
  expect(layout.panelTop).toBeGreaterThanOrEqual(0);
  expect(layout.panelBottom).toBeLessThanOrEqual(layout.viewportHeight);
  expect(layout.visitsTop).toBeGreaterThanOrEqual(layout.scrollBottom);
  expect(layout.visitsBottom).toBeLessThanOrEqual(layout.panelBottom);

  await map.setViewportSize({ width: 1440, height: 520 });
  await expect(panel).toBeVisible();
  await expect(visits).toBeInViewport();
  const desktopBox = await panel.boundingBox();
  expect(desktopBox.y + desktopBox.height).toBeLessThanOrEqual(520);

  const scroll = map.locator("#stats-scroll");
  await scroll.evaluate(element => { element.scrollTop = element.scrollHeight; });
  await expect.poll(() => scroll.evaluate(element => element.scrollTop)).toBeGreaterThan(0);
  await expect(map.locator("#stats-list")).toBeInViewport();
});

test("preview export uses range and filters and builds a network report", async ({ map }) => {
  const base = map.url().split("?")[0];
  const now = await map.evaluate(() => Date.now());
  const reportRequests = [];
  await map.route("**/beta/api/network-report**", async (route) => {
    const url = new URL(route.request().url());
    reportRequests.push(Object.fromEntries(url.searchParams));
    await route.fulfill({
      json: {
        generatedAt: new Date(now).toISOString(),
        from: Number(url.searchParams.get("from")),
        to: Number(url.searchParams.get("to")),
        hours: 24,
        filters: {
          types: url.searchParams.get("types"),
          minHashBytes: Number(url.searchParams.get("minHashBytes")),
        },
        bucketMs: 900_000,
        bucketCount: 96,
        method: {
          bucketMs: 900_000,
          bucketCount: 96,
          minObservations: 5,
          snrDeltaDb: 6,
          activityChangeRatio: 2,
          rules: { continuity: "observed_buckets / bucket_count" },
        },
        summary: {
          packets: 120,
          observations: 340,
          links: 4,
          linksWithGaps: 1,
          outages: 1,
          anomalies: 0,
          snrChanges: 0,
          activityChanges: 0,
          averageContinuity: 0.875,
        },
        links: [{
          a: "AA11".repeat(16),
          b: "BB22".repeat(16),
          observations: 20,
          continuity: 0.75,
          buckets: 72,
          bucketCount: 96,
          gapCount: 1,
          maxGapMs: 900_000,
          snr: { avg: 7.5, deltaDb: null },
        }],
        outages: [],
        anomalies: [],
        truncated: { links: false, outages: false, anomalies: false },
      },
    });
  });
  await map.goto(base + "?preview=2&anim=canvas");
  const exportButton = map.locator("#export-toggle");
  await expect(exportButton).toBeVisible();
  await expect(map.locator("#export-new-dot")).toBeVisible();
  await exportButton.click();
  await expect(map.locator("#export-dialog")).toBeVisible();
  await expect(map.locator("#export-new-dot")).toBeHidden();
  await expect(map.locator("#export-range-wrap")).toBeHidden();
  await expect(map.locator("#export-role-wrap")).toBeVisible();
  await expect(map.locator("#export-filter-row")).toBeHidden();

  await map.locator("#export-dataset").selectOption("report");
  await expect(map.locator("#export-range-wrap")).toBeVisible();
  await expect(map.locator("#export-role-wrap")).toBeHidden();
  await expect(map.locator("#export-filter-row")).toBeVisible();
  await expect(map.locator("#export-search-wrap")).toBeHidden();
  await expect(map.locator("#export-format")).toHaveValue("csv");
  await map.locator("#export-range").selectOption("24h");
  await map.locator("#export-types").selectOption("primary");
  await map.locator("#export-hash").selectOption("2");
  await expect(map.locator("#export-summary")).toContainText("Report se sestaví");

  const csvDownloadPromise = map.waitForEvent("download");
  await map.locator("#export-download").click();
  const csvDownload = await csvDownloadPromise;
  expect(csvDownload.suggestedFilename()).toMatch(/^meshcore-report-\d{8}\.csv$/);
  const csvStream = await csvDownload.createReadStream();
  const csvChunks = [];
  for await (const chunk of csvStream) csvChunks.push(chunk);
  const csv = Buffer.concat(csvChunks).toString("utf8");
  expect(csv).toContain("section;subject;metric;value;detail");
  expect(csv).toContain("average_continuity_pct;87.5");
  expect(csv).toContain("Test Alfa ↔ Test Beta;continuity_pct;75");
  expect(reportRequests).toHaveLength(1);
  expect(reportRequests[0].types).toBe("primary");
  expect(reportRequests[0].minHashBytes).toBe("2");
  expect(Number(reportRequests[0].to) - Number(reportRequests[0].from)).toBe(86_400_000);

  await map.locator("#export-format").selectOption("json");
  const jsonDownloadPromise = map.waitForEvent("download");
  await map.locator("#export-download").click();
  const jsonDownload = await jsonDownloadPromise;
  expect(jsonDownload.suggestedFilename()).toMatch(/\.json$/);
  const jsonStream = await jsonDownload.createReadStream();
  const jsonChunks = [];
  for await (const chunk of jsonStream) jsonChunks.push(chunk);
  expect(JSON.parse(Buffer.concat(jsonChunks).toString("utf8")).summary.links).toBe(4);

  await map.locator("#export-dataset").selectOption("routes");
  await expect(map.locator("#export-format")).toHaveValue("geojson");
  await map.locator("#export-format").selectOption("csv");
  await map.locator("#export-range").selectOption("custom");
  await expect(map.locator("#export-custom-range")).toBeVisible();
  await map.locator("#export-from").fill("2020-01-01T10:00");
  await map.locator("#export-to").fill("2020-01-01T12:00");
  await expect(map.locator("#export-summary")).toContainText("Trasy se načtou");
  const historyRequest = map.waitForRequest(request => request.url().includes("/api/history?") && request.url().includes("until="));
  const routeDownloadPromise = map.waitForEvent("download");
  await map.locator("#export-download").click();
  const requestedUrl = new URL((await historyRequest).url());
  const expected = await map.evaluate(() => ({
    from: new Date("2020-01-01T10:00").getTime(),
    to: new Date("2020-01-01T12:00").getTime(),
  }));
  expect(Number(requestedUrl.searchParams.get("since"))).toBe(expected.from);
  expect(Number(requestedUrl.searchParams.get("until"))).toBe(expected.to);
  const routeDownload = await routeDownloadPromise;
  expect(routeDownload.suggestedFilename()).toMatch(/^meshcore-routes-\d{8}\.csv$/);
});

test("network overview shows node roles, packet types, SNR, hops and resources", async ({ map }) => {
  const base = map.url().split("?")[0];
  const until = await map.evaluate(() => Date.now());
  await map.route("**/beta/api/network-overview**", route => route.fulfill({
    json: {
      generatedAt: new Date(until).toISOString(),
      hours: 24,
      since: until - 86_400_000,
      until,
      packets: {
        total: 120,
        uniqueHashes: 80,
        observers: 3,
        byType: [{ type: 4, count: 30 }, { type: 5, count: 90 }],
        snr: { samples: 90, avg: 5.5, min: -1, max: 12 },
        hops: { samples: 90, avg: 2.2, min: 1, max: 4 },
      },
      resources: {
        mqtt: { enabled: true, connected: true },
        nodes: { present: true, stale: false },
        stats: { present: true, stale: false },
        storedPackets: 1234,
      },
    },
  }));
  await map.goto(base + "?preview=2&anim=canvas");
  await expect(map.locator("#packet-rate")).toHaveText("123");
  await map.locator("#stats-toggle").click();
  const overview = map.locator("#network-overview");
  await expect(overview).toBeVisible();
  await expect(overview).toContainText("Přehled sítě · 24 h");
  await expect(overview).toContainText("Aktivní nody");
  await expect(overview).toContainText("2 / 2");
  await expect(overview).toContainText("1 / 1");
  await expect(overview).toContainText("ADVERT");
  await expect(overview).toContainText("CHANNEL");
  await expect(overview).toContainText("5,5 dB");
  await expect(overview).toContainText("2,2");
  await expect(overview).toContainText("připojeno");
  await expect(overview).toContainText("1 234");
});

test("preview translates saved font size without changing the standard setting", async ({ map }) => {
  const base = map.url().split("?")[0];
  await map.evaluate(() => localStorage.setItem("meshcoreFontSize", "xlarge"));
  await map.goto(base + "?preview=2");
  await expect(map.locator("#font-size-select")).toHaveValue("xxlarge");
  await expect(map.locator("html")).toHaveAttribute("data-font-size", "xxlarge");
  await map.locator("#settings-toggle").click();
  await map.locator("#font-size-select").selectOption("normal");
  expect(await map.evaluate(() => localStorage.getItem("meshcoreFontSize"))).toBe("xlarge");
  await map.reload();
  await expect(map.locator("#font-size-select")).toHaveValue("normal");
  await map.goto(base + "?preview=0");
  await expect(map.locator("#font-size-select")).toHaveValue("xlarge");
});

test("timeline ignores legacy bounds and keeps the selected preset after filtering", async ({ map }) => {
  const base = map.url().split("?")[0];
  await map.goto(base + "?preview=2&from=1577872800000&to=1577880000000");
  const modes = map.locator("#preview-timeline-modes button");
  await expect(modes).toHaveText(["Živě", "15 min", "1 h", "6 h", "24 h"]);
  await expect(modes.first()).toHaveAttribute("aria-pressed", "true");
  await expect(map.locator("#preview-timeline input[type=datetime-local]")).toHaveCount(0);
  for (const control of [modes.nth(2), map.locator("#other-types-toggle")]) {
    const request = map.waitForRequest(req => req.url().includes("/api/history?"));
    await control.click();
    const params = new URL((await request).url()).searchParams;
    expect(params.has("until")).toBe(false);
    expect(Number(params.get("since"))).toBeGreaterThan(1577880000000);
    await expect(modes.nth(2)).toHaveAttribute("aria-pressed", "true");
  }
  await modes.first().click();
  await expect(modes.first()).toHaveAttribute("aria-pressed", "true");
});

test("preview opt-in mounts the 2.0 shell and updates the time window", async ({ map }) => {
  const base = map.url().split("?")[0];
  const standardFontSize = await map.locator("#activity-toggle").evaluate(element => parseFloat(getComputedStyle(element).fontSize));
  await map.goto(base + "?anim=canvas&preview=2");
  await expect(map.locator("#packet-rate")).toHaveText("123");
  await expect(map.locator("html")).toHaveAttribute("data-preview", "2");
  await expect(map.locator("html")).toHaveAttribute("data-font-size", "normal");
  await expect(map.locator("#font-size-select")).toHaveValue("normal");

  await expect(map.locator("#preview-topbar")).toBeVisible();
  const search = map.getByRole("searchbox", { name: "Hledat na mapě…" });
  const searchToggle = map.locator("#preview-search-toggle");
  const status = map.locator("#preview-status-toggle");
  const settings = map.locator("#settings-toggle");
  const logo = map.getByRole("button", { name: "MeshCore CZ · Ovládání mapy" });
  const quickActions = map.locator("#preview-quick-actions");
  await expect(search).toBeHidden();
  await expect(searchToggle).toBeVisible();
  await expect(searchToggle).toHaveAttribute("aria-expanded", "false");
  await expect(logo.locator(".brand-logo")).toBeVisible();
  await expect(logo.locator(".brand-flag")).toBeVisible();
  await expect(status).toBeHidden();
  await expect(map.locator("#preview-status-slot")).toBeHidden();
  const [logoBox, toggleBox, settingsBox] = await Promise.all([
    logo.boundingBox(), searchToggle.boundingBox(), settings.boundingBox(),
  ]);
  expect(toggleBox.x).toBeGreaterThan(logoBox.x + logoBox.width);
  expect(toggleBox.y).toBe(settingsBox.y);
  expect(toggleBox.height).toBe(48);
  await searchToggle.click();
  await expect(searchToggle).toHaveAttribute("aria-expanded", "true");
  await expect(search).toBeVisible();
  await expect(search).toBeFocused();
  await expect.poll(async () => Math.round((await search.boundingBox()).width)).toBe(380);
  const searchBox = await search.boundingBox();
  expect(searchBox.width).toBe(380);
  expect(searchBox.x).toBeGreaterThan(toggleBox.x + toggleBox.width);
  expect(settingsBox.x - searchBox.x - searchBox.width).toBeGreaterThan(250);
  expect(searchBox.y).toBe(settingsBox.y);
  expect((await quickActions.boundingBox()).y).toBe(settingsBox.y);
  await expect(quickActions.locator("#theme-toggle")).toBeVisible();
  await expect(quickActions.locator("#lang-toggle")).toHaveText("EN");
  await expect(quickActions.locator("#meshcore-site-link")).toHaveAttribute("href", "https://meshcore.cz/");
  await map.keyboard.press("Escape");
  await expect(search).toBeHidden();
  await expect(searchToggle).toHaveAttribute("aria-expanded", "false");
  await searchToggle.click();
  await expect(search).toBeVisible();
  await search.fill("Test Alfa");
  await expect(map.locator("#search-results")).toContainText("Test Alfa");
  await search.press("Escape");
  await expect(search).toBeHidden();
  await expect(searchToggle).toHaveAttribute("aria-expanded", "false");
  await expect(map.locator("#preview-nav")).toHaveCount(0);
  const hud = map.locator("#hud");
  const tools = hud.locator(".map-actions");
  await expect(tools).toBeVisible();
  await expect(tools.locator("#node-list-toggle")).toBeVisible();
  await expect(tools.locator("#activity-toggle")).toBeVisible();
  const toolFontSize = await tools.locator("#activity-toggle").evaluate(element => parseFloat(getComputedStyle(element).fontSize));
  expect(toolFontSize).toBeCloseTo(standardFontSize, 2);
  expect(toolFontSize).toBeCloseTo(12.1875, 2);
  await expect(logo).toHaveAttribute("aria-expanded", "true");
  await logo.click();
  await expect(logo).toHaveAttribute("aria-expanded", "false");
  await expect(hud).toBeHidden();
  await logo.click();
  await expect(logo).toHaveAttribute("aria-expanded", "true");
  await expect(hud).toBeVisible();
  await expect(map.locator("#preview-timeline")).toBeVisible();
  await expect(map.locator(".preview-layer-section")).toHaveCount(5);
  await expect(map.locator('#base-layer-buttons [data-layer="versatiles"]')).toHaveCount(0);
  await expect(map.locator('[data-preview-layer-section="base"] summary')).toContainText("Podklad mapy");
  await expect(map.locator('[data-preview-layer-section="nodes"] #node-labels-toggle')).toBeVisible();
  await expect(map.locator('[data-preview-layer-section="routes"] #hide-routes-toggle')).toBeVisible();
  await map.locator('[data-preview-layer-section="legend"] summary').click();
  await expect(map.locator('[data-preview-layer-section="legend"]')).not.toHaveAttribute("open");
  await map.locator('[data-preview-layer-section="legend"] summary').click();
  const timelineBox = await map.locator("#preview-timeline").boundingBox();
  const hudBox = await hud.boundingBox();
  const toolsBox = await tools.boundingBox();
  expect(hudBox.x).toBe(logoBox.x);
  expect(toolsBox.y + toolsBox.height).toBeLessThan(timelineBox.y);
  const metrics = hud.locator(".metrics");
  const metricsBox = await metrics.boundingBox();
  expect(metricsBox.y).toBeGreaterThan(timelineBox.y + timelineBox.height);
  for (const id of ["#route-count", "#packet-rate"]) {
    const size = await metrics.locator(id).evaluate(element => parseFloat(getComputedStyle(element).fontSize));
    expect(size).toBeLessThan(toolFontSize);
  }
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
  const panelBox = await map.locator("#node-list-dialog").boundingBox();
  expect(detailBox.x).toBeGreaterThan(panelBox.x + panelBox.width);
  await map.locator(".node-detail-close").click();
  await expect(map.locator("#node-list-dialog")).toBeVisible();
});

test("preview shows connection status only on errors or stale data", async ({ map, app }) => {
  await map.goto(app.origin + "/beta/?anim=canvas&preview=2");
  await expect(map.locator("#connection-dot")).toHaveClass(/online/);
  const status = map.locator("#preview-status-toggle");
  await expect(status).toBeHidden();
  const stream = [...app.streams].at(-1);
  stream.write('event: status\ndata: {"connected":false}\n\n');
  await expect(status).toBeVisible();
  await expect(status).toHaveAccessibleName("Offline");
  await status.click();
  await expect(map.locator("#preview-status-slot")).toContainText("MQTT nedostupné");
  stream.write('event: status\ndata: {"connected":true}\n\n');
  await expect(status).toBeHidden();
  await expect(map.locator("#preview-status-slot")).toBeHidden();
  await map.route("**/beta/api/nodes?*", async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, headers: { ...response.headers(), "X-Data-Stale": "1" } });
  });
  await map.goto(app.origin + "/beta/?anim=canvas&preview=2");
  await expect(map.locator("#connection-dot")).toHaveClass(/online/);
  await expect(status).toBeVisible();
  await expect(status).toHaveAccessibleName("Stará data");
});

test("preview search keeps the query and selection when remote results arrive", async ({ map }) => {
  const base = map.url().split("?")[0];
  let releaseMixedResults;
  const mixedResults = new Promise(resolve => { releaseMixedResults = resolve; });
  const mixedEndpoint = "**/beta/api/search?hash=BB22";
  await map.route(mixedEndpoint, async (route) => {
    await mixedResults;
    await route.fulfill({ json: { hashes: [{ hash: "BB22AB01", payload_type: 2 }] } });
  });
  let release;
  const waiting = new Promise(resolve => { release = resolve; });
  const endpoint = "**/beta/api/search?hash=DEADBEEF";
  await map.route(endpoint, async (route) => {
    await waiting;
    await route.fulfill({ json: { hashes: [{ hash: "DEADBEEF01", payload_type: 2 }] } });
  });
  await map.goto(base + "?preview=2");
  const search = map.locator("#node-search");
  const results = map.locator("#search-results");
  const searchToggle = map.locator("#preview-search-toggle");
  try {
    await expect(search).toBeHidden();
    await searchToggle.click();
    await search.fill("Test");
    const buttons = results.getByRole("button");
    await expect(buttons).toHaveCount(2);
    await search.press("ArrowUp");
    await expect(buttons.last()).toHaveClass(/active/);
    await search.press("Enter");
    await expect(search).toBeHidden();
    await expect(search).toHaveValue("Test");
    await expect(results).toBeHidden();

    await searchToggle.click();
    await search.fill("BB22");
    const nodeResult = results.getByRole("button", { name: /Test Beta/ });
    await search.press("ArrowDown");
    await expect(nodeResult).toHaveClass(/active/);
    releaseMixedResults();
    await expect(results).toContainText("#BB22AB01");
    await expect(nodeResult).toHaveClass(/active/);

    const request = map.waitForRequest(endpoint);
    const response = map.waitForResponse(endpoint);
    await search.fill("DEADBEEF");
    await request;
    await search.press("Escape");
    release();
    await (await response).finished();
    await map.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await expect(results).toBeHidden();
    await expect(search).toBeHidden();
    await expect(search).toHaveValue("DEADBEEF");
    await searchToggle.click();
    await search.click();
    await expect(results).toContainText("#DEADBEEF01");
  } finally {
    releaseMixedResults();
    release();
  }
});

test("preview keeps the open node list and filter when the viewport changes", async ({ map }) => {
  const base = map.url().split("?")[0];
  await map.goto(base + "?anim=canvas&preview=2");
  await map.locator("#node-list-toggle").click();
  const panel = map.locator("#node-list-dialog");
  await map.locator("#node-list-filters-toggle").click();
  await map.locator("#node-list-role").selectOption("repeater");

  await map.setViewportSize({ width: 390, height: 844 });
  await expect(panel).toBeVisible();
  await expect(map.locator("#hud")).toBeHidden();
  await expect(map.locator("#hud-toggle")).toHaveAttribute("aria-expanded", "false");
  await expect(map.locator("#node-list-role")).toHaveValue("repeater");
  const sheetBox = await panel.boundingBox();
  expect(sheetBox.width).toBeGreaterThan(350);
  const credits = await map.locator(".leaflet-control-attribution").boundingBox();
  expect(sheetBox.y + sheetBox.height).toBeLessThanOrEqual(credits.y - 7);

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

test("preview node detail fits the viewport and its panels scroll", async ({ map }) => {
  await map.setViewportSize({ width: 1440, height: 520 });
  const base = map.url().split("?")[0];
  await map.goto(base + "?anim=canvas&preview=2");
  await expect(map.locator("#packet-rate")).toHaveText("123");
  await map.locator("#node-list-toggle").click();
  await map.locator(".node-list-open").filter({ hasText: "Test Alfa" }).click();
  const detail = map.locator("#node-detail-page");
  await expect(detail).toBeVisible();
  const metrics = await detail.evaluate((element) => {
    const panels = element.querySelector(".node-detail-panels");
    const rect = element.getBoundingClientRect();
    return {
      bottom: rect.bottom,
      viewport: window.innerHeight,
      overflowY: getComputedStyle(panels).overflowY,
      scrollHeight: panels.scrollHeight,
      clientHeight: panels.clientHeight,
    };
  });
  expect(metrics.bottom).toBeLessThanOrEqual(metrics.viewport);
  expect(metrics.overflowY).toBe("auto");
  expect(metrics.scrollHeight).toBeGreaterThan(metrics.clientHeight);
  const panels = detail.locator(".node-detail-panels");
  const box = await panels.boundingBox();
  await map.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await map.mouse.wheel(0, 240);
  await expect.poll(() => panels.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
});

test("mobile menu leaves room for wrapped map credits and pairs coverage with export", async ({ map }) => {
  await map.setViewportSize({ width: 384, height: 720 });
  await map.goto(map.url().split("?")[0] + "?preview=2&base=osm");
  await map.locator("#hud-toggle").click();
  const hud = map.locator("#hud");
  await expect(hud).toBeVisible();
  const coverage = await map.locator("#coverage-toggle").boundingBox();
  const download = await map.locator("#export-toggle").boundingBox();
  expect(coverage.y).toBe(download.y);
  expect(coverage.x + coverage.width).toBeLessThan(download.x);
  const credits = map.locator(".leaflet-control-attribution");
  await credits.evaluate(el => el.append(" © OpenFreeMap © OpenMapTiles Data © OpenStreetMap contributors · Mapzen Terrain Tiles / AWS"));
  for (const [width, height] of [[384, 720], [320, 568], [390, 844], [640, 360]]) {
    await map.setViewportSize({ width, height });
    const logo = await map.locator("#hud-toggle").boundingBox();
    const menu = await hud.boundingBox();
    expect(menu.x).toBe(logo.x);
    expect(menu.y - logo.y - logo.height).toBeCloseTo(6);
    const collapse = await hud.getByRole("button", { name: "Sbalit panel" }).boundingBox();
    expect(collapse.width).toBeGreaterThanOrEqual(44);
    expect(collapse.x + collapse.width).toBeLessThanOrEqual(menu.x + menu.width);
    const shortcuts = await hud.locator("#preview-quick-actions").boundingBox();
    expect(shortcuts.y + shortcuts.height).toBeLessThanOrEqual((await map.locator("#node-list-toggle").boundingBox()).y);
    await expect.poll(async () => {
      const box = await hud.boundingBox();
      return (await credits.boundingBox()).y - box.y - box.height;
    }).toBeGreaterThanOrEqual(7);
  }
  const lastSection = hud.locator(".preview-layer-section > summary").last();
  await lastSection.scrollIntoViewIfNeeded();
  await expect(lastSection).toBeInViewport();
  await hud.locator(".hud-body").evaluate(el => { el.scrollTop = el.scrollHeight; });
  await expect(hud.locator("#build-stamp")).toBeInViewport();
  await map.locator("#hud-toggle").click();
  await expect(map.locator("#preview-topbar #preview-quick-actions")).toBeVisible();
  await expect(map.locator("#preview-collapse")).toBeHidden();
  await map.locator("#hud-toggle").click();
  await expect(map.locator("#preview-collapse-dot")).toBeVisible();
  await expect(map.locator("#hud-collapse-dot")).toBeVisible();
  await map.getByRole("button", { name: "Sbalit panel" }).click();
  await expect(hud).toBeHidden();
  await expect(map.locator("#hud-toggle")).toBeFocused();
  await expect(map.locator("#hud-toggle")).toHaveAttribute("aria-expanded", "false");
  await map.reload();
  await expect(map.locator("#hud-collapse-dot")).toBeHidden();
  await map.locator("#hud-toggle").click();
  await expect(map.locator("#preview-collapse")).toBeVisible();
  await expect(map.locator("#preview-collapse-dot")).toBeHidden();
});

test("mobile preview keeps all topbar controls on one row", async ({ map }) => {
  const base = map.url().split("?")[0];
  for (const [width, height, size] of [[320, 720, 40], [390, 844, 44], [640, 360, 44]]) {
    await map.setViewportSize({ width, height });
    await map.goto(base + "?anim=canvas&preview=2");
    await expect(map.locator("#packet-rate")).toHaveText("123");
    await expect(map.locator("#preview-status-toggle")).toBeHidden();
    const controls = [
      map.locator("#hud-toggle"),
      map.locator("#preview-search-toggle"),
      map.locator("#settings-toggle"),
      ...await map.locator("#preview-quick-actions .external-link").all(),
    ];
    expect(controls).toHaveLength(6);
    const topbarBox = await map.locator("#preview-topbar").boundingBox();
    const boxes = [];
    for (const control of controls) {
      await expect(control).toBeVisible();
      boxes.push(await control.boundingBox());
    }
    const top = boxes[0].y;
    let right = topbarBox.x;
    for (const box of boxes) {
      expect(Math.abs(box.y - top)).toBeLessThanOrEqual(1);
      expect(box.height).toBeGreaterThanOrEqual(44);
      expect(box.width).toBeGreaterThanOrEqual(size);
      expect(box.x).toBeGreaterThanOrEqual(right);
      expect(box.x + box.width).toBeLessThanOrEqual(topbarBox.x + topbarBox.width + 0.5);
      right = box.x + box.width;
    }
    if (width === 320) {
      await map.locator("#preview-search-toggle").click();
      await expect(map.locator("#preview-topbar input")).toBeVisible();
      await expect(map.locator("#preview-quick-actions")).toBeVisible();
      const searchBox = await map.locator("#preview-topbar input").boundingBox();
      const quickBox = await map.locator("#preview-quick-actions").boundingBox();
      expect(searchBox.y).toBeGreaterThanOrEqual(quickBox.y + quickBox.height);
    }
  }
});

test("mobile preview switches bottom panels and keeps tools reachable in dark mode", async ({ map, app }) => {
  await map.setViewportSize({ width: 320, height: 720 });
  const base = map.url().split("?")[0];
  await map.goto(base + "?anim=canvas&preview=2");
  await expect(map.locator("#connection-dot")).toHaveClass(/online/);
  const tools = map.locator("#hud .map-actions");
  const activityToggle = tools.locator("#activity-toggle");
  const activity = map.locator("#activity-panel");
  const search = map.locator("#preview-topbar input");
  const searchToggle = map.locator("#preview-search-toggle");
  await expect(search).toBeHidden();
  await searchToggle.click();
  await expect(search).toBeFocused();
  await expect(search).toHaveCSS("font-size", "16px");
  await expect(search).toHaveCSS("width", "304px");
  await search.press("Escape");
  await expect(search).toBeHidden();
  const status = map.locator("#preview-status-toggle");
  const settings = map.locator("#settings-toggle");
  const logo = map.getByRole("button", { name: "MeshCore CZ · Ovládání mapy" });
  const quickActions = map.locator("#preview-quick-actions");
  await expect(status).toBeHidden();
  const [logoBox, searchBox, settingsBox] = await Promise.all([
    logo.boundingBox(), searchToggle.boundingBox(), settings.boundingBox(),
  ]);
  expect([logoBox.y, searchBox.y, settingsBox.y]).toEqual(Array(3).fill(searchBox.y));
  expect([logoBox.height, searchBox.height, settingsBox.height]).toEqual([44, 44, 44]);
  expect(logoBox.x + logoBox.width).toBeLessThan(searchBox.x);
  expect(searchBox.x + searchBox.width).toBeLessThan(settingsBox.x);
  expect(settingsBox.x + settingsBox.width).toBeLessThanOrEqual(320);
  const shortcutsBox = await quickActions.boundingBox();
  expect(shortcutsBox.y).toBe(searchBox.y);
  expect(shortcutsBox.x).toBeGreaterThan(settingsBox.x + settingsBox.width);
  expect(shortcutsBox.x + shortcutsBox.width).toBeLessThanOrEqual(320);
  for (const control of await quickActions.locator(".external-link").all()) {
    const box = await control.boundingBox();
    expect(box.y).toBe(searchBox.y);
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.width).toBeGreaterThanOrEqual(40);
  }
  const stream = [...app.streams][0];
  stream.write('event: status\ndata: {"connected":false}\n\n');
  await expect(status).toBeVisible();
  await expect(status).toHaveAccessibleName("Offline");
  const statusOpenBox = await status.boundingBox();
  expect(statusOpenBox.y).toBe(searchBox.y);
  expect(statusOpenBox.height).toBe(44);
  expect(statusOpenBox.x + statusOpenBox.width).toBeLessThan(settingsBox.x);
  await status.click();
  await expect(map.locator("#preview-status-slot")).toContainText("MQTT nedostupné");
  await map.keyboard.press("Escape");
  stream.write('event: status\ndata: {"connected":true}\n\n');
  await expect(status).toBeHidden();
  await expect(map.locator("#hud")).toBeHidden();
  await logo.click();
  expect((await activityToggle.boundingBox()).height).toBeGreaterThanOrEqual(44);
  await expect(map.locator("#preview-timeline")).toBeVisible();
  const packetRate = map.locator("#packet-rate-card");
  expect((await packetRate.boundingBox()).height).toBeGreaterThanOrEqual(44);
  await packetRate.click();
  await expect(map.locator("#packet-history-dialog")).toBeVisible();
  await map.locator("#packet-history-close").click();

  await activityToggle.click();
  await expect(map.locator("#hud")).toBeHidden();
  await expect(logo).toHaveAttribute("aria-expanded", "false");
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

  await map.locator("#activity-close").click();
  await expect(tools).toBeVisible();
  await expect(logo).toHaveAttribute("aria-expanded", "true");
  await expect(activityToggle).toBeFocused();
  await tools.locator("#node-list-toggle").click();
  await expect(activity).toBeHidden();
  await map.locator(".node-list-open").first().click();
  const nodeDetail = map.getByRole("dialog", { name: "Test Alfa" });
  await expect(nodeDetail).toBeVisible();
  await nodeDetail.locator(".node-qr-toggle").click();
  await expect(map.locator("#node-qr-canvas")).toBeInViewport();
  await map.locator("#node-qr-close").click();
  await map.locator(".node-detail-close").click();
  await expect(map.locator("#node-list-dialog")).toBeVisible();
  await map.locator("#node-list-close").click();
  await expect(tools).toBeVisible();
  await quickActions.locator("#theme-toggle").click();
  await expect(map.locator("html")).toHaveAttribute("data-theme", "dark");
  await settings.click();
  await expect(map.locator("#preview-version-badge")).toBeVisible();
  const initialControlSize = await activityToggle.evaluate(element => parseFloat(getComputedStyle(element).fontSize));
  await map.locator("#font-size-select").selectOption("xxlarge");
  await map.locator("#settings-dialog button[type=submit]").click();
  expect(await activityToggle.evaluate(element => parseFloat(getComputedStyle(element).fontSize))).toBeGreaterThan(initialControlSize);
  expect(await search.evaluate(element => parseFloat(getComputedStyle(element).fontSize))).toBeGreaterThan(16);

  const feedbackButton = map.locator("#feedback-toggle");
  await feedbackButton.scrollIntoViewIfNeeded({ timeout: 5000 });
  await expect(feedbackButton).toBeInViewport();
  await feedbackButton.click();
  await expect(map.locator("#feedback-dialog")).toBeVisible();
  await map.locator("#feedback-close").click();

  await quickActions.locator("#lang-toggle").click();
  await expect(quickActions.locator("#lang-toggle")).toHaveText("CS");
  await expect(quickActions.getByRole("link", { name: "Open MeshCore.cz" })).toBeVisible();
  await expect(map.locator("#node-search")).toHaveAttribute("placeholder", "Search the map…");
});

test("mobile preview shows stale data and packet age in the connection details", async ({ map, app }) => {
  await map.setViewportSize({ width: 320, height: 720 });
  await map.route("**/beta/api/nodes?*", async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, headers: { ...response.headers(), "X-Data-Stale": "1" } });
  });
  await map.goto(app.origin + "/beta/?preview=2");
  await expect(map.locator("#connection-dot")).toHaveClass(/online/);
  const status = map.locator("#preview-status-toggle");
  await expect(status).toHaveAccessibleName("Stará data");
  await status.click();
  await expect(map.locator("#data-stale")).toBeVisible();
  sendPacket([...app.streams][0]);
  await expect(map.locator("#last-packet-age")).toBeVisible();
  await map.locator("#preview-search-toggle").click();
  await expect(map.locator("#preview-status-slot")).toBeHidden();
});

test("activity keeps its caption inside the button at enlarged font sizes", async ({ map, app }) => {
  await map.addInitScript(() => localStorage.setItem("meshcoreFontSize", "xlarge"));
  await map.goto(app.origin + "/beta/?preview=2");
  await expect(map.locator("#font-size-select")).toHaveValue("xxlarge");
  const activity = map.locator("#activity-toggle");
  for (const width of [1440, 768, 320]) {
    await map.setViewportSize({ width, height: 800 });
    const [label, button] = await Promise.all([activity.locator("#activity-toggle-label").boundingBox(), activity.boundingBox()]);
    expect(label.y).toBeGreaterThanOrEqual(button.y);
    expect(label.y + label.height).toBeLessThanOrEqual(button.y + button.height);
    await activity.click();
    await expect(activity).toHaveAttribute("aria-pressed", "true");
    await map.locator("#activity-close").click();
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
  await map.locator("#preview-search-toggle").click();
  await search.fill("Test Alfa");
  await results.getByRole("button", { name: /Test Alfa/ }).click();
  const quickNode = map.locator("#mobile-sheet .node-popup-card");
  await expect(quickNode.getByRole("heading", { name: /Test Alfa/ })).toBeVisible();
  const openDetail = quickNode.locator(".node-detail-open");
  await openDetail.scrollIntoViewIfNeeded();
  await expect(openDetail).toBeInViewport();
  await map.locator("#mobile-sheet-close").click();

  await map.locator("#preview-search-toggle").click();
  await search.fill(observer);
  await results.getByRole("button", { name: new RegExp(observer) }).click();
  const observerCard = map.locator("#mobile-sheet .observer-popup-card");
  await expect(observerCard.getByRole("heading", { name: observer })).toBeVisible();
  await expect(map.locator("#mobile-sheet-close")).toBeInViewport();
  await map.locator("#mobile-sheet-close").click();
});

test("mobile classic mode keeps the standard controls", async ({ map }) => {
  await map.setViewportSize({ width: 390, height: 844 });
  const base = map.url().split("?")[0];
  await map.goto(base + "?anim=canvas&preview=0");
  await expect(map.locator("html")).not.toHaveAttribute("data-preview", "2");
  await expect(map.locator("html")).toHaveAttribute("data-font-size", "small");
  await expect(map.locator("#preview-topbar")).toBeHidden();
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

test("dark mode keeps new analytics, export, playback and winter controls legible", async ({ map }) => {
  await map.addInitScript(() => localStorage.setItem("meshcoreTheme", "dark"));
  await map.route("https://tiles.openfreemap.org/styles/dark", route => route.fulfill({
    json: {
      version: 8,
      sources: {},
      glyphs: "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf",
      layers: [{ id: "background", type: "background", paint: { "background-color": "#111" } }],
    },
  }));
  await map.route("**/beta/api/network-health**", route => route.fulfill({
    json: {
      generatedAt: new Date().toISOString(),
      since: 1,
      until: 2,
      hours: 24,
      bucketMs: 900_000,
      bucketCount: 96,
      filters: { types: "all", minHashBytes: 1 },
      method: {
        bucketMs: 900_000,
        bucketCount: 96,
        minObservations: 5,
        snrDeltaDb: 6,
        activityChangeRatio: 2,
        rules: { continuity: "observed_buckets / bucket_count" },
      },
      summary: { packets: 120, observations: 340, links: 1, linksWithGaps: 1, outages: 1, anomalies: 1, snrChanges: 1, activityChanges: 0, averageContinuity: 0.75 },
      links: [{ a: "AA11".repeat(16), b: "BB22".repeat(16), observations: 20, continuity: 0.75, buckets: 72, bucketCount: 96, gapCount: 1, maxGapMs: 900_000, snr: { avg: 7.5, deltaDb: 6.5 } }],
      outages: [{ a: "AA11".repeat(16), b: "BB22".repeat(16), from: 1_000, to: 901_000, durationMs: 900_000, missingBuckets: 1 }],
      anomalies: [{ type: "snr_shift", a: "AA11".repeat(16), b: "BB22".repeat(16), observations: 20, firstHalfAvgDb: 4, secondHalfAvgDb: 10.5, deltaDb: 6.5, firstHalfSamples: 10, secondHalfSamples: 10, thresholdDb: 6 }],
      truncated: { links: false, outages: false, anomalies: false },
    },
  }));
  const base = map.url().split("?")[0];
  await map.goto(base + "?preview=2&anim=canvas&base=winter&winterRelief=0&winterContours=0");
  await expect(map.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(map.locator("#map")).toHaveCSS("background-color", "rgb(15, 20, 24)");
  await expect(map.locator('[data-layer="winter"]')).toHaveClass(/active/);
  await expect(map.locator("#winter-layer-options")).toBeVisible();
  await expect(map.locator("#winter-layer-options label").first()).toHaveCSS("color", "rgb(205, 217, 222)");

  await map.locator("#stats-toggle").click();
  const health = map.locator("#network-health");
  await expect(health).toContainText("Test Alfa ↔ Test Beta");
  await expect(health.locator(".network-overview-title")).toHaveCSS("color", "rgb(205, 217, 222)");
  await expect(health.locator(".network-health-section > .filter-title").first()).toHaveCSS("color", "rgb(205, 217, 222)");
  await expect(health.locator(".network-health-list li > span").first()).toHaveCSS("color", "rgb(205, 217, 222)");
  await expect(health.locator(".network-health-method")).toHaveCSS("color", "rgb(149, 168, 160)");
  await expect(health).toHaveCSS("border-bottom-color", "rgba(255, 255, 255, 0.12)");

  await map.locator("#export-toggle").click();
  await map.locator("#export-dataset").selectOption("report");
  await map.locator("#export-range").selectOption("custom");
  await expect(map.locator("#export-dialog")).toHaveCSS("background-color", "rgb(22, 29, 36)");
  await expect(map.locator("#export-from")).toBeVisible();
  await expect(map.locator("#export-from")).toHaveCSS("background-color", "rgb(27, 40, 34)");
  await expect(map.locator("#export-from")).toHaveCSS("color", "rgb(230, 236, 239)");
  await expect(map.locator("#export-summary")).toHaveCSS("color", "rgb(185, 199, 205)");
  await map.locator("#export-close").click();

  await map.locator('[data-preview-window-ms="3600000"]').click();
  await map.locator("#preview-playback-prev").click();
  await expect(map.locator("#preview-playback-toggle svg")).toBeVisible();
  await expect(map.locator("#preview-playback-prev svg")).toBeVisible();
  await expect(map.locator("#preview-playback-next svg")).toBeVisible();
  await expect(map.locator("#preview-playback-status")).toHaveCSS("color", "rgb(143, 160, 168)");
  await expect(map.locator("#preview-playback-compare")).toHaveCSS("color", "rgb(230, 236, 239)");
  await expect(map.locator("#analytics-map-block")).toBeVisible();
  await expect(map.locator("#analytics-map-block .filter-chips button").first()).toHaveCSS("background-color", "rgb(6, 122, 85)");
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
  await map.locator("#preview-search-toggle").click();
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
  await expect(map.locator("#node-list-toggle-new-dot")).toBeVisible();
  await nodes.click();

  const panel = map.locator("#node-list-dialog");
  await expect(panel).toBeVisible();
  expect(await panel.evaluate(dialog => dialog.matches(":modal"))).toBe(false);
  await expect(map.locator("#preview-node-panel-dot")).toBeHidden();
  await expect(map.locator("#node-list-toggle-new-dot")).toBeHidden();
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
  const nodeSearch = panel.locator("#node-list-search");
  await nodeSearch.fill("Alf");
  await panel.locator(".node-list-open").first().click();
  await expect(map.getByRole("dialog", { name: "Test Alfa" })).toBeVisible();
  await map.locator(".node-detail-close").click();
  await expect(nodeSearch).toHaveValue("Alf");
  await expect(map.locator("#node-list-role")).toHaveValue("repeater");
  await expect(panel.locator(".node-list-open")).toHaveCount(1);

  await map.locator("#hud-toggle").click();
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

test("2.1 falls back to raster without changing the saved preference on WebGL failure", async ({ map }) => {
  await map.addInitScript(() => {
    const get = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function(type, ...args) {
      return type.includes("webgl") ? null : get.call(this, type, ...args);
    };
  });
  await map.route("https://tiles.openfreemap.org/styles/liberty", route => route.fulfill({
    json: { version: 8, sources: {}, layers: [{ id: "background", type: "background" }] },
  }));
  await map.goto(map.url().split("?")[0] + "?base=winter");
  await expect(map.locator('[data-layer="osm"]')).toHaveClass(/active/);
  await expect(map.locator(".leaflet-tile-loaded").first()).toBeVisible();
  expect(await map.evaluate(() => localStorage.getItem("meshcoreBaseLayerExplicit"))).toBeNull();
  await map.locator('[data-layer="topo"]').click();
  await expect(map.locator('[data-layer="topo"]')).toHaveClass(/active/);
});
