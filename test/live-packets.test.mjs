import test from "node:test";
import assert from "node:assert/strict";
import { createRouteRenderer, routeSegments } from "../src/route-renderer.js";
import { createLivePackets } from "../src/live-packets.js";
import { createPacketStream } from "../src/packet-stream.js";
import { RouteVersionState } from "../src/route-model.js";
import { createRouteAnimationController } from "../src/route-animation-controller.js";
import { createRouteErasePlan } from "../src/route-animation.js";

const time = 1700000000000;
const packet = (hash, age = 0) => ({ hash, timestamp: time - age, path_json: '["aa","bb"]' });

function fixture(options = {}) {
  const events = [], routes = [];
  const pipeline = createLivePackets({
    state: { retentionMs: 30000 }, nowMs: () => time, maxPathLength: 32, maxPending: 2,
    routeVersions: new RouteVersionState(), routeStore: { addLive: route => routes.push(route) },
    observePacket() {}, updateAdvertNode: (p, { live }) => events.push([p.hash, live]),
    resolvePrefixes() {}, packetPoints: (_, path) => path, routeSegments: points => [points],
    routeRecord: p => ({ hash: p.hash }), syncRoutePresentation: () => events.push("draw"),
    ...options,
  });
  return { ...pipeline, events, routes };
}

test("snapshot precedes bounded startup queue, arrivals during resolution stay live", async () => {
  const f = fixture();
  for (const hash of ["discard", "a", "b"]) f.dispatchPacket(packet(hash));
  const startup = f.releasePendingPackets([packet("snapshot")]);
  assert.equal(f.isReady(), false);
  f.dispatchPacket(packet("c"));
  await startup;
  assert.equal(f.isReady(), true);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(f.events, [["snapshot", false], ["a", false], ["b", false], "draw", ["c", true], "draw"]);
  assert.deepEqual(f.routes.map(r => r.hash), ["snapshot", "a", "b", "c"]);
});

test("expired packets, duplicates and unresolved routes do not add lines", async () => {
  const f = fixture({ packetPoints: p => p.hash === "unknown" ? [] : [1, 2], routeSegments: points => points });
  await f.releasePendingPackets([packet("expired", 30000), packet("ok", 20000), packet("ok"), packet("unknown")]);
  assert.deepEqual(f.routes.map(r => r.hash), ["ok"]);
  assert.ok(performance.now() - f.routes[0].shownAt >= 20000);
});

test("overlapping snapshot batches draw once after both complete", async () => {
  let resume;
  const wait = new Promise(resolve => { resume = resolve; });
  let first = true;
  const f = fixture({ resolvePrefixes() { if (first) { first = false; return wait; } } });
  const slow = f.processPacketBatch([packet("a")]);
  await f.processPacketBatch([packet("b")]);
  assert.deepEqual(f.events, [["b", false]]);
  resume();
  await slow;
  assert.deepEqual(f.events, [["b", false], ["a", false], "draw"]);
});

test("watchdog replaces a stalled source once and ignores all late events", async () => {
  let clock = time;
  const state = { lastPacketAt: 0 };
  const events = [];
  const stream = createPacketStream({
    state, now: () => clock,
    openSource: () => ({
      addEventListener(type, cb) { this[type] = data => cb({ data: JSON.stringify(data) }); },
      close() { this.closed = true; },
    }),
    getJson: async path => { events.push(path); return { packets: [1] }; },
    processPacketBatch: batch => events.push(batch), dispatchPacket: p => events.push(p),
    reloadForServerBuild() {}, onConnection: connected => events.push(connected),
    onViewers: n => events.push(n), updatePacketAge() {}, updateMapStatus() {},
  });
  stream.connectPacketStream();
  const old = state.packetSource;
  old.status({ connected: true, time: clock + 250, viewers: 7 });
  assert.equal(state.serverSkewMs, 250);
  clock += 299999;
  stream.watchPacketStream();
  assert.equal(state.packetSource, old);
  clock++;
  stream.watchPacketStream();
  stream.watchPacketStream();
  assert.ok(old.closed);
  assert.equal(state.packetStreamState, "interrupted");
  await new Promise(resolve => setImmediate(resolve));
  state.packetSource.status({ connected: true });
  old.status({ connected: false });
  old.packet("late");
  old.onerror();
  assert.equal(state.lastPacketAt, 0);
  state.packetSource.packet("new");
  assert.equal(state.lastPacketAt, clock);
  assert.equal(state.packetStreamState, "open");
  assert.deepEqual(events, [true, 7, null, "/api/recent?seconds=30", [1], true, "new"]);
});

test("erasure removes complete hops without joining separated segments", () => {
  const paths = [[[0, 0], [1, 1]], [[3, 3], [4, 4], [5, 5]]];
  const visible = paths.slice();
  const lines = paths.map((_, i) => ({ options: {}, setLatLngs(points) { visible[i] = points; } }));
  const erasure = { ...createRouteErasePlan(paths), firstVisible: 0, removedHops: 0, shownAt: 0 };
  const map = { getZoom: () => 10, project: ([x, y]) => ({ round: () => ({ x, y }) }) };
  const controller = createRouteAnimationController({ map });
  controller.updateRouteErasure({ erasure, lines }, 4000);
  assert.deepEqual(visible, [[], paths[1]]);
  controller.updateRouteErasure({ erasure, lines }, 9000);
  assert.deepEqual(visible, [[], [[4, 4], [5, 5]]]);
  assert.equal(lines[1].options.routeTrimOffset, Math.SQRT2);
});

test("TRACE keeps a gap and only colors segments with measured SNR", () => {
  const points = [0, 1, 3, 4].map(i => ({ lat: i, lon: i, pathIndex: i, breakBefore: i === 3 }));
  const paths = routeSegments(points);
  assert.deepEqual(paths, [[[0, 0], [1, 1]], [[3, 3], [4, 4]]]);
  assert.deepEqual(routeSegments(points.slice(1, 3)), []);
  const layer = () => ({ addTo() { return this; }, bindTooltip() { return this; }, on() {} });
  const L = {
    polyline: (path, options) => ({ ...layer(), path, options }),
    marker: layer, layerGroup: layer, circleMarker: layer, divIcon: layer,
  };
  const render = createRouteRenderer({
    L, state: { animationMode: "canvas" }, liveRouteErasureEnabled: () => false,
    snrColor: value => String(value), formatHops: String, t: key => key,
  });
  const route = { points, packetType: 9, snrValues: [0, 5, 6, 8, null], color: "neutral", typeLabel: "TRACE" };
  for (const archive of [false, true]) {
    const { lines } = render(route, { archive });
    assert.deepEqual(lines.map(line => line.path), paths);
    assert.deepEqual(lines.map(line => line.options.color), ["5", "neutral"]);
    assert.equal(lines[0].options.dashArray, archive ? "4 8" : "6 10");
  }
});
