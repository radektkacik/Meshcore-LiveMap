import { statsFailure } from "./stats-refresh.mjs";
import { statsDiagnostics, startTiming } from "./stats-diagnostics.mjs";

// Each collector owns its in-flight flag. Scheduling and delivery stay with the caller.
export function createStatsCollector({ upstream, statsTimeoutMs, store, publish, operation }) {
  let statsActive = false;

  return async function collectStats(trigger = "refresh", sentAt, request) {
    const timing = statsDiagnostics ? startTiming(operation, {
      trigger, ...(sentAt == null ? {} : { queueMs: performance.now() - sentAt }),
    }) : null;
    if (statsActive) {
      timing?.finish("busy");
      return statsFailure();
    }
    statsActive = true;
    let phase = "headers";
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), statsTimeoutMs);
    timeout.unref();
    try {
      const response = await fetch(`${upstream}/api/stats`, {
        headers: { Accept: "application/json" },
        signal: controller.signal,
      });
      timing?.mark("headersMs");
      phase = "body";
      const body = Buffer.from(await response.arrayBuffer());
      timing?.mark("bodyMs");
      const result = { status: response.status, body, contentType: response.headers.get("content-type") };
      if (!response.ok) {
        timing?.finish("http-" + response.status);
        console.error(`Stats collection failed: CoreScope returned HTTP ${response.status}`);
        return result;
      }
      phase = "parse";
      const data = JSON.parse(body.toString("utf8"));
      timing?.mark("parseMs");
      // Check after the last await so a joining interval can require a sample.
      if (trigger === "cold" && !request?.recordHistory) {
        phase = "publish";
        publish(body, result.contentType, result.status);
        timing?.mark("publishMs");
        timing?.finish();
        return result;
      }
      phase = "sqlite";
      const startedAt = Date.now();
      store.recordStats(data, undefined, timing?.fields);
      timing?.mark("sqliteMs");
      phase = "publish";
      const writeMs = Date.now() - startedAt;
      publish(body, result.contentType, result.status);
      timing?.mark("publishMs");
      timing?.finish();
      if (writeMs > 500) console.warn(`Stats SQLite write took ${writeMs} ms`);
      return result;
    } catch (error) {
      timing?.finish(error.name === "AbortError" ? "timeout-" + phase : "error-" + phase);
      // JSON.parse errors can include a fragment of the upstream response.
      const context = phase === "parse" ? "invalid JSON" : error.name === "AbortError"
        ? `timeout after ${Math.round(statsTimeoutMs / 1000)} s`
        : String(error.cause?.code || error.message);
      console.error(`Stats collection failed: ${context} (${upstream})`);
      return statsFailure(error.name === "AbortError");
    } finally {
      clearTimeout(timeout);
      statsActive = false;
    }
  };
}
