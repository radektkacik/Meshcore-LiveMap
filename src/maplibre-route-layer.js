const VERTEX_FLOATS = 14;
const VERTEX_STRIDE = VERTEX_FLOATS * 4;
const P0_OFFSET = 0;
const P1_OFFSET = 2 * 4;
const DIST_OFFSET = 4 * 4;
const CORNER_OFFSET = 6 * 4;
const COLOR_OFFSET = 10 * 4;

const SEGMENT_CORNERS = [
  [0, -1], [1, -1], [1, 1],
  [0, -1], [1, 1], [0, 1],
];
const DISC_CORNERS = [
  [-1, -1], [1, -1], [1, 1],
  [-1, -1], [1, 1], [-1, 1],
];

const VERTEX_SHADER = `#version 300 es
precision highp float;

layout(location = 0) in vec2 a_p0;
layout(location = 1) in vec2 a_p1;
layout(location = 2) in vec2 a_dist;
layout(location = 3) in vec4 a_corner;
layout(location = 4) in vec4 a_color;

uniform mat4 u_matrix;
uniform vec2 u_viewport;
uniform float u_world_px;
uniform float u_width;

out float v_d;
out float v_side;
out vec2 v_local;
out vec4 v_color;
out float v_disc;

vec4 toClip(vec2 screen, float z, float w) {
  vec2 ndc = screen / u_viewport * 2.0 - 1.0;
  return vec4(ndc * w, z, w);
}

void main() {
  vec4 c0 = u_matrix * vec4(a_p0, 0.0, 1.0);
  vec4 c1 = u_matrix * vec4(a_p1, 0.0, 1.0);
  vec2 s0 = (c0.xy / c0.w * 0.5 + 0.5) * u_viewport;
  vec2 s1 = (c1.xy / c1.w * 0.5 + 0.5) * u_viewport;
  float extent = u_width * 0.5 + 1.0;
  v_color = a_color;

  vec2 delta = s1 - s0;
  float len = length(delta);
  if (len < 0.0001) {
    vec2 local = a_corner.xy * extent;
    vec2 pos = s0 + local;
    v_d = a_dist.x * u_world_px;
    v_side = 0.0;
    v_local = local;
    v_disc = 1.0;
    gl_Position = toClip(pos, c0.z, c0.w);
    return;
  }

  vec2 dir = delta / len;
  vec2 normal = vec2(-dir.y, dir.x);
  float extStart = a_corner.z * extent;
  float extEnd = a_corner.w * extent;
  float along = mix(-extStart, len + extEnd, a_corner.x);
  vec2 pos = s0 + dir * along + normal * (a_corner.y * extent);
  float d0 = a_dist.x * u_world_px - extStart;
  float d1 = a_dist.y * u_world_px + extEnd;
  v_d = mix(d0, d1, a_corner.x);
  v_side = a_corner.y * extent;
  v_local = vec2(0.0);
  v_disc = 0.0;
  float w = mix(c0.w, c1.w, a_corner.x);
  float z = mix(c0.z, c1.z, a_corner.x);
  gl_Position = toClip(pos, z, w);
}`;

const FRAGMENT_SHADER = `#version 300 es
precision highp float;

uniform float u_width;
uniform float u_dash;
uniform float u_gap;
uniform float u_offset;
uniform float u_opacity;

in float v_d;
in float v_side;
in vec2 v_local;
in vec4 v_color;
in float v_disc;

out vec4 fragColor;

void main() {
  float period = u_dash + u_gap;
  float x = mod(v_d + u_offset, period);
  float dx = x <= u_dash ? 0.0 : min(x - u_dash, period - x);
  float radial = v_disc > 0.5 ? length(v_local) : abs(v_side);
  float dist = sqrt(dx * dx + radial * radial);
  float radius = u_width * 0.5;
  float alpha = 1.0 - smoothstep(radius - 0.5, radius + 0.5, dist);
  float a = alpha * u_opacity;
  if (a <= 0.001) discard;
  fragColor = vec4(v_color.rgb * a, a);
}`;

export function parseRouteColor(value) {
  const text = typeof value === "string" ? value.trim() : "";
  let hex = null;
  if (/^#[0-9a-f]{3}$/i.test(text)) {
    hex = text[1] + text[1] + text[2] + text[2] + text[3] + text[3];
  } else if (/^#[0-9a-f]{6}$/i.test(text)) {
    hex = text.slice(1);
  } else if (/^#[0-9a-f]{8}$/i.test(text)) {
    hex = text.slice(1, 7);
  }
  if (!hex) return [1, 1, 1];
  return [
    Number.parseInt(hex.slice(0, 2), 16) / 255,
    Number.parseInt(hex.slice(2, 4), 16) / 255,
    Number.parseInt(hex.slice(4, 6), 16) / 255,
  ];
}

