import assert from "node:assert/strict";
import test from "node:test";
import {
  HEAVY_ROUTE_ANIMATION_FPS,
  HEAVY_ROUTE_COUNT,
  LIVE_ROUTE_DRAW_MS,
  NORMAL_ROUTE_ANIMATION_FPS,
  createRouteErasePlan,
  remainingRouteSegment,
  routeAnimationFps,
  routeEraseProgress,
  routeTrimDashOffset,
} from "../src/route-animation.js";

test("canvas route animation uses the normal frame rate below heavy load", () => {
  assert.equal(routeAnimationFps(0), NORMAL_ROUTE_ANIMATION_FPS);
  assert.equal(routeAnimationFps(119), NORMAL_ROUTE_ANIMATION_FPS);
});

test("canvas route animation lowers the frame rate at heavy route counts", () => {
  assert.equal(HEAVY_ROUTE_COUNT, 120);
  assert.equal(HEAVY_ROUTE_ANIMATION_FPS, 7);
  assert.equal(routeAnimationFps(120), HEAVY_ROUTE_ANIMATION_FPS);
  assert.equal(routeAnimationFps(350), HEAVY_ROUTE_ANIMATION_FPS);
});

test("invalid route counts keep the normal frame rate", () => {
  assert.equal(routeAnimationFps(Number.NaN), NORMAL_ROUTE_ANIMATION_FPS);
  assert.equal(routeAnimationFps(-1), NORMAL_ROUTE_ANIMATION_FPS);
});

test("the full route appears first and then erases from the origin to the endpoint", () => {
  const points = [[50, 14], [50, 15], [51, 15]];
  const { segments: [segment] } = createRouteErasePlan([points]);
  assert.equal(routeEraseProgress(0), 0);
  assert.equal(routeEraseProgress(3999), 0);
  assert.equal(routeEraseProgress(9000), 0.5);
  assert.equal(routeEraseProgress(LIVE_ROUTE_DRAW_MS), 1);
  assert.deepEqual(remainingRouteSegment(segment, segment.stations[1] / 2), [[50, 14.5], [50, 15], [51, 15]]);
  assert.deepEqual(remainingRouteSegment(segment, segment.stations[1]), [[50, 15], [51, 15]]);
  assert.deepEqual(remainingRouteSegment(segment, segment.end), []);
});

test("erasing a route leaves disconnected sections separate", () => {
  const { segments: [first, second] } = createRouteErasePlan([
    [[50, 14], [50, 15]],
    [[51, 16], [52, 16]],
  ]);
  assert.equal(first.end, second.start);
  assert.deepEqual(remainingRouteSegment(second, first.end - 1), [[51, 16], [52, 16]]);
  assert.deepEqual(remainingRouteSegment(second, (second.start + second.end) / 2), [[51.5, 16], [52, 16]]);
});

test("the dash phase counts the removed screen distance through turns and zoom changes", () => {
  const { segments: [segment] } = createRouteErasePlan([[[0, 0], [0, 2], [3, 2]]]);
  const remaining = remainingRouteSegment(segment, (segment.stations[1] + segment.end) / 2);
  const project = ([lat, lon], zoom) => ({ x: lon * zoom, y: lat * zoom });
  assert.equal(routeTrimDashOffset(segment, remaining, 10, project), 35);
  assert.equal(routeTrimDashOffset(segment, remaining, 20, project), 70);
});
