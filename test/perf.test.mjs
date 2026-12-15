import test from "node:test";
import assert from "node:assert/strict";
import { createPerfMonitor, createRouteMetrics } from "../src/perf.js";

function fixture() {
  let time = 0;
  const page = new EventTarget();
  const frames = [];
  const metrics = createRouteMetrics(page, callback => frames.push(callback), () => time);
  function paint() {
    for (const callback of frames.splice(0)) callback();
  }
  return { page, metrics, paint, advance(ms) { time += ms; } };
}

test("route diagnostics require both the beta build and perf flag", () => {
  assert.equal(createPerfMonitor(true).routes, null);
  assert.equal(createPerfMonitor(false, { beta: true }).routes, null);
});

test("render latency requires two frames and uninterrupted visibility", () => {
  const { page, metrics, paint, advance } = fixture();
  let current = true;
  metrics.presented("live", metrics.start(), () => current);
  advance(10);
  paint();
  assert.match(metrics.lines()[1], /live\s+0 /);
  current = false;
  paint();
  assert.match(metrics.lines()[1], /live\s+0 /);
  metrics.presented("archive", metrics.start(), () => true);
  page.hidden = true;
  page.dispatchEvent(new Event("visibilitychange"));
  assert.equal(metrics.start(), null);
  page.hidden = false;
  page.dispatchEvent(new Event("visibilitychange"));
  paint();
  paint();
  assert.match(metrics.lines()[2], /archive\s+0 /);
});

test("nearest rank uses the last thousand samples separately per source", () => {
  const { metrics, paint, advance } = fixture();
  for (let i = 0; i <= 1000; i++) {
    metrics.presented("live", metrics.start(), () => true);
    advance(i);
    paint();
    paint();
  }
  metrics.presented("archive", metrics.start(), () => true);
  advance(7);
  paint();
  paint();
  assert.match(metrics.lines()[1], /1000 \/ 500.0 \/ 950.0 \/ 1000.0/);
  assert.match(metrics.lines()[2], /1 \/ 7.0 \/ 7.0 \/ 7.0/);
});
