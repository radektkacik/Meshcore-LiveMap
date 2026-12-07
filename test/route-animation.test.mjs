import assert from "node:assert/strict";
import test from "node:test";
import {
  HEAVY_ROUTE_ANIMATION_FPS,
  HEAVY_ROUTE_COUNT,
  LIVE_ROUTE_DRAW_MS,
  NORMAL_ROUTE_ANIMATION_FPS,
  createRouteErasePlan,
  routeAnimationFps,
  routeEraseProgress,
  routeFadeStops,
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

test("the full route appears first and then fades from the origin to the endpoint", () => {
  const points = [[50, 14], [50, 15], [51, 15]];
  const { distance, segments: [segment] } = createRouteErasePlan([points]);
  assert.equal(routeEraseProgress(0), 0);
  assert.equal(routeEraseProgress(3999), 0);
  assert.equal(routeEraseProgress(9000), 0.5);
  assert.equal(routeEraseProgress(LIVE_ROUTE_DRAW_MS), 1);
  const [start, end] = [segment.start, segment.end];
  assert.ok(routeFadeStops(distance, 0, start, end).every(({ opacity }) => opacity === 1));
  const middle = routeFadeStops(distance, 0.5, start, end);
  assert.equal(middle[0].opacity, 0);
  assert.equal(middle.at(-1).opacity, 1);
  assert.ok(middle[1].offset > 0 && middle[1].offset < middle[2].offset && middle[2].offset < 1);
  assert.ok(routeFadeStops(distance, 1, start, end).every(({ opacity }) => opacity === 0));
});

test("fading a route preserves gaps and starts with its earliest section", () => {
  const { distance, segments: [first, second] } = createRouteErasePlan([
    [[50, 14], [50, 15]],
    [[51, 16], [52, 16]],
  ]);
  assert.equal(first.end, second.start);
  assert.deepEqual(second.points, [[51, 16], [52, 16]]);
  const firstFade = routeFadeStops(distance, 0.2, first.start, first.end);
  const secondFade = routeFadeStops(distance, 0.2, second.start, second.end);
  assert.ok(firstFade[0].opacity < 0.5);
  assert.ok(secondFade.every(({ opacity }) => opacity === 1));
});
