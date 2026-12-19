import { validCoords } from "./node-model.js";
import { regionCodeAt } from "./cz-regions.js";

const TELEMETRY_FIELDS = {
  battery: "batteryMv",
  temperature: "temperatureC",
  humidity: "humidityPct",
  current: "currentMa",
};

const BATTERY_STATUS_RANK = new Map(["stale", "critical", "warn", "ok", "full"].map((status, rank) => [status, rank]));

export function nodeListTelemetry(node, metric) {
  const value = node.health?.[TELEMETRY_FIELDS[metric]];
  return value != null && value !== "" && Number.isFinite(Number(value)) ? Number(value) : null;
}

function normalizedText(value, locale) {
  return String(value || "")
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLocaleLowerCase(locale);
}

export function filterNodeList(nodes, {
  query = "",
  includeInactive = false,
  isActive = () => true,
  region = "all",
  role = "all",
  data = "all",
  watchedKeys = null,
  batteryStatus = "all",
  rangeValue = () => null,
  min = null,
  max = null,
  locale = "cs-CZ",
} = {}) {
  const terms = normalizedText(query, locale).trim().split(/\s+/).filter(Boolean);
  return nodes.filter((node) => {
    if (!includeInactive && !isActive(node)) return false;
    if (region !== "all" && regionCodeAt(node.lat, node.lon) !== region) return false;
    if (role !== "all" && (node.role || "unknown") !== role) return false;
    const status = String(node.health?.batteryStatus ?? "").toLowerCase();
    if (batteryStatus !== "all" && (batteryStatus === "unknown" ? BATTERY_STATUS_RANK.has(status) : status !== batteryStatus)) return false;
    if (data === "position" && !validCoords(node.lat, node.lon)) return false;
    if (data === "hardware" && !node.health?.boardName && !node.health?.firmware) return false;
    if (data === "telemetry" && !Object.keys(TELEMETRY_FIELDS).some((metric) => nodeListTelemetry(node, metric) != null)) return false;
    if (data === "watched" && !watchedKeys?.has?.(String(node.public_key || "").toUpperCase())) return false;
    if (min != null || max != null) {
      const value = rangeValue(node);
      if (!Number.isFinite(value) || (min != null && value < min) || (max != null && value > max)) return false;
    }
    if (!terms.length) return true;

    const publicKey = normalizedText(node.public_key, locale);
    const textFields = [
      node.name,
      node.role,
      node.health?.boardName,
      node.health?.firmware,
    ].map((value) => normalizedText(value, locale));
    return terms.every((term) => publicKey.startsWith(term) || textFields.some((field) => field.includes(term)));
  });
}

function nodeSortValue(node, sortBy, activityAt) {
  switch (sortBy) {
    case "id":
      return node.public_key || "";
    case "role":
      return node.role || "unknown";
    case "hardware":
      return [node.health?.boardName, node.health?.firmware].filter(Boolean).join(" ");
    case "position":
      return validCoords(node.lat, node.lon) ? node.lat : null;
    case "relay":
      return node.relay_count_24h;
    case "battery":
    case "temperature":
    case "humidity":
    case "current":
      return nodeListTelemetry(node, sortBy);
    case "batteryStatus":
      return BATTERY_STATUS_RANK.get(String(node.health?.batteryStatus ?? "").toLowerCase());
    case "activity":
      return activityAt(node);
    case "name":
    default:
      return node.name || node.public_key || "";
  }
}

export function sortNodeList(nodes, {
  sortBy = "activity",
  direction = "desc",
  activityAt = () => 0,
  locale = "cs-CZ",
} = {}) {
  const multiplier = direction === "asc" ? 1 : -1;
  return [...nodes].sort((left, right) => {
    const a = nodeSortValue(left, sortBy, activityAt);
    const b = nodeSortValue(right, sortBy, activityAt);
    const aMissing = a == null || a === "";
    const bMissing = b == null || b === "";
    if (aMissing !== bMissing) return aMissing ? 1 : -1;

    let result = 0;
    if (!aMissing && !bMissing && typeof a === "number" && typeof b === "number") {
      result = a - b;
    } else if (!aMissing && !bMissing) {
      result = String(a).localeCompare(String(b), locale, { numeric: true, sensitivity: "base" });
    }
    if (result) return result * multiplier;
    return String(left.public_key || "").localeCompare(String(right.public_key || ""));
  });
}
