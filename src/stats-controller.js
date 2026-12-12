import { escapeHtml } from "../html.mjs";
import { formatDateTime, formatDecimal, formatNumber, formatPercent, roleLabel, t } from "./i18n.js";
import { rankNodesByMetric, resolveStatsField } from "./node-model.js";

const STATS_ROLES = new Set(["repeater", "room", "sensor"]);
const CHANGE_METRIC = "usefulness-change";
const CHANGE_METRIC_SEEN_KEY = "meshcore.usefulnessChangeSeen";

export function createStatsController({
  elements,
  getJson,
  loadObservers,
  loadStats,
  observerHealth,
  onRevealNode,
  state,
}) {
  const count = 50;
  let metric = "usefulness";
  let networkStats = null;
  let windowValue = "24h";
  const usefulnessByPeriod = new Map();
  const threeDayOption = elements.statsWindow.querySelector('option[value="3d"]');
  const statsToggleLabel = elements.statsToggle.querySelector("#stats-toggle-label");
  const usefulnessChangeDots = [
    elements.statsToggle.querySelector("#stats-toggle-new-dot"),
    elements.statsMetric.labels[0].querySelector("#usefulness-change-new-dot"),
  ];

  function formatValue(field, value) {
    return field.endsWith("_score") ? formatPercent(value) : formatNumber(value);
  }

  function renderNetworkSummary() {
    if (!networkStats) {
      elements.networkSummary.replaceChildren();
      return;
    }
    const online = state.observers.filter((observer) => observerHealth(observer) === "online").length;
    const stale = state.observers.filter((observer) => observerHealth(observer) === "stale").length;
    const offline = state.observers.length - online - stale;
    const counts = networkStats.counts || {};
    elements.networkSummary.innerHTML = `
      <div class="network-grid">
        <div><span>${t("network.nodes")}</span><strong>${formatNumber(Number(networkStats.totalNodes || 0))}</strong></div>
        <div><span>${t("network.observers")}</span><strong>${formatNumber(state.observers.length)}</strong></div>
        <div><span>${t("network.packetsHour")}</span><strong>${formatNumber(Number(networkStats.packetsLastHour || 0))}</strong></div>
        <div><span>${t("network.packets24h")}</span><strong>${formatNumber(Number(networkStats.packetsLast24h || 0))}</strong></div>
      </div>
      <div class="network-observer-line">
        <span class="online"><b>${online}</b> ${t("network.online")}</span>
        <span class="stale"><b>${stale}</b> ${t("network.stale")}</span>
        <span class="offline"><b>${offline}</b> ${t("network.offline")}</span>
        <span>${t("network.roles", {
          repeaters: formatNumber(Number(counts.repeaters || 0)),
          rooms: formatNumber(Number(counts.rooms || 0)),
          companions: formatNumber(Number(counts.companions || 0)),
        })}</span>
      </div>
    `;
  }

  function renderStats() {
    if (elements.statsPanel.hidden) return;
    if (metric === CHANGE_METRIC) {
      renderUsefulnessChanges();
      return;
    }
    const field = resolveStatsField(metric, windowValue);
    if (!field) {
      const empty = document.createElement("li");
      empty.className = "stats-empty";
      empty.textContent = t("stats.emptyCombination");
      elements.statsList.replaceChildren(empty);
      return;
    }
    const ranked = rankNodesByMetric([...state.nodeByKey.values()], field, count, STATS_ROLES);
    if (!ranked.length) {
      const empty = document.createElement("li");
      empty.className = "stats-empty";
      empty.textContent = t("stats.emptyMetric");
      elements.statsList.replaceChildren(empty);
      return;
    }
    elements.statsList.replaceChildren(...ranked.map(({ node, value }, index) => {
      const hashSize = Math.max(Number(node.multi_byte_max_hash_size) || 0, Number(node.hash_size) || 0);
      const prefix = node.public_key && hashSize ? node.public_key.slice(0, hashSize * 2).toUpperCase() : "";
      const meta = [roleLabel(node.role), prefix].filter(Boolean).join(" · ");
      return statsRow(node, index, meta, formatValue(field, value));
    }));
  }

  function statsRow(node, index, meta, value, title = "") {
    const item = document.createElement("li");
    const button = document.createElement("button");
    button.type = "button";
    button.className = "stats-row";
    if (title) button.title = title;
    button.innerHTML = `
      <span class="stats-rank">${index + 1}</span>
      <span class="stats-name">${escapeHtml(node.name || t("common.unknownNode"))}</span>
      <span class="stats-meta">${escapeHtml(meta)}</span>
      <span class="stats-value">${escapeHtml(value)}</span>
    `;
    button.addEventListener("click", () => onRevealNode(node));
    item.appendChild(button);
    return item;
  }

  function statsMessage(text, className = "stats-empty") {
    const item = document.createElement("li");
    item.className = className;
    item.textContent = text;
    return item;
  }

  function renderUsefulnessChanges() {
    const entry = usefulnessByPeriod.get(elements.statsWindow.value);
    if (!entry?.data) {
      elements.statsList.replaceChildren(statsMessage(t(entry?.failed ? "stats.changesFailed" : "stats.changesLoading")));
      return;
    }
    const { compared, capturedAt, rising, falling } = entry.data;
    const items = [statsMessage(t("stats.changesNote", { count: formatNumber(compared), date: formatDateTime(capturedAt) }))];
    for (const [title, rows] of [["stats.changesRising", rising], ["stats.changesFalling", falling]]) {
      items.push(statsMessage(t(title), "stats-change-heading"));
      if (!rows.length) items.push(statsMessage(t(compared ? "stats.changesNone" : "stats.changesNoSamples")));
      for (const [index, row] of rows.entries()) {
        const node = state.nodeByKey.get(row.key.toUpperCase()) || { public_key: row.key, name: row.name };
        const before = `${formatDecimal(row.previous * 100)} %`;
        const after = `${formatDecimal(row.current * 100)} %`;
        const value = t("stats.changesPoints", { value: `${row.change > 0 ? "+" : "−"}${formatDecimal(Math.abs(row.change))}` });
        const detail = `${before} (${formatDateTime(row.previousAt)}) → ${after} (${formatDateTime(row.currentAt)})`;
        items.push(statsRow(node, index, `${before} → ${after}`, value, detail));
      }
    }
    elements.statsList.replaceChildren(...items);
  }

  async function loadUsefulnessChanges() {
    const period = elements.statsWindow.value;
    const entry = usefulnessByPeriod.get(period) || {};
    if (entry.loading || Date.now() - (entry.loadedAt || 0) < 5 * 60_000) return;
    entry.loading = true;
    entry.failed = false;
    usefulnessByPeriod.set(period, entry);
    renderStats();
    try {
      entry.data = await getJson(`/api/usefulness-changes?period=${encodeURIComponent(period)}`);
      entry.loadedAt = Date.now();
    } catch {
      entry.failed = true;
    } finally {
      entry.loading = false;
      renderStats();
    }
  }

  async function loadVisitStats() {
    try {
      const data = await getJson("/api/visit-stats?days=7");
      const rows = [
        [t("stats.today"), t("stats.visitsToday", {
          visits: formatNumber(Number(data.today.visits)),
          unique: formatNumber(Number(data.today.uniqueVisitors)),
          peak: formatNumber(Number(data.today.peakViewers)),
        })],
        [t("stats.total"), t("stats.visitsTotal", {
          visits: formatNumber(Number(data.totals.visits)),
          peak: formatNumber(Number(data.totals.peakViewers)),
        })],
      ];
      elements.statsVisits.replaceChildren(...rows.map(([label, value]) => {
        const row = document.createElement("div");
        row.className = "stats-visits-row";
        const key = document.createElement("span");
        key.textContent = label;
        const val = document.createElement("b");
        val.textContent = value;
        row.append(key, val);
        return row;
      }));
      elements.statsVisits.hidden = false;
    } catch (error) {
      console.error("Statistiky návštěv se nepodařilo načíst", error);
      elements.statsVisits.hidden = true;
    }
  }

  function bind() {
    let changeSeen = localStorage.getItem(CHANGE_METRIC_SEEN_KEY) === "1";
    for (const dot of usefulnessChangeDots) dot.hidden = changeSeen;
    elements.statsToggle.addEventListener("click", () => {
      const show = elements.statsPanel.hidden;
      elements.statsPanel.hidden = !show;
      statsToggleLabel.textContent = show ? t("stats.hide") : t("stats.show");
      elements.statsToggle.setAttribute("aria-pressed", String(show));
      if (show) {
        renderNetworkSummary();
        renderStats();
        if (metric === CHANGE_METRIC) void loadUsefulnessChanges();
        void loadStats();
        void loadObservers().then(() => renderNetworkSummary());
        void loadVisitStats();
      }
    });

    elements.statsClose.addEventListener("click", () => {
      elements.statsPanel.hidden = true;
      statsToggleLabel.textContent = t("stats.show");
      elements.statsToggle.setAttribute("aria-pressed", "false");
    });

    elements.statsMetric.addEventListener("change", () => {
      metric = elements.statsMetric.value;
      const showChanges = metric === CHANGE_METRIC;
      if (!showChanges) elements.statsWindow.value = windowValue;
      threeDayOption.hidden = !showChanges;
      threeDayOption.disabled = !showChanges;
      renderStats();
      if (showChanges) {
        if (!changeSeen) {
          changeSeen = true;
          for (const dot of usefulnessChangeDots) dot.hidden = true;
          localStorage.setItem(CHANGE_METRIC_SEEN_KEY, "1");
        }
        void loadUsefulnessChanges();
      }
    });

    elements.statsWindow.addEventListener("change", () => {
      if (elements.statsWindow.value !== "3d") windowValue = elements.statsWindow.value;
      renderStats();
      if (metric === CHANGE_METRIC) void loadUsefulnessChanges();
    });

  }

  return {
    bind,
    renderNetworkSummary,
    renderStats,
    setNetworkStats(data) {
      networkStats = data;
      if (!elements.statsPanel.hidden) renderNetworkSummary();
    },
  };
}
