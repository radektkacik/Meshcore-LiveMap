import { Worker } from "node:worker_threads";

export function createNodesResponse(workerData, { ttlMs, softTtlMs, onUsefulness, onSnapshot }) {
  let worker;
  let source;
  let counts;
  let snapshot;
  let failed = false;
  let stopped = false;
  let restart;
  let retryMs = 1_000;
  const waiters = new Set();

  function wake() {
    for (const resolve of waiters) resolve();
    waiters.clear();
  }

  function start() {
    worker = new Worker(new URL("./nodes-worker.mjs", import.meta.url), { workerData });
    worker.on("message", (message) => {
      if (message?.usefulness) {
        onUsefulness?.(message.usefulness);
        return;
      }
      if (message.error) {
        failed = true;
        console.error(`Nodes response failed: ${message.error}`);
      } else {
        if (message.sourceAt !== source.at) return;
        snapshot = { ...message, body: Buffer.from(message.body.buffer) };
        failed = false;
        retryMs = 1_000;
        onSnapshot?.();
      }
      wake();
    });
    worker.on("error", (error) => console.error(`Nodes worker error: ${error.message}`));
    worker.on("exit", (code) => {
      worker = null;
      if (stopped) return;
      failed = true;
      wake();
      console.error(`Nodes worker exited (${code}), restarting in ${retryMs} ms`);
      restart = setTimeout(start, retryMs);
      restart.unref();
      retryMs = Math.min(60_000, retryMs * 2);
    });
    if (counts) worker.postMessage({ counts });
    if (source) worker.postMessage(source);
  }
  start();

  function current(now = Date.now()) {
    if (!snapshot || now - snapshot.sourceAt > ttlMs) return null;
    return {
      body: snapshot.body,
      stale: failed || now - snapshot.sourceAt > softTtlMs || now - snapshot.at > 15_000,
    };
  }

  return {
    current,
    update(value, persist = false) {
      source = { ...value, persist };
      worker?.postMessage(source);
    },
    setCounts(value) {
      counts = value;
      worker?.postMessage({ counts });
    },
    // Only cold starts wait. Readers never queue behind a refresh.
    async ready() {
      if (!current() && source && !stopped) {
        await new Promise((resolve) => {
          const done = () => {
            clearTimeout(timer);
            waiters.delete(done);
            resolve();
          };
          const timer = setTimeout(done, 5_000);
          waiters.add(done);
        });
      }
      return current();
    },
    close() {
      stopped = true;
      clearTimeout(restart);
      wake();
      return worker?.terminate();
    },
  };
}
