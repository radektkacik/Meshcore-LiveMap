import { openSqliteStore } from "./sqlite-store.mjs";
import {
  ATTENTION_FIRMWARE_TTL_MS,
  ATTENTION_INACTIVITY_MS,
  analyzeNodeAttention,
  normalizeNodeKey,
} from "./src/node-attention.js";

const DEFAULT_REPEAT_MS = 6 * 60 * 60 * 1000;
const TELEGRAM_MESSAGE_LIMIT = 3800;
const SEVERITY_EMOJI = {
  critical: "🔴",
  warning: "🟠",
  info: "ℹ️",
};

function finiteTimestamp(value) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : null;
}

function cleanText(value, maxLength = 100) {
  return String(value || "")
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLength);
}

function mapStoreRow(row) {
  return {
    nodeKey: row.node_key,
    addedAt: Number(row.added_at) || 0,
    firmware: row.firmware || "",
    firmwareFrom: row.firmware_from || "",
    firmwareAt: finiteTimestamp(row.firmware_at),
    alertSignature: row.alert_signature || "",
    alertSince: finiteTimestamp(row.alert_since),
    notifiedAt: finiteTimestamp(row.notified_at),
    alertSeverity: row.alert_severity || "",
    reasonsJson: row.reasons_json || "",
  };
}

export function createWatchAlertStore(dbPath) {
  const db = openSqliteStore(dbPath);
  db.exec(`
    CREATE TABLE IF NOT EXISTS watched_nodes (
      node_key TEXT PRIMARY KEY,
      added_at INTEGER NOT NULL,
      firmware TEXT,
      firmware_from TEXT,
      firmware_at INTEGER,
      alert_signature TEXT NOT NULL DEFAULT '',
      alert_since INTEGER,
      notified_at INTEGER,
      alert_severity TEXT,
      reasons_json TEXT
    );
    CREATE TABLE IF NOT EXISTS watch_alerts_meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `);

  const selectAll = db.prepare("SELECT * FROM watched_nodes ORDER BY added_at, node_key");
  const countStmt = db.prepare("SELECT COUNT(*) AS total FROM watched_nodes");
  const insertOne = db.prepare("INSERT INTO watched_nodes (node_key, added_at) VALUES (?, ?) ON CONFLICT(node_key) DO NOTHING");
  const deleteOne = db.prepare("DELETE FROM watched_nodes WHERE node_key = ?");
  const selectInitialized = db.prepare("SELECT value FROM watch_alerts_meta WHERE key = 'initialized'");
  const markInitialized = db.prepare(`
    INSERT INTO watch_alerts_meta (key, value) VALUES ('initialized', '1')
    ON CONFLICT(key) DO UPDATE SET value = excluded.value
  `);
  const updateStateStmt = db.prepare(`
    UPDATE watched_nodes SET
      firmware = @firmware,
      firmware_from = @firmwareFrom,
      firmware_at = @firmwareAt,
      alert_signature = @alertSignature,
      alert_since = @alertSince,
      notified_at = @notifiedAt,
      alert_severity = @alertSeverity,
      reasons_json = @reasonsJson
    WHERE node_key = @nodeKey
  `);

  const replaceTx = db.transaction((keys, now) => {
    const keep = new Set(keys);
    for (const row of selectAll.all()) {
      if (!keep.has(row.node_key)) deleteOne.run(row.node_key);
    }
    for (const key of keys) insertOne.run(key, now);
    markInitialized.run();
  });
  const saveStatesTx = db.transaction((entries) => {
    for (const entry of entries) updateStateStmt.run({
      alertSeverity: null,
      alertSignature: "",
      alertSince: null,
      firmware: null,
      firmwareAt: null,
      firmwareFrom: null,
      notifiedAt: null,
      reasonsJson: null,
      ...entry,
    });
  });

  function list() {
    return selectAll.all().map((row) => row.node_key);
  }

  function states() {
    return new Map(selectAll.all().map((row) => [row.node_key, mapStoreRow(row)]));
  }

  function replace(rawKeys, now = Date.now()) {
    const keys = [];
    const seen = new Set();
    for (const raw of rawKeys || []) {
      const key = normalizeNodeKey(raw);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      keys.push(key);
    }
    keys.sort();
    replaceTx(keys, now);
    return keys;
  }

  return {
    close: () => db.close(),
    count: () => Number(countStmt.get()?.total) || 0,
    initialized: () => Boolean(selectInitialized.get()),
    list,
    replace,
    saveStates: (entries) => saveStatesTx([...entries]),
    states,
  };
}