export function routeLineStyle(archive) {
  return archive
    ? { width: 2.5, dash: 4, gap: 8, opacity: 0.42 }
    : { width: 4, dash: 6, gap: 10, opacity: 1 };
}

export function mercatorPoint(lat, lon) {
  const clampedLat = Math.max(-85.05112878, Math.min(85.05112878, Number(lat)));
  const radians = clampedLat * Math.PI / 180;
  return [
    (Number(lon) + 180) / 360,
    (180 - (180 / Math.PI) * Math.log(Math.tan(Math.PI / 4 + radians / 2))) / 360,
  ];
}

export function buildRouteLineMesh(features) {
  let buffer = new Float32Array(4096);
  let length = 0;

  function ensure(extra) {
    if (length + extra <= buffer.length) return;
    const next = new Float32Array(Math.max(buffer.length * 2, length + extra));
    next.set(buffer);
    buffer = next;
  }

  function pushVertex(point, base, step, corner, extStart, extEnd, color, disc) {
    ensure(VERTEX_FLOATS);
    if (disc) {
      buffer[length++] = point[0];
      buffer[length++] = point[1];
      buffer[length++] = point[0];
      buffer[length++] = point[1];
      buffer[length++] = base;
      buffer[length++] = base;
      buffer[length++] = corner[0];
      buffer[length++] = corner[1];
      buffer[length++] = 0;
      buffer[length++] = 0;
    } else {
      buffer[length++] = point[0];
      buffer[length++] = point[1];
      buffer[length++] = step[0];
      buffer[length++] = step[1];
      buffer[length++] = base;
      buffer[length++] = base + Math.hypot(step[0] - point[0], step[1] - point[1]);
      buffer[length++] = corner[0];
      buffer[length++] = corner[1];
      buffer[length++] = extStart ? 1 : 0;
      buffer[length++] = extEnd ? 1 : 0;
    }
    buffer[length++] = color[0];
    buffer[length++] = color[1];
    buffer[length++] = color[2];
    buffer[length++] = 1;
  }

  let vertexCount = 0;
  for (const feature of features || []) {
    if (feature?.geometry?.type !== "LineString") continue;
    const coordinates = feature.geometry.coordinates || [];
    const points = [];
    for (const coordinate of coordinates) {
      const point = mercatorPoint(coordinate[1], coordinate[0]);
      const previous = points.at(-1);
      if (previous && previous[0] === point[0] && previous[1] === point[1]) continue;
      points.push(point);
    }
    if (points.length < 2) continue;
    const color = parseRouteColor(feature.properties?.color);
    const origin = Number.isFinite(feature.properties?.origin) ? feature.properties.origin : 0;
    const distances = [origin];
    for (let i = 1; i < points.length; i += 1) {
      const previous = points[i - 1];
      const point = points[i];
      distances[i] = distances[i - 1] + Math.hypot(point[0] - previous[0], point[1] - previous[1]);
    }
    for (let i = 0; i < points.length - 1; i += 1) {
      const point = points[i];
      const step = points[i + 1];
      const base = distances[i];
      const extStart = i === 0;
      const extEnd = i === points.length - 2;
      for (const corner of SEGMENT_CORNERS) {
        pushVertex(point, base, step, corner, extStart, extEnd, color, false);
      }
      vertexCount += 6;
    }
    for (let i = 1; i < points.length - 1; i += 1) {
      const previous = points[i - 1];
      const point = points[i];
      const next = points[i + 1];
      const inX = point[0] - previous[0];
      const inY = point[1] - previous[1];
      const outX = next[0] - point[0];
      const outY = next[1] - point[1];
      const inLength = Math.hypot(inX, inY);
      const outLength = Math.hypot(outX, outY);
      if (inLength === 0 || outLength === 0) continue;
      if ((inX * outX + inY * outY) / (inLength * outLength) > 0.9999) continue;
      for (const corner of DISC_CORNERS) {
        pushVertex(point, distances[i], point, corner, false, false, color, true);
      }
      vertexCount += 6;
    }
  }

  return {
    vertices: buffer.slice(0, length),
    vertexCount,
  };
}

function compileShader(gl, type, source) {
  const shader = gl.createShader(type);
  if (!shader) throw new Error("MapLibre route shader could not be created");
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader) || "unknown shader error";
    gl.deleteShader(shader);
    throw new Error(log);
  }
  return shader;
}

function createProgram(gl) {
  const vertex = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER);
  const fragment = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER);
  const program = gl.createProgram();
  if (!program) {
    gl.deleteShader(vertex);
    gl.deleteShader(fragment);
    throw new Error("MapLibre route program could not be created");
  }
  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.linkProgram(program);
  gl.deleteShader(vertex);
  gl.deleteShader(fragment);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(program) || "unknown program error";
    gl.deleteProgram(program);
    throw new Error(log);
  }
  return program;
}

