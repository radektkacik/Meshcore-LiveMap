import { writeHeaders } from "./turnstile-client.js";

const API_TIMEOUT_MS = 20_000;

export function createApiClient(appPath) {
  function getResponse(path) {
    return fetch(appPath(path), { cache: "no-store", signal: AbortSignal.timeout(API_TIMEOUT_MS) });
  }

  async function getJsonWithResponse(path) {
    const response = await getResponse(path);
    if (!response.ok) throw new Error(`${response.status} ${response.statusText}`);
    return { data: await response.json(), response };
  }

  async function getJson(path) {
    return (await getJsonWithResponse(path)).data;
  }

  async function postJson(path, body, { timeout = API_TIMEOUT_MS, fallbackError } = {}) {
    const headers = await writeHeaders(appPath, path, { "Content-Type": "application/json" });
    const response = await fetch(appPath(path), {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeout),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new Error(data.error || fallbackError || `${response.status}`);
      error.status = response.status;
      throw error;
    }
    return data;
  }

  return { getResponse, getJson, getJsonWithResponse, postJson };
}
