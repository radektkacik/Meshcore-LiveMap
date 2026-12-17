import { isNodeActive } from "./node-model.js";

const NODE_ROLES = ["repeater", "companion", "room", "sensor", "unknown"];

const PACKET_TYPE_LABELS = {
  0: "REQ",
  1: "RESPONSE",
  2: "DIRECT",
  3: "ACK",
  4: "ADVERT",
  5: "CHANNEL",
  6: "DATA",
  7: "ANON REQ",
  8: "PATH",
  9: "TRACE",
  10: "MULTIPART",
  11: "CONTROL",
};

export function packetTypeLabel(type) {
  if (type == null || type === "") return "—";
  const value = Number(type);
  if (!Number.isFinite(value)) return "—";
  return PACKET_TYPE_LABELS[value] || `TYPE ${value}`;
}

export function summarizeNodes(nodes, now = Date.now(), activeMs = 12 * 60 * 60 * 1000) {
  const roles = Object.fromEntries(NODE_ROLES.map((role) => [role, 0]));
  const activeRoles = Object.fromEntries(NODE_ROLES.map((role) => [role, 0]));
  let total = 0;
  let active = 0;
  for (const node of nodes || []) {
    const role = NODE_ROLES.includes(node?.role) ? node.role : "unknown";
    total += 1;
    roles[role] += 1;
    if (isNodeActive(node || {}, now, activeMs)) {
      active += 1;
      activeRoles[role] += 1;
    }
  }
  return { total, active, roles, activeRoles };
}

export function summarizeObservers(observers, health) {
  const counts = { total: 0, online: 0, stale: 0, offline: 0 };
  for (const observer of observers || []) {
    counts.total += 1;
    const state = health(observer);
    if (state === "online") counts.online += 1;
    else if (state === "stale") counts.stale += 1;
    else counts.offline += 1;
  }
  return counts;
}
