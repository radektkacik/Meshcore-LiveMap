import assert from "node:assert/strict";
import test from "node:test";
import { buildNodeHistoryChart } from "../src/node-history-model.js";

function sample(offsetHours, usefulness, { active = true, lastActivityAt = null } = {}) {
  const time = Date.UTC(2026, 11, 20, 10) + offsetHours * 60 * 60 * 1000;
  return {
    sampledAt: new Date(time).toISOString(),
    usefulness,
    active,
    lastActivityAt,
  };
}

test("history chart breaks the line across communication outages and returns their spans", () => {
  const lastActivity = new Date(Date.UTC(2026, 11, 20, 10)).toISOString();
  const samples = [
    sample(0, 0.5, { lastActivityAt: lastActivity }),
    sample(1, 0.45, { lastActivityAt: lastActivity }),
    sample(2, 0.4, { active: false, lastActivityAt: lastActivity }),
    sample(3, 0.35, { active: false, lastActivityAt: lastActivity }),
    sample(4, 0.5, { lastActivityAt: new Date(Date.UTC(2026, 11, 20, 14)).toISOString() }),
  ];
  const chart = buildNodeHistoryChart(samples);
  assert.equal(chart.points.length, 5);
  assert.equal(chart.segments.length, 2);
  assert.deepEqual(chart.segments.map((segment) => segment.points.length), [2, 1]);
  assert.equal(chart.outages.length, 1);
  assert.equal(chart.outages[0].samples, 2);
  assert.equal(chart.outages[0].startTime, Date.UTC(2026, 11, 20, 11));
  assert.equal(chart.outages[0].endTime, Date.UTC(2026, 11, 20, 14));
  assert.ok(chart.outages[0].width > 0);
  assert.equal(chart.outageHours, 2);
  assert.equal(chart.min, 0.35);
  assert.equal(chart.max, 0.5);
  assert.ok(chart.dot);
  assert.equal(chart.dot.time, Date.UTC(2026, 11, 20, 14));
});

test("legacy samples without activity flags remain a continuous line", () => {
  const samples = [
    { sampledAt: "2026-12-20T10:00:00.000Z", usefulness: 0.4 },
    { sampledAt: "2026-12-20T11:00:00.000Z", usefulness: 0.3, active: null },
  ];
  const chart = buildNodeHistoryChart(samples);
  assert.equal(chart.segments.length, 1);
  assert.equal(chart.segments[0].points.length, 2);
  assert.equal(chart.outages.length, 0);
  assert.equal(chart.outageHours, 0);
});

test("a chart with only outage samples keeps the outage band and no line", () => {
  const samples = [
    sample(0, 0.2, { active: false }),
    sample(1, 0.1, { active: false }),
  ];
  const chart = buildNodeHistoryChart(samples);
  assert.equal(chart.segments.length, 0);
  assert.equal(chart.outages.length, 1);
  assert.equal(chart.outages[0].samples, 2);
  assert.equal(chart.dot, null);
});
