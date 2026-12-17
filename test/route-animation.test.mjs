import assert from "node:assert/strict";
import test from "node:test";
import { createRouteAnimationController } from "../src/route-animation-controller.js";
import {
  HEAVY_ROUTE_ANIMATION_FPS,
  HEAVY_ROUTE_COUNT,
  LIVE_ROUTE_DRAW_MS,
  NORMAL_ROUTE_ANIMATION_FPS,
  createRouteErasePlan,
  erasedRouteHops,
  routeAnimationFps,
  routeDashOffset,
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

test("the full route appears first and then loses whole hops at distinct times", () => {
  const { hops } = createRouteErasePlan([[[50, 14], [50, 15], [51, 15], [52, 16]]]);
  assert.equal(hops, 3);
  assert.equal(erasedRouteHops(hops, 3999), 0);
  assert.equal(erasedRouteHops(hops, 4000), 1);
  assert.equal(erasedRouteHops(hops, 8999), 1);
  assert.equal(erasedRouteHops(hops, 9000), 2);
  assert.equal(erasedRouteHops(hops, LIVE_ROUTE_DRAW_MS - 1), 2);
  assert.equal(erasedRouteHops(hops, LIVE_ROUTE_DRAW_MS), 3);
  assert.equal(erasedRouteHops(1, LIVE_ROUTE_DRAW_MS - 1), 0);
});

test("erasing a route leaves disconnected sections separate", () => {
  const { hops, segments: [first, second] } = createRouteErasePlan([
    [[50, 14], [50, 14], [50, 15]],
    [[51, 16], [52, 16]],
  ]);
  assert.equal(hops, 2);
  assert.equal(first.end, second.start);
  assert.deepEqual(first.points, [[50, 14], [50, 15]]);
  assert.deepEqual(second.points, [[51, 16], [52, 16]]);
});

test("the shared dash phase moves forward over one 16px live cycle", () => {
  assert.equal(routeDashOffset(0), -0);
  assert.equal(routeDashOffset(750), -10);
  assert.equal(routeDashOffset(1200), -0);
  assert.equal(routeDashOffset(1875), -9);
});

test("the dash phase counts the removed screen distance through turns and zoom changes", () => {
  const { segments: [segment] } = createRouteErasePlan([[[0, 0], [0, 2], [3, 2], [3, 4]]]);
  const project = ([lat, lon], zoom) => ({ x: lon * zoom, y: lat * zoom });
  assert.equal(routeTrimDashOffset(segment, 2, 10, project), 50);
  assert.equal(routeTrimDashOffset(segment, 2, 20, project), 100);
});

test("route ticks only queue visible lines once and stop when hidden", (t) => {
  globalThis.document = { hidden: false };
  t.after(() => { delete globalThis.document; });
  const queued = [];
  const timers = new Map();
  t.mock.method(globalThis, "setTimeout", (fn, delay) => {
    timers.set(fn, delay);
    return fn;
  });
  t.mock.method(globalThis, "clearTimeout", fn => timers.delete(fn));
  const visible = { _pxBounds: { intersects: bounds => bounds === "canvas" } };
  const outside = { _pxBounds: { intersects: () => false } };
  const activeRoutes = new Map([
    [1, { lines: [visible, outside] }],
    [2, { lines: [visible], erasure: { shownAt: -LIVE_ROUTE_DRAW_MS } }],
  ]);
  const controller = createRouteAnimationController({
    state: { animationEnabled: true, activeRoutes },
    map: { hasLayer: () => true },
    routeLayer: { removeLayer() {} },
    routeRenderer: { _bounds: "canvas", _requestRedraw: line => queued.push(line) },
    perf: { hit() {} },
  });
  controller.updateRouteAnimation();
  controller.updateRouteAnimation();
  assert.equal(timers.size, 1);
  const [[tick, delay]] = timers;
  assert.equal(delay, 1000 / NORMAL_ROUTE_ANIMATION_FPS);
  timers.delete(tick);
  tick();
  assert.deepEqual(queued, [visible]);
  assert.equal(activeRoutes.size, 1);
  assert.equal(timers.size, 1);
  document.hidden = true;
  controller.updateRouteAnimation();
  assert.equal(timers.size, 0);
});
