import test from "node:test";
import assert from "node:assert/strict";
import { createMapLibreRoutePreview, routeFeatures } from "../src/maplibre-route-preview.js";
import { routeDashOffset } from "../src/route-animation.js";

const route = {
  id: "sample", color: "#123456", packetType: 9, shownAt: 10,
  snrValues: [null, 8, 999, null],
  points: [
    { lon: 14, lat: 50 }, { lon: 15, lat: 50 },
    { lon: 16, lat: 50, breakBefore: true }, { lon: 17, lat: 50 },
  ],
};
const snrColor = snr => snr === 8 ? "#ff0000" : "#ffffff";

test("MapLibre uses measured TRACE colors and does not bridge an unknown hop", () => {
  const features = routeFeatures(route, { snrColor });
  assert.deepEqual(features.map(({ geometry }) => geometry.coordinates),
    [[[14, 50], [15, 50]], [[16, 50], [17, 50]]]);
  assert.deepEqual(features.map(({ properties }) => properties.color), ["#ff0000", route.color]);
});

test("live erasure removes complete hops while archive retains the full path", () => {
  const options = { erase: true, now: 4010, snrColor };
  const features = routeFeatures(route, options);
  assert.deepEqual(features.map(({ geometry }) => geometry.coordinates), [[[16, 50], [17, 50]]]);
  assert.equal(routeFeatures(route, { ...options, archive: true }).length, 2);
  assert.deepEqual(routeFeatures(route, { ...options, now: 14010 }), []);
});

test("preview only updates GeoJSON when geometry or trimmed hops change", () => {
  let source;
  let updates = 0;
  let lastData;
  const gl = {
    getSource: () => source,
    isStyleLoaded: () => true,
    addSource(id, { data }) {
      lastData = data;
      source = { setData(data) { updates++; lastData = data; } };
    },
    getStyle: () => ({ layers: [] }),
    addLayer() {},
    setPaintProperty() {},
  };
  const preview = createMapLibreRoutePreview({ getMap: () => gl, snrColor });
  const moving = { ...route };
  preview.update([moving], { erase: true, now: 20 });
  preview.update([moving], { erase: true, now: 30 });
  assert.equal(updates, 0);
  preview.update([moving], { erase: true, now: 4010 });
  assert.equal(updates, 1);
  assert.equal(lastData.features.length, 1);
  moving.points = [...moving.points.slice(0, -1), { lon: 18, lat: 50 }];
  preview.update([moving], { erase: true, now: 4020 });
  assert.equal(updates, 2);
  assert.deepEqual(lastData.features[0].geometry.coordinates, [[16, 50], [18, 50]]);
});

function createRenderableGl({ failShaders = false } = {}) {
  let source;
  let customLayer;
  const layers = new Map();
  const paints = new Map();
  const uniforms = {};
  let repaints = 0;
  const map = {
    getCanvas: () => ({ clientWidth: 500 }),
    getLayer: id => layers.get(id),
  };
  const gl = {
    VERTEX_SHADER: 1,
    FRAGMENT_SHADER: 2,
    COMPILE_STATUS: 3,
    LINK_STATUS: 4,
    ARRAY_BUFFER: 5,
    DYNAMIC_DRAW: 6,
    FLOAT: 7,
    TRIANGLES: 8,
    createShader: () => ({}),
    shaderSource() {},
    compileShader() {},
    getShaderParameter: () => !failShaders,
    getShaderInfoLog: () => "test shader failure",
    deleteShader() {},
    createProgram: () => ({}),
    attachShader() {},
    linkProgram() {},
    getProgramParameter: () => true,
    getProgramInfoLog: () => "",
    deleteProgram() {},
    createBuffer: () => ({}),
    bindBuffer() {},
    bufferData() {},
    deleteBuffer() {},
    createVertexArray: () => ({}),
    bindVertexArray() {},
    enableVertexAttribArray() {},
    vertexAttribPointer() {},
    deleteVertexArray() {},
    getUniformLocation: (_program, name) => name,
    useProgram() {},
    uniformMatrix4fv(name, _transpose, value) { uniforms[name] = [...value]; },
    uniform2f(name, x, y) { uniforms[name] = [x, y]; },
    uniform1f(name, value) { uniforms[name] = value; },
    drawArrays() {},
    drawingBufferWidth: 1000,
    drawingBufferHeight: 500,
    getSource: () => source,
    isStyleLoaded: () => true,
    addSource(_id, { data }) {
      source = { data, setData(next) { source.data = next; } };
    },
    getStyle: () => ({ layers: [{ id: "labels", type: "symbol" }] }),
    addLayer(layer) {
      layers.set(layer.id, layer);
      if (layer.type === "custom") {
        customLayer = layer;
        layer.onAdd(map, gl);
      }
    },
    setPaintProperty(id, name, value) {
      paints.set(`${id}:${name}`, value);
    },
    triggerRepaint() {
      repaints++;
    },
  };
  return {
    gl,
    paints,
    uniforms,
    layers,
    get customLayer() { return customLayer; },
    get repaints() { return repaints; },
  };
}