function formatVoltage(value) {
  const mv = Number(value);
  if (!Number.isFinite(mv)) return "";
  return ` (${(mv / 1000).toFixed(2).replace(".", ",")} V)`;
}

export function formatAttentionReason(reason) {
  switch (reason?.code) {
    case "battery_critical":
      return `Kritická baterie${formatVoltage(reason.battery)}`;
    case "battery_warn":
      return `Nízká baterie${formatVoltage(reason.battery)}`;
    case "telemetry_stale":
      return "Stará telemetrie";
    case "power_loss":
      return reason.reason === "low_voltage"
        ? "Vypnutí kvůli nízkému napětí"
        : "Pokles napájení (brownout)";
    case "unexpected_restart":
      return reason.reason === "crash" ? "Restart po pádu" : "Restart watchdogem";
    case "activity_drop":
      return `Pokles aktivity: ${Math.round((Number(reason.current) || 0) * 100)} % z ${Math.round((Number(reason.baseline) || 0) * 100)} % (7 dní)`;
    case "inactivity": {
      const hours = Math.max(1, Math.round((Number(reason.ageMs) || 0) / 3_600_000));
      return `Dlouho bez aktivity (${hours} h)`;
    }
    case "firmware_changed":
      return `Změna firmware: ${cleanText(reason.from, 60)} → ${cleanText(reason.to, 60)}`;
    default:
      return "Vyžaduje pozornost";
  }
}

export function attentionSignature(reasons) {
  return (reasons || []).map((reason) => {
    if (reason.code === "power_loss" || reason.code === "unexpected_restart") {
      return `${reason.severity}:${reason.code}:${reason.reason || ""}`;
    }
    if (reason.code === "firmware_changed") {
      return `${reason.severity}:${reason.code}:${reason.from || ""}>${reason.to || ""}`;
    }
    return `${reason.severity}:${reason.code}`;
  }).sort().join("|");
}

function nodeLabel(node, key) {
  const name = cleanText(node?.name, 80);
  const shortKey = key.slice(0, 8);
  return name ? `${name} [${shortKey}]` : shortKey;
}

function appendChunked(messages, title, blocks) {
  if (!blocks.length) return;
  let chunk = title;
  for (const block of blocks) {
    const suffix = `\n\n${block}`;
    if (chunk.length > title.length && chunk.length + suffix.length > TELEGRAM_MESSAGE_LIMIT) {
      messages.push(chunk);
      chunk = `${title} (pokračování)${suffix}`;
    } else {
      chunk += suffix;
    }
  }
  messages.push(chunk);
}

export function buildWatchAlertMessages({ alerts = [], recoveries = [] } = {}) {
  const messages = [];
  if (alerts.length) {
    const blocks = alerts.map(({ node, key, severity, reasons, repeat }) => {
      const title = `${SEVERITY_EMOJI[severity] || "•"} ${nodeLabel(node, key)}${repeat ? " (připomenutí)" : ""}`;
      const details = (reasons || []).map((reason) => `• ${formatAttentionReason(reason)}`).join("\n");
      return details ? `${title}\n${details}` : title;
    });
    appendChunked(
      messages,
      alerts.length === 1 ? "🔔 Hlídaný nod vyžaduje pozornost" : "🔔 Hlídané nody vyžadují pozornost",
      blocks,
    );
  }
  if (recoveries.length) {
    const blocks = recoveries.map(({ node, key }) => `• ${nodeLabel(node, key)}`);
    appendChunked(
      messages,
      recoveries.length === 1 ? "✅ Hlídaný nod je opět v pořádku" : "✅ Hlídané nody jsou opět v pořádku",
      blocks,
    );
  }
  return messages;
}

function updateFirmwareState(node, stored, now, firmwareTtlMs) {
  const currentFirmware = cleanText(node?.health?.firmware, 80);
  let firmware = stored?.firmware || "";
  let firmwareFrom = stored?.firmwareFrom || "";
  let firmwareAt = finiteTimestamp(stored?.firmwareAt);

  if (firmwareAt != null && now - firmwareAt > firmwareTtlMs) {
    firmwareFrom = "";
    firmwareAt = null;
  }
  if (currentFirmware) {
    if (!firmware) {
      firmware = currentFirmware;
    } else if (firmware !== currentFirmware) {
      firmwareFrom = firmware;
      firmwareAt = now;
      firmware = currentFirmware;
    }
  }

  let firmwareChange = null;
  if (firmware && firmwareFrom && firmwareAt != null && now - firmwareAt <= firmwareTtlMs) {
    firmwareChange = { from: firmwareFrom, to: firmware, at: firmwareAt };
  }
  return { firmware, firmwareFrom, firmwareAt, firmwareChange };
}

