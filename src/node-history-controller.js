import { escapeHtml } from "../html.mjs";
import { formatDateTimeShort, formatDecimal, formatNumber, formatPercent, t } from "./i18n.js";
import { buildNodeHistoryChart } from "./node-history-model.js";

const NODE_HISTORY_TTL_MS = 5 * 60 * 1000;
const NODE_ANALYTICS_TTL_MS = 5 * 60 * 1000;

export function createNodeHistoryController({ formatNodeDate, getJson }) {
  const historyCache = new Map();
  const analyticsCache = new Map();

  function nodeHistory(node) {
    if (!/^[0-9a-f]{64}$/i.test(node.public_key || "")) return "";
    return `
      <div class="node-history" data-node-key="${escapeHtml(node.public_key.toUpperCase())}">
        <div class="node-history-head"><span>${t("node.historyTitle")}</span><small>${t("node.historyLoading")}</small></div>
        <div class="node-history-chart"></div>
      </div>
    `;
  }

  function renderNodeHistory(root, samples) {
    const chart = root.querySelector(".node-history-chart");
    const summary = root.querySelector(".node-history-head small");
    if (!chart) return;
    const { points, segments, outages, dot, min, max, outageHours } = buildNodeHistoryChart(samples);
    if (points.length < 2) {
      chart.textContent = t("node.historyEmpty");
      if (summary) summary.textContent = "";
      return;
    }
    const width = 300;
    const height = 64;
    const parts = [];
    for (const outage of outages) {
      parts.push(`<rect x="${outage.x.toFixed(1)}" y="0" width="${outage.width.toFixed(1)}" height="${height}" class="node-history-outage-band"></rect>`);
    }
    for (const segment of segments) {
      if (segment.points.length >= 2) {
        parts.push(`<polygon points="${segment.area}" class="node-history-area"></polygon>`);
        parts.push(`<polyline points="${segment.line}" class="node-history-line"></polyline>`);
      } else {
        const point = segment.points[0];
        parts.push(`<circle cx="${point.x.toFixed(1)}" cy="${point.y.toFixed(1)}" r="2.5" class="node-history-point"></circle>`);
      }
    }
    if (dot) parts.push(`<circle cx="${dot.x.toFixed(1)}" cy="${dot.y.toFixed(1)}" r="3" class="node-history-dot"></circle>`);
    chart.innerHTML = `<svg viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" role="img" aria-label="${escapeHtml(t("node.historyTitle"))}">
      ${parts.join("\n      ")}
    </svg>`;
    const cursor = document.createElement("div");
    cursor.className = "node-history-cursor";
    cursor.hidden = true;
    const tip = document.createElement("div");
    tip.className = "node-history-tip";
    tip.hidden = true;
    chart.append(cursor, tip);
    const showPoint = (clientX) => {
      const rect = chart.getBoundingClientRect();
      if (!rect.width) return;
      const chartX = Math.max(5, Math.min(width - 5, ((clientX - rect.left) / rect.width) * width));
      let nearest = points[0];
      let best = Infinity;
      for (const point of points) {
        const distance = Math.abs(point.x - chartX);
        if (distance < best) {
          best = distance;
          nearest = point;
        }
      }
      const left = (nearest.x / width) * rect.width;
      cursor.style.left = `${(nearest.x / width) * 100}%`;
      cursor.hidden = false;
      const suffix = nearest.active ? "" : ` · ${t("node.historyOutage")}`;
      tip.textContent = `${formatDateTimeShort(nearest.time)} · ${formatPercent(nearest.value)}${suffix}`;
      tip.hidden = false;
      const half = Math.min(rect.width / 2, (tip.offsetWidth || 90) / 2 + 2);
      tip.style.left = `${Math.max(half, Math.min(rect.width - half, left))}px`;
    };
    chart.onpointermove = (event) => showPoint(event.clientX);
    chart.onpointerdown = (event) => showPoint(event.clientX);
    chart.onpointerleave = () => {
      cursor.hidden = true;
      tip.hidden = true;
    };
    if (summary) {
      const range = t("node.historyRange", {
        min: formatPercent(min),
        max: formatPercent(max),
        count: points.length,
      });
      summary.textContent = outageHours
        ? `${range} · ${t("node.historyOutageHours", { count: formatNumber(outageHours) })}`
        : range;
    }
  }

  async function loadNodeHistory(root, node) {
    const key = String(node.public_key || "").toUpperCase();
    const section = root.querySelector(".node-history");
    if (!key || !section) return;
    const cached = historyCache.get(key);
    if (cached && Date.now() - cached.at < NODE_HISTORY_TTL_MS) {
      renderNodeHistory(root, cached.samples);
      return;
    }
    try {
      const data = await getJson(`/api/node-history?key=${encodeURIComponent(key)}&days=14`);
      if (!section.isConnected || !root.contains(section)) return;
      historyCache.set(key, { at: Date.now(), samples: data.samples || [] });
      renderNodeHistory(root, data.samples || []);
    } catch (error) {
      console.error("Historii nodu se nepodařilo načíst", error);
      if (!section.isConnected || !root.contains(section)) return;
      const chart = root.querySelector(".node-history-chart");
      if (chart) chart.textContent = t("node.historyUnavailable");
      const summary = root.querySelector(".node-history-head small");
      if (summary) summary.textContent = "";
    }
  }

  function analyticsNumber(value, suffix = "") {
    const number = Number(value);
    return Number.isFinite(number) ? `${formatDecimal(number, 1)}${suffix}` : "—";
  }

  function analyticsCount(value) {
    const number = Number(value);
    return Number.isFinite(number) ? formatNumber(number) : "—";
  }

  function renderNodeAnalytics(section, data) {
    const body = section.querySelector(".node-analytics-body");
    const status = section.querySelector(".node-analytics-head small");
    if (!body) return;
    if (status) status.textContent = data.partial ? t("analytics.partial") : "";
    const stats = data.health?.stats || {};
    const clock = data.clockSkew || {};
    const observers = Array.isArray(data.health?.observers) ? data.health.observers : [];
    const adverts = Array.isArray(data.detail?.recentAdverts) ? data.detail.recentAdverts : [];
    const paths = Array.isArray(data.paths?.paths) ? data.paths.paths : [];
    const advertLimit = 10;
    const pathLimit = 10;
    const skew = clock.recentMedianSkewSec ?? clock.medianSkewSec;
    const metrics = [
      [t("analytics.totalPackets"), analyticsCount(stats.totalPackets)],
      [t("analytics.packetsToday"), analyticsCount(stats.packetsToday)],
      [t("analytics.totalObservations"), analyticsCount(stats.totalObservations)],
      [t("analytics.avgHops"), analyticsNumber(stats.avgHops)],
      [t("analytics.avgSnr"), analyticsNumber(stats.avgSnr, " dB")],
      [t("analytics.relayObservers"), analyticsCount(data.health?.relayObserverCount)],
      [t("analytics.clockSkew"), analyticsNumber(skew, " s")],
    ];
    const analyticsDetails = [
      observers.length ? `
        <details class="node-analytics-details">
          <summary>${t("analytics.directObservers")} (${observers.length})</summary>
          <ul>${observers.map((observer) => `
            <li>
              <span>${escapeHtml(observer.observer_name || t("packet.unknownObserver"))}</span>
              <small>${escapeHtml(t("analytics.observerLine", {
                packets: analyticsCount(observer.packetCount),
                snr: analyticsNumber(observer.avgSnr, " dB"),
                rssi: analyticsNumber(observer.avgRssi, " dBm"),
              }))}</small>
            </li>
          `).join("")}</ul>
        </details>
      ` : "",
      adverts.length ? `
        <details class="node-analytics-details">
          <summary>${t("analytics.recentAdverts")} (${adverts.length})</summary>
          <ul>${adverts.slice(0, advertLimit).map((advert) => {
            const kind = advert.advert_kind === "flood" ? t("analytics.flood") : t("analytics.direct");
            const observer = advert.observer_name || advert.observations?.[0]?.observer_name || t("packet.unknownObserver");
            const time = formatNodeDate(advert.timestamp || advert.first_seen);
            return `
              <li>
                <b>${escapeHtml(kind)}</b> <span>${escapeHtml(observer)}</span>
                <small>${escapeHtml(time)} · SNR ${analyticsNumber(advert.snr, " dB")} · RSSI ${analyticsNumber(advert.rssi, " dBm")}</small>
              </li>
            `;
          }).join("")}</ul>
          ${adverts.length > advertLimit ? `<p class="node-analytics-note">${escapeHtml(t("analytics.limited", { shown: advertLimit, total: adverts.length }))}</p>` : ""}
        </details>
      ` : "",
      paths.length ? `
        <details class="node-analytics-details">
          <summary>${t("analytics.paths")} (${paths.length})</summary>
          <p class="node-analytics-note">${escapeHtml(t("analytics.pathsSummary", {
            paths: analyticsCount(data.paths?.totalPaths ?? paths.length),
            transmissions: analyticsCount(data.paths?.totalTransmissions ?? 0),
          }))}</p>
          <ul>${paths.slice(0, pathLimit).map((path) => {
            const chain = path.hops.map((hop) => hop.name || hop.prefix || "?").join(" → ");
            return `
              <li>
                <span title="${escapeHtml(chain)}">${escapeHtml(chain)}</span>
                <small>${path.count}× · ${escapeHtml(formatNodeDate(path.lastSeen))}</small>
              </li>
            `;
          }).join("")}</ul>
          ${paths.length > pathLimit ? `<p class="node-analytics-note">${escapeHtml(t("analytics.limited", { shown: pathLimit, total: paths.length }))}</p>` : ""}
        </details>
      ` : "",
    ].filter(Boolean);

    if (!metrics.length && !analyticsDetails.length) {
      body.textContent = t("analytics.noData");
      return;
    }
    body.innerHTML = `
      <div class="node-analytics-grid">${metrics.map(([label, value]) => `
        <div><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>
      `).join("")}</div>
      ${analyticsDetails.join("")}
    `;
  }

  const activityCache = new Map();
  const NODE_ACTIVITY_TTL_MS = 2 * 60 * 1000;

  function renderNodeActivity(section, data, days) {
    const body = section.querySelector(".node-activity-body");
    const buttons = [...section.querySelectorAll("[data-node-activity-days]")];
    for (const button of buttons) {
      const active = Number(button.dataset.nodeActivityDays) === days;
      button.classList.toggle("active", active);
      button.setAttribute("aria-pressed", String(active));
    }
    if (!body) return;
    const activity = data?.activity;
    if (!activity) {
      body.textContent = t("analytics.activityFailed");
      return;
    }
    const notes = [];
    if (activity.observations && Number.isFinite(Number(activity.firstAt)) && Number.isFinite(Number(activity.lastAt))) {
      notes.push(t("analytics.activityRange", {
        from: formatDateTimeShort(Number(activity.firstAt)),
        to: formatDateTimeShort(Number(activity.lastAt)),
      }));
    }
    if (data.oldest && data.since < data.oldest) {
      notes.push(t("analytics.activityCoverage", { from: formatDateTimeShort(data.oldest) }));
    }
    const noteHtml = notes.length
      ? `<p class="node-activity-note">${escapeHtml(notes.join(" · "))}</p>`
      : "";
    if (!activity.observations) {
      body.innerHTML = `<p class="node-activity-note">${escapeHtml(t("analytics.activityNoData"))}</p>${noteHtml}`;
      return;
    }
    const metrics = [
      [t("analytics.activityObservations"), analyticsCount(activity.observations)],
      [t("analytics.activityUnique"), analyticsCount(activity.uniqueHashes)],
      [t("analytics.activityObservers"), analyticsCount(activity.observers)],
      [t("analytics.activityAdverts"), analyticsCount(activity.adverts)],
      [t("analytics.avgSnr"), activity.snr?.samples ? analyticsNumber(activity.snr.avg, " dB") : "—"],
    ];
    body.innerHTML = `
      <div class="node-analytics-grid">${metrics.map(([label, value]) => `
        <div><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>
      `).join("")}</div>
      ${noteHtml}
    `;
  }

  async function loadNodeActivity(root, node, days = 1) {
    const section = root.querySelector(".node-activity");
    if (!section) return;
    const key = String(node.public_key || "").toLowerCase();
    const dayValue = [1, 7, 30].includes(Number(days)) ? Number(days) : 1;
    const buttons = [...section.querySelectorAll("[data-node-activity-days]")];
    for (const button of buttons) {
      const active = Number(button.dataset.nodeActivityDays) === dayValue;
      button.classList.toggle("active", active);
      button.setAttribute("aria-pressed", String(active));
    }
    const cacheKey = `${key}:${dayValue}`;
    const cached = activityCache.get(cacheKey);
    if (cached && Date.now() - cached.at < NODE_ACTIVITY_TTL_MS) {
      renderNodeActivity(section, cached.data, dayValue);
      return;
    }
    const requestId = String((Number(section.dataset.activityRequestId) || 0) + 1);
    section.dataset.activityRequestId = requestId;
    const body = section.querySelector(".node-activity-body");
    if (body) {
      body.innerHTML = `<p class="node-activity-note">${escapeHtml(t("analytics.activityLoading"))}</p>`;
    }
    try {
      const data = await getJson(`/api/node-activity?key=${encodeURIComponent(key)}&days=${dayValue}`);
      if (!section.isConnected || !root.contains(section) || section.dataset.activityRequestId !== requestId) return;
      activityCache.set(cacheKey, { at: Date.now(), data });
      renderNodeActivity(section, data, dayValue);
    } catch (error) {
      console.error("Aktivitu nodu se nepodařilo načíst", error);
      if (!section.isConnected || !root.contains(section) || section.dataset.activityRequestId !== requestId) return;
      if (body) body.textContent = t("analytics.activityFailed");
    }
  }

  async function loadNodeAnalytics(root, node) {
    const section = root.querySelector(".node-analytics");
    if (!section) return;
    const key = String(node.public_key || "").toLowerCase();
    const cached = analyticsCache.get(key);
    if (cached && Date.now() - cached.at < NODE_ANALYTICS_TTL_MS) {
      renderNodeAnalytics(section, cached.data);
      return;
    }
    try {
      const data = await getJson(`/api/node-detail?key=${encodeURIComponent(key)}`);
      if (!section.isConnected) return;
      analyticsCache.set(key, { at: Date.now(), data });
      renderNodeAnalytics(section, data);
    } catch (error) {
      console.error("Analytiku nodu se nepodařilo načíst", error);
      if (!section.isConnected) return;
      const status = section.querySelector(".node-analytics-head small");
      if (status) status.textContent = t("analytics.failed");
      const body = section.querySelector(".node-analytics-body");
      if (body) body.textContent = t("analytics.failed");
    }
  }

  return { nodeHistory, loadNodeHistory, loadNodeAnalytics, loadNodeActivity };
}