const renderOptions = {
  defaultProjectionData: {
    mainMatrix: new Float32Array([
      8, 0, 0, 0,
      0, -8, 0, 0,
      0, 0, 2, 0,
      0, 0, 0, 2,
    ]),
  },
};

test("preview animates the custom MapLibre dash layer at the configured cadence", () => {
  const env = createRenderableGl();
  const preview = createMapLibreRoutePreview({ getMap: () => env.gl, snrColor });
  const originalRaf = globalThis.requestAnimationFrame;
  const originalCancel = globalThis.cancelAnimationFrame;
  let nextFrame = null;
  let nextId = 1;
  globalThis.requestAnimationFrame = callback => {
    const id = nextId++;
    nextFrame = { id, callback };
    return id;
  };
  globalThis.cancelAnimationFrame = id => {
    if (nextFrame?.id === id) nextFrame = null;
  };
  try {
    const liveRoute = {
      id: "live", color: "#246fc4", packetType: 2, shownAt: 0,
      points: [{ lon: 14, lat: 50 }, { lon: 15, lat: 50 }],
    };
    assert.equal(preview.update([liveRoute], { animate: true, now: 100 }), true);
    assert.equal(env.paints.get("meshcore-route-preview:line-opacity"), 0);
    assert.equal(env.customLayer.ready, true);
    assert.ok(nextFrame);

    env.customLayer.render(env.gl, renderOptions);
    assert.equal(env.uniforms.u_offset, 0);

    const repaintsBefore = env.repaints;
    let frame = nextFrame;
    nextFrame = null;
    frame.callback(750);
    assert.equal(env.repaints, repaintsBefore + 1);
    env.customLayer.render(env.gl, renderOptions);
    assert.ok(Math.abs(env.uniforms.u_offset - routeDashOffset(750) * 2) < 1e-5);
    assert.ok(nextFrame);

    frame = nextFrame;
    nextFrame = null;
    frame.callback(800);
    assert.equal(env.repaints, repaintsBefore + 1);
    assert.ok(nextFrame);

    frame = nextFrame;
    nextFrame = null;
    frame.callback(850);
    assert.equal(env.repaints, repaintsBefore + 2);
    env.customLayer.render(env.gl, renderOptions);
    assert.ok(Math.abs(env.uniforms.u_offset - routeDashOffset(850) * 2) < 1e-5);

    preview.update([liveRoute], { animate: false, now: 900 });
    assert.equal(nextFrame, null);

    preview.update([liveRoute], { archive: true, now: 900 });
    env.customLayer.render(env.gl, renderOptions);
    assert.equal(env.uniforms.u_opacity, 0.42);
    assert.equal(env.uniforms.u_width, 5);
  } finally {
    globalThis.requestAnimationFrame = originalRaf;
    globalThis.cancelAnimationFrame = originalCancel;
  }
});

test("preview keeps static MapLibre dashes visible when the custom shader fails", () => {
  const env = createRenderableGl({ failShaders: true });
  const preview = createMapLibreRoutePreview({ getMap: () => env.gl, snrColor });
  const originalWarn = console.warn;
  console.warn = () => {};
  try {
    preview.update([{
      id: "live", color: "#246fc4", packetType: 2, shownAt: 0,
      points: [{ lon: 14, lat: 50 }, { lon: 15, lat: 50 }],
    }], { animate: true, now: 100 });
  } finally {
    console.warn = originalWarn;
  }
  assert.equal(env.customLayer.failed, true);
  assert.equal(env.paints.get("meshcore-route-preview:line-opacity"), 1);
  assert.equal(env.paints.get("meshcore-route-preview:line-dasharray").join(","), "1.5,2.5");
});
