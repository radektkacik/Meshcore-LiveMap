import assert from "node:assert/strict";
import test from "node:test";
import { createPacketRoutes } from "../packet-routes.mjs";

function createRoutes(health = {}, runtime = {}) {
  const calls = [];
  const routes = createPacketRoutes({
    packetStore: {
      networkHealth(since, until, options) {
        calls.push({ since, until, options });
        return {
          bucketMs: 900_000,
          bucketCount: 4,
          filters: { types: options.types, minHashBytes: options.minHashBytes },
          method: { rules: {} },
          summary: { links: 2, outages: 1, anomalies: 0 },
          links: [],
          outages: [],
          anomalies: [],
          ...health,
        };
      },
      oldest: () => 1_000,
    },
    sendJson(response, status, payload) {
      response.writeHead(status);
      response.end(JSON.stringify(payload));
    },
    ...runtime,
  }, () => true);
  return { routes, calls };
}

function capture() {
  let status;
  let body;
  return {
    response: {
      writeHead(code) { status = code; return this; },
      end(value) {
        try {
          body = value ? JSON.parse(value) : null;
        } catch {
          body = value;
        }
      },
    },
    result: () => ({ status, body }),
  };
}

test("network health endpoint clamps window and passes documented filters", async () => {
  const { routes, calls } = createRoutes();
  const output = capture();
  await routes["/api/network-health"]({ method: "GET" }, output.response,
    new URL("https://example.invalid/api/network-health?hours=6&until=5000000&types=primary&minHashBytes=3&minObservations=7&limit=12"));
  assert.equal(output.result().status, 200);
  assert.equal(output.result().body.hours, 6);
  assert.equal(output.result().body.oldest, 1_000);
  assert.deepEqual(calls[0], {
    since: 5_000_000 - 6 * 3_600_000,
    until: 5_000_000,
    options: { types: "primary", minHashBytes: 3, minObservations: 7, limit: 12 },
  });

  await routes["/api/network-health"]({ method: "GET" }, capture().response,
    new URL("https://example.invalid/api/network-health?hours=9999&types=other&minHashBytes=99&minObservations=999&limit=9999"));
  const last = calls.at(-1);
  assert.equal(last.options.types, "all");
  assert.equal(last.options.minHashBytes, 3);
  assert.equal(last.options.minObservations, 100);
  assert.equal(last.options.limit, 1000);
  assert.ok(last.until - last.since <= 720 * 3_600_000);
});

test("network report endpoint validates range and uses the report limit", async () => {
  const { routes, calls } = createRoutes();
  const now = Date.now();
  const from = now - 3_600_000;
  const output = capture();
  await routes["/api/network-report"]({ method: "GET" }, output.response,
    new URL(`https://example.invalid/api/network-report?from=${from}&to=${now}&types=primary&minHashBytes=2`));
  assert.equal(output.result().status, 200);
  assert.equal(output.result().body.from, from);
  assert.equal(output.result().body.to, now);
  assert.equal(output.result().body.hours, 1);
  assert.deepEqual(calls[0], {
    since: from,
    until: now,
    options: { types: "primary", minHashBytes: 2, minObservations: 5, limit: 500 },
  });

  for (const query of ["from=100&to=50", "from=0&to=999999999999999", `from=${now - 32 * 86_400_000}&to=${now}`, "from=x&to=y"]) {
    const invalid = capture();
    await routes["/api/network-report"]({ method: "GET" }, invalid.response,
      new URL(`https://example.invalid/api/network-report?${query}`));
    assert.equal(invalid.result().status, 400, query);
  }
});

test("network health and report reject unsupported methods", async () => {
  const { routes } = createRoutes();
  for (const path of ["/api/network-health", "/api/network-report"]) {
    const output = capture();
    await routes[path]({ method: "POST" }, output.response, new URL(`https://example.invalid${path}`));
    assert.equal(output.result().status, 405);
  }
});

test("network report rows document summary, links, outages and anomalies", async () => {
  const { formatHealthDuration, networkReportCsv, networkReportRows } = await import("../src/network-health.js");
  const report = {
    from: 1_700_000_000_000,
    to: 1_700_086_400_000,
    hours: 24,
    bucketMs: 900_000,
    bucketCount: 96,
    filters: { types: "primary", minHashBytes: 2 },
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
      anomalies: 2,
      snrChanges: 1,
      activityChanges: 1,
      averageContinuity: 0.875,
    },
    links: [{
      a: "A".repeat(64), b: "B".repeat(64), observations: 20, continuity: 0.75,
      buckets: 72, bucketCount: 96, gapCount: 1, maxGapMs: 900_000,
      snr: { avg: 7.5, deltaDb: 6.5 },
    }],
    outages: [{
      a: "A".repeat(64), b: "B".repeat(64), from: 1_700_000_100_000,
      to: 1_700_000_200_000, durationMs: 900_000, missingBuckets: 1,
    }],
    anomalies: [
      {
        type: "snr_shift", a: "A".repeat(64), b: "B".repeat(64), observations: 20,
        firstHalfAvgDb: 4, secondHalfAvgDb: 10.5, deltaDb: 6.5,
        firstHalfSamples: 10, secondHalfSamples: 10, thresholdDb: 6,
      },
      {
        type: "activity_change", a: "A".repeat(64), b: "B".repeat(64), observations: 20,
        firstHalfObservations: 4, secondHalfObservations: 12, ratio: 3,
        changePercent: 200, thresholdRatio: 2,
      },
    ],
  };
  const rows = networkReportRows(report, (key) => key.startsWith("A") ? "Alfa" : "Beta");
  assert.ok(rows.some((row) => row.section === "summary" && row.metric === "average_continuity_pct" && row.value === 87.5));
  assert.ok(rows.some((row) => row.section === "method" && row.metric === "continuity"));
  assert.ok(rows.some((row) => row.section === "link" && row.subject === "Alfa ↔ Beta" && row.value === 75));
  assert.ok(rows.some((row) => row.section === "outage" && row.value === 900 && row.detail.includes("missing_buckets=1")));
  assert.ok(rows.some((row) => row.metric === "snr_shift_db" && row.value === 6.5));
  assert.ok(rows.some((row) => row.metric === "activity_change" && row.value === 200));
  const csv = networkReportCsv(report, (key) => key.startsWith("A") ? "Alfa" : "Beta");
  assert.match(csv, /^﻿section;subject;metric;value;detail\r\n/);
  assert.match(csv, /link;Alfa ↔ Beta;continuity_pct;75;/);
  assert.equal(formatHealthDuration(900_000), "15 min");
  assert.equal(formatHealthDuration(5_400_000), "1.5 h");
  assert.equal(formatHealthDuration(172_800_000), "2 d");
  assert.equal(formatHealthDuration(0), "0 min");
});
