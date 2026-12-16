import assert from "node:assert/strict";
import test from "node:test";
import {
  buildRouteLineMesh,
  createRouteDashLayer,
  mercatorPoint,
  parseRouteColor,
  routeLineStyle,
} from "../src/maplibre-route-layer.js";

const VERTEX_FLOATS = 14;

function vertexAt(mesh, index) {
  return mesh.vertices.slice(index * VERTEX_FLOATS, (index + 1) * VERTEX_FLOATS);
}

test("route colors accept short, full and alpha hex values", () => {
  assert.deepEqual(parseRouteColor("#f80"), [1, 0x88 / 255, 0]);
  assert.deepEqual(parseRouteColor("#123456"), [0x12 / 255, 0x34 / 255, 0x56 / 255]);
  assert.deepEqual(parseRouteColor("#12345680"), [0x12 / 255, 0x34 / 255, 0x56 / 255]);
  assert.deepEqual(parseRouteColor("not-a-color"), [1, 1, 1]);
});

test("route line styles match the Leaflet canvas widths and dash periods", () => {
  assert.deepEqual(routeLineStyle(false), { width: 4, dash: 6, gap: 10, opacity: 1 });
  assert.deepEqual(routeLineStyle(true), { width: 2.5, dash: 4, gap: 8, opacity: 0.42 });
});

test("buildRouteLineMesh makes endpoint-extended segments and a round join", () => {
  const feature = {
    type: "Feature",
    properties: { color: "#ff0000" },
    geometry: {
      type: "LineString",
      coordinates: [[14, 50], [15, 50], [15, 51]],
    },
  };
  const mesh = buildRouteLineMesh([feature]);
  assert.equal(mesh.vertexCount, 18);
  assert.equal(mesh.vertices.length, 18 * VERTEX_FLOATS);
  const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-6, `${actual} != ${expected}`);

  const first = vertexAt(mesh, 0);
  const a = mercatorPoint(50, 14);
  const b = mercatorPoint(50, 15);
  close(first[0], a[0]);
  close(first[1], a[1]);
  close(first[2], b[0]);
  close(first[3], b[1]);
  assert.equal(first[4], 0);
  close(first[5], Math.hypot(b[0] - a[0], b[1] - a[1]));
  assert.deepEqual([first[6], first[7], first[8], first[9]], [0, -1, 1, 0]);
  assert.deepEqual([...first.slice(10)], [1, 0, 0, 1]);

  const secondStart = vertexAt(mesh, 6);
  const c = mercatorPoint(51, 15);
  close(secondStart[2], c[0]);
  close(secondStart[3], c[1]);
  assert.ok(secondStart[4] > 0);
  assert.deepEqual([secondStart[6], secondStart[7], secondStart[8], secondStart[9]], [0, -1, 0, 1]);

  const join = vertexAt(mesh, 12);
  close(join[0], join[2]);
  close(join[1], join[3]);
  close(join[4], join[5]);
  assert.deepEqual([join[6], join[7], join[8], join[9]], [-1, -1, 0, 0]);
});

test("buildRouteLineMesh skips duplicates and straight internal points", () => {
  const mesh = buildRouteLineMesh([{
    type: "Feature",
    properties: { color: "#00ff00" },
    geometry: {
      type: "LineString",
      coordinates: [[0, 0], [0, 0], [1, 0], [2, 0], [2, 0]],
    },
  }]);
  assert.equal(mesh.vertexCount, 12);
  const first = vertexAt(mesh, 0);
  const last = vertexAt(mesh, 11);
  assert.deepEqual([first[8], first[9]], [1, 0]);
  assert.deepEqual([last[8], last[9]], [0, 1]);
});

