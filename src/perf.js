import { createResolverPerf } from "./resolver-perf.js";

export function createPerfMonitor(enabled, { windowMs = 1000, beta = false } = {}) {
  const routes = enabled && beta ? createRouteMetrics() : null;
  const gauges = new Map();
  const timings = new Map();
  const hits = new Map();
  let element = null;
  let fps = 0;
  let worstFrameMs = 0;
  let frames = 0;
  let frameWindowStart = 0;
  let lastFrameAt = 0;

  function formatNumber(value) {
    return Number.isFinite(value) ? Math.round(value).toLocaleString("cs-CZ") : "–";
  }

  function record(name, ms) {
    let entry = timings.get(name);
    if (!entry) {
      entry = { avg: 0, count: 0, last: 0, max: 0, total: 0 };
      timings.set(name, entry);
    }
    entry.count += 1;
    entry.last = ms;
    entry.total += ms;
    entry.avg = entry.total / entry.count;
    if (ms > entry.max) entry.max = ms;
  }

  function measure(name, fn) {
    if (!enabled) return fn();
    const start = performance.now();
    try {
      return fn();
    } finally {
      record(name, performance.now() - start);
    }
  }

  function hit(name) {
    if (enabled) hits.set(name, (hits.get(name) || 0) + 1);
  }

  function set(name, value) {
    if (enabled) gauges.set(name, value);
  }

  function ensureElement() {
    if (element || !enabled || typeof document === "undefined" || !document.body) return;
    element = document.createElement("div");
    element.id = "perf-overlay";
    element.className = "perf-overlay";
    document.body.appendChild(element);
  }

  function render() {
    ensureElement();
    if (!element) return;
    const lines = [`FPS ${fps.toFixed(0)} · max frame ${worstFrameMs.toFixed(0)} ms`];
    const order = ["trasy", "animované", "prvky", "nody", "nodyCelkem", "archiv"];
    const gaugeText = order
      .filter((name) => gauges.has(name))
      .map((name) => `${name} ${formatNumber(gauges.get(name))}`)
      .join(" · ");
    if (gaugeText) lines.push(gaugeText);
    for (const [name, entry] of timings) {
      lines.push(`${name} ${entry.last.toFixed(1)} ms (avg ${entry.avg.toFixed(1)}, max ${entry.max.toFixed(1)})`);
    }
    if (hits.size) lines.push([...hits].map(([name, count]) => `${name} ${count}/s`).join(" · "));
    if (routes) lines.push(...routes.lines());
    element.textContent = lines.join("\n");
  }

  function frame(timestamp) {
    if (!enabled) return;
    if (lastFrameAt) worstFrameMs = Math.max(worstFrameMs, timestamp - lastFrameAt);
    lastFrameAt = timestamp;
    frames += 1;
    if (!frameWindowStart) frameWindowStart = timestamp;
    const elapsed = timestamp - frameWindowStart;
    if (elapsed < windowMs) return;
    fps = (frames * 1000) / elapsed;
    frames = 0;
    frameWindowStart = timestamp;
    render();
    worstFrameMs = 0;
    hits.clear();
  }

  return { enabled, routes, frame, hit, measure, record, set };
}

// Session counters survive the one-second overlay refresh. Only the latency
// samples roll over, independently for each kind of presentation.
export function createRouteMetrics(page = document, frame = requestAnimationFrame, now = () => performance.now()) {
  const sources = ["live", "archive", "other", "mixed"];
  const counters = Object.fromEntries(sources.map(source => [source, {
    requests: 0, limited: 0, prefixes: 0, cache: 0, shared: 0, skipped: 0,
  }]));
  const resolver = createResolverPerf();
  const samples = { live: [], archive: [] };
  const started = now();
  let generation = 0;
  page.addEventListener("visibilitychange", () => { generation++; });

  function start() {
    return page.hidden ? null : { at: now(), generation };
  }

  function presented(source, token, visible) {
    if (!token || token.generation !== generation || page.hidden || !visible()) return;
    // Allow a paint opportunity after Leaflet has scheduled its Canvas redraw.
    frame(() => frame(() => {
      if (token.generation !== generation || page.hidden || !visible()) return;
      const values = samples[source];
      const elapsed = now() - token.at;
      resolver.presented(source, token, elapsed);
      values.push(elapsed);
      if (values.length > 1000) values.shift();
    }));
  }

  function lines() {
    const seconds = Math.floor((now() - started) / 1000);
    const result = [`6A · ${seconds}s · ms · n / p50 / p95 / max`];
    for (const [source, values] of Object.entries(samples)) {
      const sorted = [...values].sort((a, b) => a - b);
      const stats = [0.5, 0.95, 1].map(q => sorted[Math.ceil(sorted.length * q) - 1]?.toFixed(1) ?? "–");
      result.push(`${source.padEnd(10)} ${sorted.length} / ${stats.join(" / ")}`);
    }
    result.push("Resolver   HTTP / 429 (%) / prefixes / cache / shared / skipped");
    for (const source of sources) {
      const c = counters[source];
      const rate = c.requests ? (100 * c.limited / c.requests).toFixed(1) + "%" : "–";
      const detail = source === "mixed" ? "" : ` / ${c.prefixes} / ${c.cache} / ${c.shared} / ${c.skipped}`;
      result.push(`${source.padEnd(10)} ${c.requests} / ${c.limited} (${rate})${detail}`);
    }
    return result.concat(resolver.lines());
  }

  return { start, presented, lines, counters, resolver };
}
