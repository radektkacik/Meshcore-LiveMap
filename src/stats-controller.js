import { escapeHtml } from "../html.mjs";
import { registerFeatureNotice } from "./feature-notices.js";
import { formatDateTime, formatDateTimeShort, formatDecimal, formatNumber, formatPercent, roleLabel, t } from "./i18n.js";
import { packetTypeLabel, summarizeNodes, summarizeObservers } from "./network-overview.js";
import { formatHealthDuration } from "./network-health.js";
import { rankNodesByMetric, resolveStatsField } from "./node-model.js";

const STATS_ROLES = new Set(["repeater", "room", "sensor"]);
const CHANGE_METRIC = "usefulness-change";

export function createStatsController({
  elements,
  getJson,
  loadObservers,
  loadStats,
  observerHealth,
  onRevealNode,
  state,
  now = () => Date.now(),
  nodeActiveMs = 12 * 60 * 60 * 1000,
}) {
  const count = 50;
  let metric = "usefulness";
  let networkStats = null;
  let networkOverview = null;
  let overviewLoading = false;
  let overviewFailed = false;
  let overviewLoadedAt = 0;
  let networkHealth = null;
  let healthLoading = false;
  let healthFailed = false;
  let healthLoadedAt = 0;
  let windowValue = "24h";
  const usefulnessByPeriod = new Map();
  const threeDayOption = elements.statsWindow.querySelector('option[value="3d"]');
  const statsToggleLabel = elements.statsToggle.querySelector("#stats-toggle-label");
  const markChangeSeen = registerFeatureNotice(
    "meshcore.usefulnessChangeSeen",
    elements.statsToggle.querySelector("#stats-toggle-new-dot"),
    elements.statsMetric.labels[0].querySelector("#usefulness-change-new-dot"),
  );

  function formatValue(field, value) {
    return field.endsWith("_score") ? formatPercent(value) : formatNumber(value);
  }

  function renderNetworkSummary() {
    if (!networkStats) {
      elements.networkSummary.replaceChildren();
    } else {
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
    renderNetworkOverview();
  }

  function renderNetworkOverview() {
    if (!elements.networkOverview) return;
    if (!networkOverview) {
      elements.networkOverview.innerHTML = `
        <div class="network-overview-title">${escapeHtml(t("overview.title"))}</div>
        <p class="network-overview-empty">${escapeHtml(t(overviewFailed ? "overview.failed" : "overview.loading"))}</p>
      `;
      return;
    }
    const nodeSummary = summarizeNodes([...state.nodeByKey.values()], now(), nodeActiveMs);
    const observers = summarizeObservers(state.observers, observerHealth);
    const packets = networkOverview.packets || {};
    const byType = Array.isArray(packets.byType) ? packets.byType : [];
    const total = Number(packets.total) || 0;
    const snr = packets.snr || {};
    const hops = packets.hops || {};
    const resources = networkOverview.resources || {};
    const resourceStatus = (entry) => !entry?.present
      ? ["offline", t("overview.resourceOffline")]
      : entry.stale
        ? ["stale", t("overview.resourceStale")]
        : ["online", t("overview.resourceOk")];
    const mqttStatus = resources.mqtt?.connected
      ? ["online", t("overview.resourceOnline")]
      : ["offline", t("overview.resourceOffline")];
    const [nodesClass, nodesLabel] = resourceStatus(resources.nodes);
    const [statsClass, statsLabel] = resourceStatus(resources.stats);
    const avgRange = (entry, digits, unit = "") => {
      if (!entry.samples) return "—";
      return `${t("overview.avgRange", {
        avg: `${formatDecimal(Number(entry.avg), digits)}${unit}`,
        min: `${formatDecimal(Number(entry.min), digits)}${unit}`,
        max: `${formatDecimal(Number(entry.max), digits)}${unit}`,
      })} · ${t("overview.samples", { count: formatNumber(Number(entry.samples)) })}`;
    };
    const typeRows = byType.length
      ? byType.map((entry) => {
        const share = total > 0 ? Math.max(2, Math.round(Number(entry.count) / total * 100)) : 0;
        const label = packetTypeLabel(entry.type);
        return `
          <div class="network-type-row" title="${escapeHtml(`${label} · ${formatNumber(Number(entry.count))}`)}">
            <span>${escapeHtml(label)}</span>
            <i class="network-type-bar"><b style="width:${share}%"></b></i>
            <strong>${formatNumber(Number(entry.count))}</strong>
          </div>
        `;
      }).join("")
      : `<p class="network-overview-empty">${escapeHtml(t("overview.noTypes"))}</p>`;
    elements.networkOverview.innerHTML = `
      <div class="network-overview-title">${escapeHtml(t("overview.title"))}</div>
      <div class="network-overview-grid">
        <div><span>${escapeHtml(t("overview.activeNodes"))}</span><strong>${formatNumber(nodeSummary.active)} / ${formatNumber(nodeSummary.total)}</strong></div>
        <div><span>${escapeHtml(t("overview.activeRepeaters"))}</span><strong>${formatNumber(nodeSummary.activeRoles.repeater)} / ${formatNumber(nodeSummary.roles.repeater)}</strong></div>
        <div><span>${escapeHtml(t("overview.activeObservers"))}</span><strong>${formatNumber(observers.online)} / ${formatNumber(observers.total)}</strong></div>
        <div><span>${escapeHtml(t("overview.packets"))}</span><strong>${formatNumber(total)}</strong></div>
      </div>
      <small class="network-overview-sub">${escapeHtml(t("overview.unique"))}: ${formatNumber(Number(packets.uniqueHashes) || 0)} · ${escapeHtml(t("overview.rolesActive", {
        repeaters: formatNumber(nodeSummary.activeRoles.repeater),
        companions: formatNumber(nodeSummary.activeRoles.companion),
        rooms: formatNumber(nodeSummary.activeRoles.room),
        sensors: formatNumber(nodeSummary.activeRoles.sensor),
      }))}</small>
      <div class="network-size-line">
        <span><b>${escapeHtml(t("overview.snr"))}</b> ${escapeHtml(avgRange(snr, 1, " dB"))}</span>
        <span><b>${escapeHtml(t("overview.hops"))}</b> ${escapeHtml(avgRange(hops, 1))}</span>
      </div>
      <div class="network-overview-section">
        <span class="filter-title">${escapeHtml(t("overview.packetTypes"))}</span>
        <div class="network-type-list">${typeRows}</div>
      </div>
      <div class="network-overview-section">
        <span class="filter-title">${escapeHtml(t("overview.resources"))}</span>
        <div class="network-resources">
          <span class="resource-state ${mqttStatus[0]}"><b>${escapeHtml(t("overview.resourceMqtt"))}</b> ${escapeHtml(mqttStatus[1])}</span>
          <span class="resource-state ${nodesClass}"><b>${escapeHtml(t("overview.resourceNodes"))}</b> ${escapeHtml(nodesLabel)}</span>
          <span class="resource-state ${statsClass}"><b>${escapeHtml(t("overview.resourceStats"))}</b> ${escapeHtml(statsLabel)}</span>
          <span class="resource-state"><b>${escapeHtml(t("overview.resourceArchive"))}</b> ${escapeHtml(resources.storedPackets == null ? "—" : t("overview.resourceStored", { count: formatNumber(Number(resources.storedPackets)) }))}</span>
        </div>
      </div>
    `;
  }

  async function loadNetworkOverview(force = false) {
    if (!elements.networkOverview) return;
    if (overviewLoading || (!force && networkOverview && Date.now() - overviewLoadedAt < 120_000)) return;
    overviewLoading = true;
    overviewFailed = false;
    renderNetworkOverview();
    try {
      networkOverview = await getJson("/api/network-overview?hours=24");
      overviewLoadedAt = Date.now();
    } catch (error) {
      console.error("Přehled sítě se nepodařilo načíst", error);
      overviewFailed = true;
    } finally {
      overviewLoading = false;
      renderNetworkOverview();
    }
  }

  function nodeKeyName(key) {
    const node = state.nodeByKey.get(String(key || "").toUpperCase());
    return node?.name || String(key || "").slice(0, 8).toUpperCase() || "—";
  }

  function renderNetworkHealth() {
    const container = elements.networkHealth;
    if (!container) return;
    if (!networkHealth) {
      container.innerHTML = `
        <div class="network-overview-title">${escapeHtml(t("health.title"))}</div>
        <p class="network-overview-empty">${escapeHtml(t(healthFailed ? "health.failed" : "health.loading"))}</p>
      `;
      return;
    }
    const data = networkHealth;
    const summary = data.summary || {};
    const method = data.method || {};
    const links = Array.isArray(data.links) ? data.links : [];
    const outages = Array.isArray(data.outages) ? data.outages : [];
    const anomalies = Array.isArray(data.anomalies) ? data.anomalies : [];
    const pair = (a, b) => `${nodeKeyName(a)} ↔ ${nodeKeyName(b)}`;
    const percentText = (value) => (
      value == null || !Number.isFinite(Number(value))
        ? "—"
        : `${formatDecimal(Number(value) * 100, 1)} %`
    );
    const continuity = percentText(summary.averageContinuity);
    const linkRows = links.length
      ? links.slice(0, 5).map((link) => `
        <li>
          <span>${escapeHtml(pair(link.a, link.b))}</span>
          <b>${escapeHtml(percentText(link.continuity))}</b>
          <small>${escapeHtml(t("health.linkGaps", {
            count: formatNumber(Number(link.gapCount) || 0),
            duration: formatHealthDuration(link.maxGapMs),
          }))}</small>
        </li>
      `).join("")
      : `<li class="network-health-empty">${escapeHtml(t("health.noLinks"))}</li>`;
    const outageRows = outages.length
      ? outages.slice(0, 4).map((outage) => `
        <li>
          <span>${escapeHtml(pair(outage.a, outage.b))}</span>
          <b>${escapeHtml(formatHealthDuration(outage.durationMs))}</b>
          <small>${escapeHtml(t("health.outageWindow", {
            from: formatDateTimeShort(outage.from),
            to: formatDateTimeShort(outage.to),
          }))}</small>
        </li>
      `).join("")
      : "";
    const anomalyRows = anomalies.length
      ? anomalies.slice(0, 4).map((entry) => {
        const detail = entry.type === "snr_shift"
          ? t("health.snrShift", {
            first: formatDecimal(Number(entry.firstHalfAvgDb), 1),
            second: formatDecimal(Number(entry.secondHalfAvgDb), 1),
            delta: `${Number(entry.deltaDb) > 0 ? "+" : "−"}${formatDecimal(Math.abs(Number(entry.deltaDb)), 1)}`,
          })
          : t("health.activityChange", {
            first: formatNumber(Number(entry.firstHalfObservations) || 0),
            second: formatNumber(Number(entry.secondHalfObservations) || 0),
            percent: `${Number(entry.changePercent) > 0 ? "+" : "−"}${formatDecimal(Math.abs(Number(entry.changePercent)), 0)}`,
          });
        return `<li><span>${escapeHtml(pair(entry.a, entry.b))}</span><small>${escapeHtml(detail)}</small></li>`;
      }).join("")
      : `<li class="network-health-empty">${escapeHtml(t("health.anomaliesNone"))}</li>`;
    container.innerHTML = `
      <div class="network-overview-title">${escapeHtml(t("health.title"))}</div>
      ${data.coveredBuckets < data.bucketCount ? escapeHtml(t("archive.partial")) : ""}
      <div class="network-overview-grid">
        <div><span>${escapeHtml(t("health.averageContinuity"))}</span><strong>${escapeHtml(continuity)}</strong></div>
        <div><span>${escapeHtml(t("health.links"))}</span><strong>${escapeHtml(formatNumber(Number(summary.links) || 0))}</strong></div>
        <div><span>${escapeHtml(t("health.outages"))}</span><strong>${escapeHtml(formatNumber(Number(summary.outages) || 0))}</strong></div>
        <div><span>${escapeHtml(t("health.anomalies"))}</span><strong>${escapeHtml(formatNumber(Number(summary.anomalies) || 0))}</strong></div>
      </div>
      <small class="network-overview-sub">${escapeHtml(t("health.summaryLine", {
        packets: formatNumber(Number(summary.packets) || 0),
        observations: formatNumber(Number(summary.observations) || 0),
        gaps: formatNumber(Number(summary.linksWithGaps) || 0),
        snr: formatNumber(Number(summary.snrChanges) || 0),
        activity: formatNumber(Number(summary.activityChanges) || 0),
      }))}</small>
      <div class="network-health-section">
        <span class="filter-title">${escapeHtml(t("health.unstable"))}</span>
        <ul class="network-health-list">${linkRows}</ul>
      </div>
      ${outageRows ? `<div class="network-health-section">
        <span class="filter-title">${escapeHtml(t("health.outageList"))}</span>
        <ul class="network-health-list">${outageRows}</ul>
      </div>` : ""}
      <div class="network-health-section">
        <span class="filter-title">${escapeHtml(t("health.changeList"))}</span>
        <ul class="network-health-list">${anomalyRows}</ul>
      </div>
      <p class="network-health-method">${escapeHtml(t("health.method", {
        bucket: formatHealthDuration(method.bucketMs || data.bucketMs),
        minObs: formatNumber(Number(method.minObservations) || 5),
        snr: formatDecimal(Number(method.snrDeltaDb) || 6, 0),
        ratio: formatDecimal(Number(method.activityChangeRatio) || 2, 1),
      }))}</p>
    `;
  }

  async function loadNetworkHealth(force = false) {
    if (!elements.networkHealth) return;
    if (healthLoading || (!force && networkHealth && Date.now() - healthLoadedAt < 120_000)) return;
    healthLoading = true;
    healthFailed = false;
    renderNetworkHealth();
    try {
      networkHealth = await getJson("/api/network-health?hours=24&limit=20");
      healthLoadedAt = Date.now();
    } catch (error) {
      console.error("Zdraví sítě se nepodařilo načíst", error);
      healthFailed = true;
    } finally {
      healthLoading = false;
      renderNetworkHealth();
    }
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
        })],
        [t("stats.peakVisitors"), t("stats.visitsPeak", {
          today: formatNumber(Number(data.today.peakViewers)),
          total: formatNumber(Number(data.totals.peakViewers)),
        })],
        [t("stats.total"), t("stats.visitsTotal", {
          visits: formatNumber(Number(data.totals.visits)),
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
    elements.statsToggle.addEventListener("click", () => {
      const show = elements.statsPanel.hidden;
      elements.statsPanel.hidden = !show;
      statsToggleLabel.textContent = show ? t("stats.hide") : t("stats.show");
      elements.statsToggle.setAttribute("aria-pressed", String(show));
      if (show) {
        markChangeSeen();
        renderNetworkSummary();
        renderStats();
        if (metric === CHANGE_METRIC) void loadUsefulnessChanges();
        void loadStats();
        void loadObservers().then(() => renderNetworkSummary());
        void loadNetworkOverview();
        void loadNetworkHealth();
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
        markChangeSeen();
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