export function createRouteDashLayer(state, id = "meshcore-route-preview-dash") {
  const layer = {
    id,
    type: "custom",
    renderingMode: "2d",
    ready: false,
    failed: false,
  };
  let program = null;
  let vertexBuffer = null;
  let vertexArray = null;
  let uploadedMesh = null;
  let uploadedVertexCount = 0;
  let mapRef = null;
  let uniforms = null;
  const matrix = new Float32Array(16);

  layer.onAdd = (map, gl) => {
    mapRef = map;
    layer.ready = false;
    layer.failed = false;
    try {
      program = createProgram(gl);
      vertexBuffer = gl.createBuffer();
      vertexArray = gl.createVertexArray();
      gl.bindVertexArray(vertexArray);
      gl.bindBuffer(gl.ARRAY_BUFFER, vertexBuffer);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, VERTEX_STRIDE, P0_OFFSET);
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(1, 2, gl.FLOAT, false, VERTEX_STRIDE, P1_OFFSET);
      gl.enableVertexAttribArray(2);
      gl.vertexAttribPointer(2, 2, gl.FLOAT, false, VERTEX_STRIDE, DIST_OFFSET);
      gl.enableVertexAttribArray(3);
      gl.vertexAttribPointer(3, 4, gl.FLOAT, false, VERTEX_STRIDE, CORNER_OFFSET);
      gl.enableVertexAttribArray(4);
      gl.vertexAttribPointer(4, 4, gl.FLOAT, false, VERTEX_STRIDE, COLOR_OFFSET);
      gl.bindVertexArray(null);
      gl.bindBuffer(gl.ARRAY_BUFFER, null);
      uniforms = {
        matrix: gl.getUniformLocation(program, "u_matrix"),
        viewport: gl.getUniformLocation(program, "u_viewport"),
        worldPx: gl.getUniformLocation(program, "u_world_px"),
        width: gl.getUniformLocation(program, "u_width"),
        dash: gl.getUniformLocation(program, "u_dash"),
        gap: gl.getUniformLocation(program, "u_gap"),
        offset: gl.getUniformLocation(program, "u_offset"),
        opacity: gl.getUniformLocation(program, "u_opacity"),
      };
      uploadedMesh = null;
      uploadedVertexCount = 0;
      layer.ready = true;
    } catch (error) {
      layer.failed = true;
      console.warn("MapLibre route shader není dostupný", error);
    }
  };

  layer.onRemove = (_map, gl) => {
    if (program) gl.deleteProgram(program);
    if (vertexBuffer) gl.deleteBuffer(vertexBuffer);
    if (vertexArray) gl.deleteVertexArray(vertexArray);
    program = null;
    vertexBuffer = null;
    vertexArray = null;
    uploadedMesh = null;
    uploadedVertexCount = 0;
    uniforms = null;
    layer.ready = false;
  };

  layer.render = (gl, options) => {
    if (!layer.ready || layer.failed) return;
    const mesh = state.mesh;
    const style = state.style;
    if (!mesh?.vertexCount || !style) return;
    const width = gl.drawingBufferWidth;
    const height = gl.drawingBufferHeight;
    const matrixSource = options?.defaultProjectionData?.mainMatrix;
    if (!width || !height || !matrixSource) return;
    if (mesh !== uploadedMesh) {
      gl.bindBuffer(gl.ARRAY_BUFFER, vertexBuffer);
      gl.bufferData(gl.ARRAY_BUFFER, mesh.vertices, gl.DYNAMIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, null);
      uploadedMesh = mesh;
      uploadedVertexCount = mesh.vertexCount;
    }
    matrix.set(matrixSource);
    const canvas = mapRef?.getCanvas?.();
    const cssWidth = canvas?.clientWidth || width;
    const pixelScale = width / cssWidth;
    const matrixWorldPx = Math.hypot(
      matrix[0] * width / 2,
      matrix[1] * height / 2,
    ) / (Math.abs(matrix[15]) || 1);
    const zoom = mapRef?.getZoom?.();
    const worldPx = Number.isFinite(zoom)
      ? 512 * Math.pow(2, zoom) * pixelScale
      : matrixWorldPx;
    gl.useProgram(program);
    gl.uniformMatrix4fv(uniforms.matrix, false, matrix);
    gl.uniform2f(uniforms.viewport, width, height);
    gl.uniform1f(uniforms.worldPx, worldPx);
    gl.uniform1f(uniforms.width, style.width * pixelScale);
    gl.uniform1f(uniforms.dash, style.dash * pixelScale);
    gl.uniform1f(uniforms.gap, style.gap * pixelScale);
    gl.uniform1f(uniforms.offset, state.offsetCss * pixelScale);
    gl.uniform1f(uniforms.opacity, style.opacity);
    gl.bindVertexArray(vertexArray);
    gl.drawArrays(gl.TRIANGLES, 0, uploadedVertexCount);
    gl.bindVertexArray(null);
  };

  return layer;
}
