import { ACTIVITY_MAP_MODES } from "./activity-map-layer.js";

export const ROUTE_WINDOW_VALUES = [0, 300000, 900000, 3600000, 21600000, 86400000];
export const ALL_VIEW_ROLES = ["repeater", "companion", "room", "sensor", "unknown"];
export const ALL_VIEW_HASH_SIZES = [1, 2, 3];

// Parameters owned by the live view. Everything else in the address bar
// (LOS, gallery, renderer experiments, perf, legacy bounds, ...) is preserved.
export const MANAGED_VIEW_PARAMS = new Set([
  "lat", "lon", "z",
  "roles", "sizes", "lang",
  "base", "winterRelief", "winterContours",
  "preview", "retention",
  "other", "labels", "hide", "animate", "erase", "photos",
  "health", "healthStatus", "healthValues", "healthValue",
  "inactive", "observers", "watched",
  "anim", "window", "activity", "q", "packet", "node",
]);

const ACTIVITY_MODES = new Set(ACTIVITY_MAP_MODES);
const HEALTH_STATUS_VALUES = new Set(["full", "ok", "warn", "critical", "stale"]);

function finiteNumber(value) {
  if (value == null || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function readFlag(value) {
  if (value === "1" || value === true) return true;
  if (value === "0" || value === false) return false;
  return null;
}

export function routeWindowParam(windowMs) {
  if (windowMs === 300000) return "5m";
  if (windowMs === 900000) return "15m";
  if (windowMs === 3600000) return "1h";
  if (windowMs === 21600000) return "6h";
  if (windowMs === 86400000) return "24h";
  return null;
}

export function parseRouteWindowParam(value) {
  if (value == null || value === "") return null;
  const aliases = {
    live: 0,
    "5m": 300000,
    "15m": 900000,
    "1h": 3600000,
    "6h": 21600000,
    "24h": 86400000,
  };
  if (typeof value === "string" && Object.hasOwn(aliases, value)) return aliases[value];
  const number = Number(value);
  return ROUTE_WINDOW_VALUES.includes(number) ? number : null;
}

export function buildViewParams(view = {}) {
  const params = new URLSearchParams();
  const lat = finiteNumber(view.lat);
  const lon = finiteNumber(view.lon);
  const zoom = finiteNumber(view.zoom);
  if (lat != null) params.set("lat", lat.toFixed(5));
  if (lon != null) params.set("lon", lon.toFixed(5));
  if (zoom != null) params.set("z", String(Math.round(zoom * 100) / 100));
  if (Array.isArray(view.roles)) {
    params.set("roles", [...new Set(view.roles.filter((role) => ALL_VIEW_ROLES.includes(role)))].join(","));
  }
  if (Array.isArray(view.sizes)) {
    const sizes = [...new Set(view.sizes.map(Number).filter((size) => ALL_VIEW_HASH_SIZES.includes(size)))]
      .sort((a, b) => a - b);
    params.set("sizes", sizes.join(","));
  }
  if (view.lang) params.set("lang", view.lang);
  if (view.base) params.set("base", view.base);
  if (view.base === "winter") {
    if (view.winterRelief != null) params.set("winterRelief", view.winterRelief ? "1" : "0");
    if (view.winterContours != null) params.set("winterContours", view.winterContours ? "1" : "0");
  }
  if (view.preview === "2" || view.preview === "0") params.set("preview", view.preview);
  else if (view.preview === "classic" || view.preview === null) params.set("preview", "0");
  const retention = finiteNumber(view.retention);
  if (retention != null && retention >= 0) params.set("retention", String(Math.round(retention)));
  for (const [name, value] of [
    ["other", view.other],
    ["labels", view.labels],
    ["hide", view.hide],
    ["animate", view.animate],
    ["erase", view.erase],
    ["photos", view.photos],
    ["health", view.health],
    ["inactive", view.inactive],
    ["observers", view.observers],
  ]) {
    if (value != null) params.set(name, value ? "1" : "0");
  }
  if (view.health && HEALTH_STATUS_VALUES.has(view.healthStatus) && view.healthStatus !== "all") {
    params.set("healthStatus", view.healthStatus);
  }
  if (view.health && view.healthValues != null) {
    params.set("healthValues", view.healthValues ? "1" : "0");
    if (view.healthValues) {
      params.set("healthValue", view.healthValue === "voltage" ? "voltage" : "temperature");
    }
  }
  if (view.watched) params.set("watched", "1");
  if (view.anim === "svg") params.set("anim", "svg");
  const windowParam = routeWindowParam(view.windowMs);
  if (windowParam) params.set("window", windowParam);
  if (ACTIVITY_MODES.has(view.activity)) params.set("activity", view.activity);
  const query = String(view.query || "").trim();
  if (query) params.set("q", query);
  const packet = String(view.packet || "").trim().toLowerCase();
  if (/^[0-9a-f]{4,64}$/.test(packet)) params.set("packet", packet);
  const node = String(view.node || "").trim().toUpperCase();
  if (/^[0-9A-F]{64}$/.test(node)) params.set("node", node);
  return params;
}

export function parseViewParams(params) {
  const readBool = (name) => readFlag(params.get(name));
  const rolesValue = params.get("roles");
  const sizesValue = params.get("sizes");
  const previewValue = params.get("preview");
  const activityValue = params.get("activity");
  const nodeValue = String(params.get("node") || "").trim().toUpperCase();
  const packetValue = String(params.get("packet") || "").trim().toLowerCase();
  return {
    lat: finiteNumber(params.get("lat")),
    lon: finiteNumber(params.get("lon")),
    z: finiteNumber(params.get("z")),
    roles: rolesValue == null ? null : rolesValue.split(",").map((role) => role.trim())
      .filter((role) => ALL_VIEW_ROLES.includes(role)),
    sizes: sizesValue == null ? null : sizesValue.split(",").map(Number)
      .filter((size) => ALL_VIEW_HASH_SIZES.includes(size)),
    lang: ["cs", "en"].includes(params.get("lang")) ? params.get("lang") : null,
    base: params.get("base") || null,
    winterRelief: readBool("winterRelief"),
    winterContours: readBool("winterContours"),
    preview: previewValue === "2" ? "2" : ["0", "classic"].includes(previewValue) ? "0" : null,
    retention: finiteNumber(params.get("retention")),
    other: readBool("other"),
    labels: readBool("labels"),
    hide: readBool("hide"),
    animate: readBool("animate"),
    erase: readBool("erase"),
    photos: readBool("photos"),
    health: readBool("health"),
    healthStatus: HEALTH_STATUS_VALUES.has(params.get("healthStatus")) ? params.get("healthStatus") : null,
    healthValues: readBool("healthValues"),
    healthValue: ["temperature", "voltage"].includes(params.get("healthValue")) ? params.get("healthValue") : null,
    inactive: readBool("inactive"),
    observers: readBool("observers"),
    watched: readBool("watched"),
    anim: params.get("anim") === "svg" ? "svg" : "canvas",
    windowMs: parseRouteWindowParam(params.get("window")),
    activity: ACTIVITY_MODES.has(activityValue) ? activityValue : "",
    query: params.get("q") || "",
    packet: /^[0-9a-f]{4,64}$/.test(packetValue) ? packetValue : null,
    node: /^[0-9A-F]{64}$/.test(nodeValue) ? nodeValue : null,
  };
}

export function mergeLiveViewParams(currentParams, viewParams) {
  const merged = new URLSearchParams();
  for (const [key, value] of currentParams || []) {
    if (!MANAGED_VIEW_PARAMS.has(key)) merged.append(key, value);
  }
  for (const [key, value] of viewParams || []) {
    if (MANAGED_VIEW_PARAMS.has(key)) merged.set(key, value);
    else merged.append(key, value);
  }
  return merged;
}

export function liveViewUrl(href, viewParams) {
  const url = new URL(href);
  url.search = mergeLiveViewParams(url.searchParams, viewParams).toString();
  return url;
}