test("buildRouteLineMesh offsets dash distances after erased hops", () => {
  const plain = buildRouteLineMesh([{
    type: "Feature",
    properties: { color: "#ffffff" },
    geometry: { type: "LineString", coordinates: [[14, 50], [15, 50]] },
  }]);
  const trimmed = buildRouteLineMesh([{
    type: "Feature",
    properties: { color: "#ffffff", origin: 0.25 },
    geometry: { type: "LineString", coordinates: [[14, 50], [15, 50]] },
  }]);
  assert.ok(Math.abs(vertexAt(trimmed, 0)[4] - vertexAt(plain, 0)[4] - 0.25) < 1e-6);
  assert.ok(Math.abs(vertexAt(trimmed, 0)[5] - vertexAt(plain, 0)[5] - 0.25) < 1e-6);
});

function createFakeGl() {
  const calls = { bufferData: 0, drawArrays: 0, uniforms: {}, deleted: [] };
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
    getShaderParameter: () => true,
    getShaderInfoLog: () => "",
    deleteShader(shader) { calls.deleted.push(shader); },
    createProgram: () => ({}),
    attachShader() {},
    linkProgram() {},
    getProgramParameter: () => true,
    getProgramInfoLog: () => "",
    deleteProgram(program) { calls.deleted.push(program); },
    createBuffer: () => ({}),
    bindBuffer() {},
    bufferData() { calls.bufferData += 1; },
    deleteBuffer(buffer) { calls.deleted.push(buffer); },
    createVertexArray: () => ({}),
    bindVertexArray() {},
    enableVertexAttribArray() {},
    vertexAttribPointer() {},
    deleteVertexArray(vao) { calls.deleted.push(vao); },
    getUniformLocation: (_program, name) => name,
    useProgram() {},
    uniformMatrix4fv(name, _transpose, value) { calls.uniforms[name] = [...value]; },
    uniform2f(name, x, y) { calls.uniforms[name] = [x, y]; },
    uniform1f(name, value) { calls.uniforms[name] = value; },
    drawArrays(_mode, _first, count) {
      calls.drawArrays += 1;
      calls.vertexCount = count;
    },
    drawingBufferWidth: 1000,
    drawingBufferHeight: 500,
  };
  return { gl, calls };
}

test("custom route layer uploads once per mesh and updates the dash offset uniform", () => {
  const { gl, calls } = createFakeGl();
  const state = {
    mesh: buildRouteLineMesh([{
      type: "Feature",
      properties: { color: "#123456" },
      geometry: { type: "LineString", coordinates: [[14, 50], [15, 50]] },
    }]),
    style: routeLineStyle(false),
    offsetCss: -4,
  };
  const layer = createRouteDashLayer(state);
  const map = { getCanvas: () => ({ clientWidth: 500 }) };
  layer.onAdd(map, gl);
  assert.equal(layer.ready, true);
  assert.equal(layer.failed, false);

  const options = {
    defaultProjectionData: {
      mainMatrix: new Float32Array([
        8, 0, 0, 0,
        0, -8, 0, 0,
        0, 0, 2, 0,
        0, 0, 0, 2,
      ]),
    },
  };
  layer.render(gl, options);
  layer.render(gl, options);
  assert.equal(calls.bufferData, 1);
  assert.equal(calls.drawArrays, 2);
  assert.equal(calls.vertexCount, 6);
  assert.equal(calls.uniforms.u_viewport[0], 1000);
  assert.equal(calls.uniforms.u_world_px, 2000);
  assert.equal(calls.uniforms.u_width, 8);
  assert.equal(calls.uniforms.u_dash, 12);
  assert.equal(calls.uniforms.u_gap, 20);
  assert.equal(calls.uniforms.u_offset, -8);
  assert.equal(calls.uniforms.u_opacity, 1);

  state.mesh = buildRouteLineMesh([{
    type: "Feature",
    properties: { color: "#123456" },
    geometry: { type: "LineString", coordinates: [[14, 50], [15, 50], [16, 50]] },
  }]);
  state.style = routeLineStyle(true);
  state.offsetCss = 0;
  layer.render(gl, options);
  assert.equal(calls.bufferData, 2);
  assert.equal(calls.vertexCount, 12);
  assert.equal(calls.uniforms.u_opacity, 0.42);

  layer.onRemove(map, gl);
  assert.equal(layer.ready, false);
  assert.equal(calls.deleted.length, 5);
});