export function createWatchedNodeAlerts({
  store,
  getNodes,
  notify,
  enabled = true,
  intervalMs = 5 * 60 * 1000,
  repeatMs = DEFAULT_REPEAT_MS,
  inactivityMs = ATTENTION_INACTIVITY_MS,
  firmwareTtlMs = ATTENTION_FIRMWARE_TTL_MS,
  now = () => Date.now(),
  logger = console,
} = {}) {
  let running = null;
  let interval = null;
  let initialTimer = null;

  async function runCheck() {
    if (!store?.list || !getNodes) return { skipped: true };
    const keys = store.list();
    if (!keys.length) return { checked: 0, alerts: 0, recoveries: 0 };
    const nodes = await getNodes();
    if (!Array.isArray(nodes)) return { checked: keys.length, alerts: 0, recoveries: 0 };
    const nodeByKey = new Map();
    for (const node of nodes) {
      const key = normalizeNodeKey(node?.public_key);
      if (key) nodeByKey.set(key, node);
    }

    const nowMs = now();
    const states = store.states();
    const updates = [];
    const alerts = [];
    const recoveries = [];

    for (const key of keys) {
      const node = nodeByKey.get(key);
      if (!node) continue;
      const stored = states.get(key) || {};
      const firmwareState = updateFirmwareState(node, stored, nowMs, firmwareTtlMs);
      const analysis = analyzeNodeAttention(node, {
        now: nowMs,
        firmwareChange: firmwareState.firmwareChange,
        inactivityMs,
        firmwareTtlMs,
      });
      const signature = attentionSignature(analysis.reasons);
      const previousSignature = stored.alertSignature || "";
      const notifiedAt = finiteTimestamp(stored.notifiedAt);

      let alertSignature = previousSignature;
      let alertSince = finiteTimestamp(stored.alertSince);
      let nextNotifiedAt = notifiedAt;
      let alertSeverity = stored.alertSeverity || "";
      let reasonsJson = stored.reasonsJson || "";

      if (signature) {
        const changed = signature !== previousSignature;
        const repeatDue = !changed
          && notifiedAt != null
          && nowMs - notifiedAt >= repeatMs;
        if (changed || notifiedAt == null || repeatDue) {
          alerts.push({
            key,
            node,
            severity: analysis.severity,
            reasons: analysis.reasons,
            repeat: !changed && notifiedAt != null,
          });
          alertSignature = signature;
          alertSince = changed ? nowMs : (alertSince || nowMs);
          nextNotifiedAt = nowMs;
          alertSeverity = analysis.severity;
          reasonsJson = JSON.stringify(analysis.reasons);
        }
      } else if (previousSignature) {
        recoveries.push({ key, node });
        alertSignature = "";
        alertSince = null;
        nextNotifiedAt = null;
        alertSeverity = "";
        reasonsJson = "";
      }

      const next = {
        nodeKey: key,
        firmware: firmwareState.firmware,
        firmwareFrom: firmwareState.firmwareFrom,
        firmwareAt: firmwareState.firmwareAt,
        alertSignature,
        alertSince,
        notifiedAt: nextNotifiedAt,
        alertSeverity,
        reasonsJson,
      };
      updates.push(next);
    }

    const messages = buildWatchAlertMessages({ alerts, recoveries });
    let sent = 0;
    let failed = 0;
    for (const message of messages) {
      try {
        const result = await notify?.(message);
        if (result === false) failed += 1;
        else sent += 1;
      } catch (error) {
        failed += 1;
        logger?.error?.(`Watched node alert failed: ${error.message}`);
      }
    }
    if (!failed && updates.length) store.saveStates(updates);
    return failed
      ? { checked: keys.length, alerts: alerts.length, failed, recoveries: recoveries.length, sent }
      : { checked: keys.length, alerts: alerts.length, recoveries: recoveries.length, sent };
  }

  function check() {
    if (!enabled) return Promise.resolve({ skipped: true });
    if (running) return running;
    running = runCheck().catch((error) => {
      logger?.error?.(`Watched node alerts failed: ${error.message}`);
      return { error: error.message };
    }).finally(() => {
      running = null;
    });
    return running;
  }

  function start() {
    if (!enabled || interval) return;
    initialTimer = setTimeout(() => { void check(); }, Math.min(10_000, intervalMs));
    initialTimer.unref?.();
    interval = setInterval(() => { void check(); }, intervalMs);
    interval.unref?.();
  }

  function stop() {
    if (initialTimer) clearTimeout(initialTimer);
    if (interval) clearInterval(interval);
    initialTimer = null;
    interval = null;
  }

  return { check, start, stop };
}
