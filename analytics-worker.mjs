import { parentPort, workerData } from "node:worker_threads";
import { createPacketStore } from "./packet-store.mjs";

const store = createPacketStore(workerData, { readonly: true });
parentPort.on("message", ({ id, method, args }) => {
  try {
    parentPort.postMessage({ id, result: store[method](...args) });
  } catch (error) {
    parentPort.postMessage({ id, error: error.message });
  }
});
