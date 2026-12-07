import assert from "node:assert/strict";
import test from "node:test";
import {
  HEAVY_ROUTE_ANIMATION_FPS,
  HEAVY_ROUTE_COUNT,
  NORMAL_ROUTE_ANIMATION_FPS,
  routeAnimationFps,
  routeFlashFrame,
  routeFlashTiming,
} from "../src/route-animation.js";

test("canvas route animation uses the normal frame rate below heavy load", () => {
  assert.equal(routeAnimationFps(0), NORMAL_ROUTE_ANIMATION_FPS);
  assert.equal(routeAnimationFps(119), NORMAL_ROUTE_ANIMATION_FPS);
});

test("canvas route animation lowers the frame rate at heavy route counts", () => {
  assert.equal(HEAVY_ROUTE_COUNT, 120);
  assert.ok(HEAVY_ROUTE_ANIMATION_FPS < NORMAL_ROUTE_ANIMATION_FPS);
  assert.equal(routeAnimationFps(120), HEAVY_ROUTE_ANIMATION_FPS);
  assert.equal(routeAnimationFps(350), HEAVY_ROUTE_ANIMATION_FPS);
});

test("invalid route counts keep the normal frame rate", () => {
  assert.equal(routeAnimationFps(Number.NaN), NORMAL_ROUTE_ANIMATION_FPS);
  assert.equal(routeAnimationFps(-1), NORMAL_ROUTE_ANIMATION_FPS);
});

test("live flash travels forward over each hop and expires without looping", () => {
  const points = [{ lat: 50, lon: 14 }, { lat: 50, lon: 15 }, { lat: 51, lon: 15 }];
  const timing = routeFlashTiming(points, 1000);
  const first = routeFlashFrame(points, timing, 1000 + timing.stepMs / 2);
  const second = routeFlashFrame(points, timing, 1000 + timing.stepMs * 1.5);
  assert.equal(first.index, 1);
  assert.deepEqual(first.locations[1], [50, 14.5]);
  assert.equal(second.index, 2);
  assert.deepEqual(second.locations[1], [50.5, 15]);
  assert.equal(routeFlashFrame(points, timing, 999), null);
  assert.equal(routeFlashFrame(points, timing, timing.endsAt), null);
  assert.equal(routeFlashFrame(points, timing, timing.endsAt + 1000), null);
});

test("live flash leaves gaps dark and resumes at the next known hop", () => {
  const points = [
    { lat: 50, lon: 14 },
    { lat: 50.1, lon: 14 },
    { lat: 50.2, lon: 14, breakBefore: true },
    { lat: 50.3, lon: 14 },
  ];
  const timing = routeFlashTiming(points, 0);
  assert.equal(routeFlashFrame(points, timing, timing.stepMs * 1.5), null);
  const next = routeFlashFrame(points, timing, timing.stepMs * 2.25);
  assert.equal(next.index, 3);
  assert.deepEqual(next.locations[0], [50.2, 14]);
});
