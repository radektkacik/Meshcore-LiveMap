import { nodeLastActivity } from "./node-model.js";

export const WATCHED_NODES_KEY = "meshcoreWatchedNodes";
export const FIRMWARE_BASELINE_KEY = "meshcoreNodeFirmwareBaseline";
export const FIRMWARE_CHANGES_KEY = "meshcoreNodeFirmwareChanges";

export const ATTENTION_INACTIVITY_MS = 72 * 60 * 60 * 1000;
export const ATTENTION_FIRMWARE_TTL_MS = 14 * 24 * 60 * 60 * 1000;
export const ACTIVITY_DROP_MIN_BASELINE = 0.08;
export const ACTIVITY_DROP_RATIO = 0.5;

const SEVERITY_RANK = { ok: 0, info: 1, warning: 2, critical: 3 };

export function normalizeNodeKey(value) {
  const key = String(value || "").trim().toUpperCase();
  return /^[0-9A-F]{64}$/.test(key) ? key : null;
}

function finiteNumber(value) {
  if (value == null || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function parseJsonObject(raw) {
  if (!raw) return {};
  try {
    const parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

export function parseWatchedNodes(raw) {
  const parsed = raw instanceof Set ? [...raw] : Array.isArray(raw) ? raw : (() => {
    if (typeof raw !== "string" || !raw.trim()) return [];
    try {
      const value = JSON.parse(raw);
      return Array.isArray(value) ? value : raw.split(",");
    } catch {
      return raw.split(",");
    }
  })();
  const watched = new Set();
  for (const value of parsed) {
    const key = normalizeNodeKey(value);
    if (key) watched.add(key);
  }
  return watched;
}

export function serializeWatchedNodes(watched) {
  const keys = [...parseWatchedNodes(watched)].sort();
  return JSON.stringify(keys);
}

export function parseFirmwareBaseline(raw) {
  const baseline = new Map();
  for (const [key, value] of Object.entries(parseJsonObject(raw))) {
    const normalized = normalizeNodeKey(key);
    const firmware = String(value || "").trim();
    if (normalized && firmware) baseline.set(normalized, firmware);
  }
  return baseline;
}

export function serializeFirmwareBaseline(baseline) {
  const output = {};
  for (const key of [...(baseline?.keys?.() || [])].sort()) {
    const firmware = String(baseline.get(key) || "").trim();
    if (firmware) output[key] = firmware;
  }
  return JSON.stringify(output);
}

export function parseFirmwareChanges(raw) {
  const changes = new Map();
  for (const [key, value] of Object.entries(parseJsonObject(raw))) {
    const normalized = normalizeNodeKey(key);
    const from = String(value?.from || "").trim();
    const to = String(value?.to || "").trim();
    const at = Number(value?.at);
    if (normalized && from && to && Number.isFinite(at)) {
      changes.set(normalized, { from, to, at });
    }
  }
  return changes;
}

export function serializeFirmwareChanges(changes) {
  const output = {};
  for (const key of [...(changes?.keys?.() || [])].sort()) {
    const entry = changes.get(key);
    if (!entry?.from || !entry?.to || !Number.isFinite(Number(entry.at))) continue;
    output[key] = { from: String(entry.from), to: String(entry.to), at: Number(entry.at) };
  }
  return JSON.stringify(output);
}

export function attentionReasonSignature(keyValue, reason) {
  const key = normalizeNodeKey(keyValue) || String(keyValue || "").trim().toUpperCase();
  const parts = [key, String(reason?.code || ""), String(reason?.severity || "")];
  if (reason?.code === "power_loss" || reason?.code === "unexpected_restart") {
    parts.push(String(reason.reason || ""));
  } else if (reason?.code === "firmware_changed") {
    parts.push(String(reason.from || ""), String(reason.to || ""), Number(reason.at) || 0);
  } else if (reason?.code === "inactivity") {
    parts.push(Number(reason.lastActivity) || 0);
  }
  return JSON.stringify(parts);
}

export function parseAttentionAcknowledgements(raw) {
  const acknowledged = new Set();
  if (!raw) return acknowledged;
  try {
    const parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
    if (!Array.isArray(parsed)) return acknowledged;
    for (const value of parsed) {
      if (typeof value === "string" && value) acknowledged.add(value);
    }
  } catch {
    // Ignore damaged stored acknowledgements.
  }
  return acknowledged;
}

export function serializeAttentionAcknowledgements(values) {
  const set = values instanceof Set ? values : Array.isArray(values) ? new Set(values) : new Set();
  return JSON.stringify([...set].filter(value => typeof value === "string" && value).sort());
}

export function recordFirmwareChanges(nodes, baseline = new Map(), changes = new Map(), now = Date.now(), ttlMs = ATTENTION_FIRMWARE_TTL_MS) {
  const nextBaseline = new Map(baseline || []);
  const nextChanges = new Map();
  let baselineChanged = false;
  let changesChanged = false;

  for (const [key, entry] of changes || []) {
    if (entry && Number.isFinite(Number(entry.at)) && now - Number(entry.at) <= ttlMs) {
      nextChanges.set(key, entry);
    } else {
      changesChanged = true;
    }
  }
  if (nextChanges.size !== (changes?.size || 0)) changesChanged = true;

  for (const node of nodes || []) {
    const key = normalizeNodeKey(node?.public_key);
    if (!key) continue;
    const firmware = String(node?.health?.firmware || "").trim();
    if (!firmware) continue;
    const previous = nextBaseline.get(key);
    if (previous === firmware) continue;
    if (previous) {
      nextChanges.set(key, { from: previous, to: firmware, at: now });
      changesChanged = true;
    }
    nextBaseline.set(key, firmware);
    baselineChanged = true;
  }

  return { baseline: nextBaseline, changes: nextChanges, baselineChanged, changesChanged };
}

export function analyzeNodeAttention(node, {
  now = Date.now(),
  firmwareChange = null,
  inactivityMs = ATTENTION_INACTIVITY_MS,
  firmwareTtlMs = ATTENTION_FIRMWARE_TTL_MS,
  activityAt = nodeLastActivity,
} = {}) {
  const reasons = [];
  const health = node?.health && typeof node.health === "object" ? node.health : null;
  const battery = finiteNumber(health?.batteryMv);
  const status = String(health?.batteryStatus || "").toLowerCase();

  if (status === "critical") {
    reasons.push({ code: "battery_critical", severity: "critical", battery });
  } else if (status === "warn") {
    reasons.push({ code: "battery_warn", severity: "warning", battery });
  }

  if (health && (health.stale === true || status === "stale")) {
    reasons.push({
      code: "telemetry_stale",
      severity: "warning",
      observedAt: health.sampleAt || health.observedAt || null,
    });
  }

  const resetReason = String(health?.resetReason || "").toLowerCase();
  const shutdownReason = String(health?.shutdownReason || "").toLowerCase();
  if (resetReason === "brownout" || shutdownReason === "low_voltage") {
    reasons.push({
      code: "power_loss",
      severity: "critical",
      reason: resetReason === "brownout" ? "brownout" : "low_voltage",
    });
  } else if (resetReason === "watchdog" || resetReason === "crash") {
    reasons.push({ code: "unexpected_restart", severity: "warning", reason: resetReason });
  }

  const baselineScore = finiteNumber(node?.long_term_usefulness_score);
  const currentScore = finiteNumber(node?.usefulness_score);
  if (baselineScore != null && currentScore != null
    && baselineScore >= ACTIVITY_DROP_MIN_BASELINE
    && currentScore < baselineScore * ACTIVITY_DROP_RATIO
    && baselineScore - currentScore >= 0.04) {
    reasons.push({
      code: "activity_drop",
      severity: "warning",
      current: currentScore,
      baseline: baselineScore,
    });
  }

  const lastActivity = Number(activityAt(node || {})) || 0;
  if (lastActivity > 0 && Number.isFinite(now) && now - lastActivity >= inactivityMs) {
    reasons.push({
      code: "inactivity",
      severity: "info",
      lastActivity,
      ageMs: now - lastActivity,
    });
  }

  if (firmwareChange?.from && firmwareChange?.to
    && Number.isFinite(Number(firmwareChange.at))
    && now - Number(firmwareChange.at) <= firmwareTtlMs) {
    reasons.push({
      code: "firmware_changed",
      severity: "info",
      from: firmwareChange.from,
      to: firmwareChange.to,
      at: Number(firmwareChange.at),
    });
  }

  const severity = reasons.reduce(
    (best, reason) => SEVERITY_RANK[reason.severity] > SEVERITY_RANK[best] ? reason.severity : best,
    "ok",
  );
  return {
    severity,
    reasons,
    lastActivity,
    baselineScore,
    currentScore,
  };
}

export function buildAttentionOverview(nodes, {
  now = Date.now(),
  watched = new Set(),
  firmwareChanges = new Map(),
  inactivityMs = ATTENTION_INACTIVITY_MS,
  firmwareTtlMs = ATTENTION_FIRMWARE_TTL_MS,
  activityAt = nodeLastActivity,
} = {}) {
  const watchedEntries = [];
  const attentionEntries = [];
  const flaggedKeys = new Set();
  const counts = { flagged: 0, critical: 0, warning: 0, info: 0, watched: 0 };

  for (const node of nodes || []) {
    const key = normalizeNodeKey(node?.public_key);
    if (!key) continue;
    const isWatched = Boolean(watched?.has?.(key));
    const analysis = analyzeNodeAttention(node, {
      now,
      firmwareChange: firmwareChanges?.get?.(key) || null,
      inactivityMs,
      firmwareTtlMs,
      activityAt,
    });
    const entry = { key, node, watched: isWatched, ...analysis };
    if (isWatched) watchedEntries.push(entry);
    else if (entry.reasons.length) attentionEntries.push(entry);
    if (entry.reasons.length) {
      flaggedKeys.add(key);
      counts[entry.severity] += 1;
    }
  }

  const sortEntries = (left, right) => (
    SEVERITY_RANK[right.severity] - SEVERITY_RANK[left.severity]
    || Number(right.lastActivity || 0) - Number(left.lastActivity || 0)
    || String(left.node?.name || "").localeCompare(String(right.node?.name || ""))
    || left.key.localeCompare(right.key)
  );
  watchedEntries.sort(sortEntries);
  attentionEntries.sort(sortEntries);
  counts.flagged = flaggedKeys.size;
  counts.watched = watchedEntries.length;

  return { watchedEntries, attentionEntries, flaggedCount: counts.flagged, counts };
}
