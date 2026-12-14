import { statsDiagnostics, startTiming } from "./stats-diagnostics.mjs";

export function statsFailure(timeout = false) {
  return {
    status: timeout ? 504 : 502,
    body: Buffer.from(JSON.stringify({
      error: timeout ? "Analyzer API timed out" : "Analyzer API is unavailable",
    })),
    contentType: "application/json",
  };
}

// A client's disconnect must not cancel a refresh shared with other readers.
export function createStatsRefresh({ collect, periodicMs, now = Date.now, random = Math.random }) {
  let pending;
  let retryAt = 0;
  let retryDelay = 15000;
  let retryTimer;
  let failure;
  let stopped = false;

  function retry() {
    if (stopped) return;
    const remaining = retryAt - now();
    if (remaining > 0) {
      retryTimer = setTimeout(retry, remaining);
      retryTimer.unref();
      return;
    }
    void refresh("retry");
  }

  function refresh(trigger = "refresh") {
    const timing = statsDiagnostics ? startTiming("stats-refresh", { trigger }) : null;
    if (pending) {
      // A scheduled sample must survive joining a cache-only fetch in flight.
      if (trigger !== "cold") pending.request.recordHistory = true;
      timing?.finish("joined");
      return pending.result;
    }
    if (stopped || now() < retryAt) {
      timing?.finish("backoff");
      return Promise.resolve(failure ?? statsFailure());
    }
    clearTimeout(retryTimer);
    const request = { recordHistory: trigger !== "cold" };
    const resultPromise = Promise.resolve().then(() => collect(trigger, request)).catch(() => statsFailure()).then(result => {
      pending = null;
      if (result.status >= 200 && result.status < 300) {
        retryDelay = 15000;
        retryAt = 0;
        failure = undefined;
        timing?.finish();
      } else {
        failure = result;
        const wait = Math.min(300000, Math.round(retryDelay * (1 + random() * 0.1)));
        retryAt = now() + wait;
        retryDelay = Math.min(300000, retryDelay * 2);
        timing?.finish("failed");
        // On-demand mode never creates background traffic.
        if (periodicMs > 0 && !stopped) {
          retryTimer = setTimeout(retry, wait);
          retryTimer.unref();
        }
      }
      return result;
    });
    pending = { request, result: resultPromise };
    return resultPromise;
  }

  return {
    refresh,
    stop() {
      stopped = true;
      clearTimeout(retryTimer);
    },
  };
}
