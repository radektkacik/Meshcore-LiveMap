import { escapeHtml } from "../html.mjs";
import { batteryTypeName, voltageSourceName } from "./format-utils.js";
import { formatDateTimeShort, formatDecimal, formatNumber, getLocale, t } from "./i18n.js";
import { healthChartReferences, nearestHealthPoint, smoothHealthDips } from "./health-chart-utils.js";
import { buildCsv, exportFileName } from "./export-model.js";
import { HEALTH_EXPORT_COLUMNS, healthExportRows } from "./health-export.js";

export function createNodeHealthController({ exportController, formatNodeDate, getJson }) {
  function nodeHealthConfig(node) {
    const config = node.healthConfig;
    if (!config?.regions) return "";
    const regions = config.regions;
    const received = config.observedAt
      ? `<small>${t("node.configReceived", { time: formatNodeDate(config.observedAt) })}</small>`
      : "";
    return `
      <section class="node-health-config" data-node-key="${escapeHtml(String(node.public_key || "").toUpperCase())}">
        <div class="node-health-config-head">
          <h4>${t("node.healthConfigTitle")}</h4>
          ${received}
        </div>
        <dl>
          <div><dt>${t("node.homeRegion")}</dt><dd>${escapeHtml(regions.home || "—")}</dd></div>
          <div><dt>${t("node.defaultRegion")}</dt><dd>${escapeHtml(regions.default || "—")}</dd></div>
          <div><dt>${t("node.floodRegions")}</dt><dd>${escapeHtml(regions.flood.length ? regions.flood.join(", ") : "—")}</dd></div>
        </dl>
        ${regions.incomplete ? `<p class="node-health-config-warning">${t("node.regionsIncomplete")}</p>` : ""}
      </section>
    `;
  }

  function nodeHealthHistory(node, expanded = false) {
    if (!node.health || !/^[0-9a-f]{64}$/i.test(node.public_key || "")) return "";
    return `
      <section class="node-health-history" data-node-key="${escapeHtml(node.public_key.toUpperCase())}">
        <div class="node-health-history-head">
          <h4>${t(expanded ? "node.healthTelemetryHistory" : "node.healthHistoryTitle")}</h4>
          <div class="node-health-history-actions">
            ${expanded ? "" : `<button class="node-health-export" type="button" data-health-expand>${t("node.healthExpand")}</button>`}
            <div class="node-health-windows" role="group" aria-label="${t("node.healthHistoryTitle")}">
              <button type="button" data-health-days="1" class="active">${t("node.healthHistory24h")}</button>
              <button type="button" data-health-days="7">${t("node.healthHistory7d")}</button>
              <button type="button" data-health-days="30">${t("node.healthHistory30d")}</button>
              ${expanded ? `<button type="button" data-health-days="365">${t("node.healthHistoryYear")}</button>` : ""}
            </div>
            <button type="button" class="node-health-export" data-health-export hidden title="${t("node.healthExportTitle")}">${t("node.healthExport")}</button>
          </div>
        </div>
        ${expanded ? '<p class="node-health-selected-range" role="status"></p>' : ""}
        ${expanded ? `<p class="node-health-chart-note">${t("node.healthChartSamplesNote")}</p>` : ""}
        <div class="node-health-series node-health-series-battery" data-health-metric="battery">
          <div class="node-health-series-head"><span>${t("node.battery")}</span><small>${t("node.healthHistoryLoading")}</small></div>
          <div class="node-health-chart node-health-chart-battery"></div>
        </div>
        <div class="node-health-series node-health-series-temperature" data-health-metric="temperature">
          <div class="node-health-series-head"><span>${t("node.temperature")}</span><small>${t("node.healthHistoryLoading")}</small></div>
          <div class="node-health-chart node-health-chart-temperature"></div>
        </div>
        <div class="node-health-series" data-health-metric="current" hidden>
          <div class="node-health-series-head"><span>${t("node.current")}</span><small></small></div>
          <div class="node-health-chart node-health-chart-current"></div>
        </div>
        <div class="node-health-series" data-health-metric="humidity" hidden>
          <div class="node-health-series-head"><span>${t("node.humidity")}</span><small></small></div>
          <div class="node-health-chart node-health-chart-humidity"></div>
        </div>
        <p class="node-health-history-empty" hidden></p>
      </section>
    `;
  }

  function splitHealthSegments(points, gapMs) {
    const segments = [];
    let current = [];
    for (const point of points) {
      if (current.length && point.time - current.at(-1).time > gapMs) {
        segments.push(current);
        current = [];
      }
      current.push(point);
    }
    if (current.length) segments.push(current);
    return segments;
  }

  function healthValueText(metric, value) {
    if (metric === "battery") return `${formatDecimal(value / 1000, 2)} V`;
    if (metric === "humidity") return `${formatNumber(value)} %`;
    if (metric === "current") return `${formatNumber(value)} mA`;
    return `${formatDecimal(value, 1)} °C`;
  }

  function healthSummaryRange(range, metric) {
    if (!range) return null;
    const min = range.min == null ? null : healthValueText(metric, range.min);
    const max = range.max == null ? null : healthValueText(metric, range.max);
    const avg = range.avg == null ? null : healthValueText(metric, range.avg);
    const last = range.last == null ? null : healthValueText(metric, range.last);
    const span = min && max ? `${min} – ${max}` : (last || min || max);
    return [
      span,
      avg ? t("node.healthSummaryAvg", { value: avg }) : null,
      last ? t("node.healthSummaryLast", { value: last }) : null,
    ].filter(Boolean).join(" · ") || null;
  }

  function nodeHealthSummary(node) {
    const summary = node.health?.summary;
    if (!summary) return "";
    const rows = [
      [t("node.battery"), healthSummaryRange(summary.battery, "battery")],
      [t("node.temperature"), healthSummaryRange(summary.temperature, "temperature")],
      [t("node.humidity"), healthSummaryRange(summary.humidity, "humidity")],
    ].filter(([, value]) => value);
    if (!rows.length) return "";
    const meta = [
      summary.batteryType ? batteryTypeName(summary.batteryType) : null,
      summary.batteryCells ? `${summary.batteryCells}S` : null,
      summary.voltageSource ? voltageSourceName(summary.voltageSource) : null,
    ].filter(Boolean).join(" · ");
    return `
      <section class="node-health-summary" data-node-key="${escapeHtml(String(node.public_key || "").toUpperCase())}">
        <div class="node-health-summary-head">
          <h4>${t("node.healthSummaryTitle")}</h4>
          <small>${t("node.healthSummarySamples", { count: formatNumber(summary.samples) })}</small>
        </div>
        <dl>${rows.map(([label, value]) => `<div><dt>${label}</dt><dd>${escapeHtml(value)}</dd></div>`).join("")}</dl>
        ${meta ? `<small class="node-health-summary-meta">${escapeHtml(meta)}</small>` : ""}
      </section>
    `;
  }

  function healthAxisTime(value, spanMs) {
    const date = new Date(value);
    if (spanMs <= 36 * 60 * 60 * 1000) {
      return new Intl.DateTimeFormat(getLocale(), { hour: "2-digit", minute: "2-digit" }).format(date);
    }
    return new Intl.DateTimeFormat(getLocale(), { day: "2-digit", month: "2-digit" }).format(date);
  }

  function openNodeHealthChart(node, days) {
    const dialog = document.createElement("dialog");
    dialog.className = "node-health-expanded";
    dialog.setAttribute("aria-labelledby", "node-health-expanded-title");
    dialog.innerHTML = `<header><h2 id="node-health-expanded-title">${escapeHtml(node.name || t("common.unknownNode"))}</h2>
      <button type="button" class="node-detail-close" aria-label="${escapeHtml(t("common.close"))}">×</button></header>
      <div class="node-health-expanded-body">
        <form class="node-health-custom-range">
          <label>${t("node.healthRangeFrom")} <input name="from" type="date" required></label>
          <label>${t("node.healthRangeTo")} <input name="to" type="date" required></label>
          <button class="node-health-export" type="submit">${t("node.healthRangeApply")}</button>
          <small role="status">${t("node.healthRangeNote")}</small>
        </form>
        ${nodeHealthHistory(node, true)}
      </div>`;
    dialog.querySelector(".node-detail-close").onclick = () => dialog.close();
    dialog.addEventListener("close", () => dialog.remove(), { once: true });
    for (const button of dialog.querySelectorAll("[data-health-days]")) {
      button.onclick = () => void loadNodeHealthHistory(dialog, node, Number(button.dataset.healthDays));
    }
    const rangeForm = dialog.querySelector(".node-health-custom-range");
    rangeForm.addEventListener("submit", (event) => {
      event.preventDefault();
      const from = new Date(`${rangeForm.elements.from.value}T00:00:00`);
      const to = new Date(`${rangeForm.elements.to.value}T00:00:00`);
      to.setDate(to.getDate() + 1);
      const span = to - from;
      const valid = Number.isFinite(span) && span > 0 && span <= 366 * 86_400_000 && to.getTime() <= Date.now() + 86_400_000;
      rangeForm.querySelector("small").textContent = t(valid ? "node.healthRangeNote" : "node.healthRangeInvalid");
      if (valid) void loadNodeHealthHistory(dialog, node, Math.ceil(span / 86_400_000), { from: from.getTime(), to: to.getTime() });
    });
    document.body.append(dialog);
    dialog.showModal();
    void loadNodeHealthHistory(dialog, node, days);
  }

  let healthChartId = 0;

  function renderNodeHealthSeries(container, rawPoints, metric, health = null, shared = null) {
    if (!container) return;
    const chart = container.querySelector(".node-health-chart");
    const summary = container.querySelector(".node-health-series-head small");
    if (!chart) return;
    const expanded = Boolean(container.closest(".node-health-expanded"));
    const gapMs = (metric === "battery" ? 1.5 : expanded ? 4 : 3) * 3_600_000;
    const input = (rawPoints || [])
      .filter((sample) => sample.value != null)
      .map((sample) => ({ time: Date.parse(sample.at), value: Number(sample.value) }))
      .filter((point) => Number.isFinite(point.time) && Number.isFinite(point.value))
      .filter((point) => !shared || (point.time >= shared.from && point.time <= shared.to))
      .sort((a, b) => a.time - b.time);
    const points = expanded ? input : smoothHealthDips(input, metric, gapMs);
    if (points.length < (expanded ? 1 : 2)) {
      chart.classList.add("empty");
      chart.textContent = t("node.healthHistoryEmpty");
      if (summary) summary.textContent = "";
      return;
    }
    chart.classList.remove("empty");
    const width = expanded ? 720 : 300;
    const height = expanded ? 280 : 58;
    const pad = expanded ? 10 : 5;
    const firstTime = shared?.from ?? points[0].time - (points.length === 1 ? 1_800_000 : 0);
    const lastTime = shared?.to ?? points.at(-1).time + (points.length === 1 ? 1_800_000 : 0);
    const timeSpan = Math.max(1, lastTime - firstTime);
    const values = points.map((point) => point.value);
    const valueMin = Math.min(...values);
    const valueMax = Math.max(...values);
    const valuePadding = metric === "battery" ? 100 : 1;
    const references = healthChartReferences(metric, health);
    const referenceValues = references.map(({ value }) => value);
    const yMin = Math.min(valueMin, ...referenceValues) - valuePadding;
    const yMax = Math.max(valueMax, ...referenceValues) + valuePadding;
    const valueSpan = Math.max(1, yMax - yMin);
    const x = (time) => pad + (width - 2 * pad) * ((time - firstTime) / timeSpan);
    const y = (value) => height - pad - (height - 2 * pad) * ((value - yMin) / valueSpan);
    const segments = splitHealthSegments(points, gapMs);
    const missingRanges = segments.slice(1).map((segment, index) => [segments[index].at(-1).time, segment[0].time]);
    if (firstTime < points[0].time - gapMs) missingRanges.unshift([firstTime, points[0].time]);
    if (lastTime > points.at(-1).time + gapMs) missingRanges.push([points.at(-1).time, lastTime]);
    const gaps = expanded ? missingRanges.map(([from, to]) => {
      const start = x(from);
      const end = x(to);
      return `<rect class="node-health-gap" x="${start}" y="${pad}" width="${end - start}" height="${height - 2 * pad}"><title>${escapeHtml(t("node.healthChartGap"))}</title></rect>`;
    }).join("") : "";
    const temperatureGradient = expanded && metric === "temperature" ? `health-temperature-${++healthChartId}` : null;
    const zero = y(0) / height;
    const shapes = segments.map((segment) => {
      if (segment.length === 1) {
        return `<circle cx="${x(segment[0].time).toFixed(1)}" cy="${y(segment[0].value).toFixed(1)}" r="2.5" class="node-health-dot"></circle>`;
      }
      const line = segment.map((point) => `${x(point.time).toFixed(1)},${y(point.value).toFixed(1)}`).join(" ");
      const first = segment[0];
      const last = segment.at(-1);
      return `<polygon points="${x(first.time).toFixed(1)},${height - pad} ${line} ${x(last.time).toFixed(1)},${height - pad}" class="node-health-area"></polygon><polyline points="${line}" class="node-health-line"${temperatureGradient ? ` style="stroke:url(#${temperatureGradient})"` : ""}></polyline>`;
    }).join("");
    const tickCount = expanded ? 5 : 3;
    const yTicks = Array.from({ length: tickCount }, (_, index) => yMax - (yMax - yMin) * index / (tickCount - 1));
    const yAxis = `<div class="node-health-yaxis" aria-hidden="true">${yTicks
      .map((value) => `<span style="top:${(y(value) / height * 100).toFixed(2)}%">${escapeHtml(healthValueText(metric, value))}</span>`)
      .join("")}</div>`;
    const xTicks = Array.from({ length: tickCount }, (_, index) => firstTime + timeSpan * index / (tickCount - 1));
    const xAxis = `<div class="node-health-xaxis" aria-hidden="true">${xTicks
      .map((time) => `<span>${escapeHtml(healthAxisTime(time, timeSpan))}</span>`)
      .join("")}</div>`;
    chart.innerHTML = `${yAxis}<div class="node-health-chart-plot"><svg viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" role="img" aria-label="${escapeHtml(t("node.healthHistoryTitle"))}">
      ${temperatureGradient ? `<defs><linearGradient id="${temperatureGradient}" gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="0" y2="${height}"><stop offset="${zero}" class="node-health-temperature-warm"/><stop offset="${zero}" class="node-health-temperature-cold"/></linearGradient></defs>` : ""}
      ${gaps}
      ${expanded ? yTicks.map((value) => `<line class="node-health-gridline" x1="${pad}" x2="${width - pad}" y1="${y(value)}" y2="${y(value)}"/>`).join("") : ""}
      ${shapes}
      ${references.map(({ kind, value }) => `<line class="node-health-reference ${kind}" x1="${pad}" x2="${width - pad}" y1="${y(value)}" y2="${y(value)}"/>`).join("")}
      <circle cx="${x(points.at(-1).time).toFixed(1)}" cy="${y(points.at(-1).value).toFixed(1)}" r="3" class="node-health-dot"></circle>
    </svg></div>${xAxis}`;
    container.querySelector(".node-health-reference-legend")?.remove();
    if (references.length || gaps) {
      const legend = document.createElement("div");
      legend.className = "node-health-reference-legend";
      for (const { kind, value } of references) {
        const label = document.createElement("span");
        label.className = kind;
        const name = kind === "zero" && metric === "temperature"
          ? t("node.healthChartReference.freezing")
          : t(`node.healthChartReference.${kind}`);
        label.textContent = `${name}: ${healthValueText(metric, value)}`;
        legend.append(label);
      }
      if (gaps) {
        const label = document.createElement("span");
        label.className = "gap";
        label.textContent = t("node.healthChartGap");
        legend.append(label);
      }
      chart.after(legend);
    }
    const plot = chart.querySelector(".node-health-chart-plot");
    const cursor = document.createElement("div");
    cursor.className = "node-health-cursor";
    cursor.hidden = true;
    const tip = document.createElement("div");
    tip.className = "node-health-tip";
    tip.hidden = true;
    plot.append(cursor, tip);
    const showTime = (time) => {
      if (time == null) {
        cursor.hidden = true;
        tip.hidden = true;
        return;
      }
      const rect = plot.getBoundingClientRect();
      if (!rect.width) return;
      const nearest = nearestHealthPoint(points, time);
      const missing = expanded && missingRanges.some(([from, to]) => time > from && time < to);
      const displayTime = shared ? time : nearest.time;
      const left = x(displayTime) / width;
      cursor.style.left = `${left * 100}%`;
      cursor.hidden = false;
      tip.textContent = `${formatDateTimeShort(missing ? time : nearest.time)} · ${missing ? t("node.healthChartGap") : healthValueText(metric, nearest.value)}`;
      tip.hidden = false;
      const half = Math.min(rect.width / 2, (tip.offsetWidth || 100) / 2 + 2);
      tip.style.left = `${Math.max(half, Math.min(rect.width - half, left * rect.width))}px`;
    };
    if (shared) shared.cursors.push(showTime);
    const updateCursor = (time) => {
      if (shared) shared.cursors.forEach((render) => render(time));
      else showTime(time);
    };
    const onPointer = (event) => {
      const rect = plot.getBoundingClientRect();
      if (!rect.width) return;
      const chartX = Math.max(pad, Math.min(width - pad, ((event.clientX - rect.left) / rect.width) * width));
      updateCursor(firstTime + (chartX - pad) / (width - 2 * pad) * timeSpan);
    };
    plot.onpointermove = onPointer;
    plot.onpointerdown = onPointer;
    plot.onpointerleave = (event) => {
      if (event.pointerType !== "touch") updateCursor(null);
    };
    if (summary) {
      summary.textContent = t("node.healthHistoryRange", {
        min: healthValueText(metric, valueMin),
        max: healthValueText(metric, valueMax),
        count: points.length,
      });
    }
  }

  function renderNodeHealthHistory(section, data, range = null) {
    if (!section) return;
    const samples = data?.samples || {};
    const hasSamples = ["battery", "temperature", "current", "humidity"].some((metric) => (samples[metric] || []).length);
    if (section.closest(".node-health-expanded")) {
      const shared = range ? { ...range, cursors: [] } : null;
      for (const metric of ["battery", "temperature", "current", "humidity"]) {
        const series = section.querySelector(`[data-health-metric="${metric}"]`);
        series.hidden = !(samples[metric] || []).length;
        if (!series.hidden) renderNodeHealthSeries(series, samples[metric], metric, data?.latest, shared);
      }
      const empty = section.querySelector(".node-health-history-empty");
      empty.hidden = hasSamples;
      empty.textContent = t("node.healthHistoryEmpty");
      return;
    }
    if (!hasSamples && data?.latest?.summary) {
      for (const metric of ["battery", "temperature"]) {
        const series = section.querySelector(`[data-health-metric="${metric}"]`);
        const chart = series?.querySelector(".node-health-chart");
        const summary = series?.querySelector(".node-health-series-head small");
        if (!chart) continue;
        chart.classList.add("empty");
        chart.textContent = t("node.healthSummaryOnly");
        if (summary) summary.textContent = "";
      }
      return;
    }
    const health = data?.latest || null;
    renderNodeHealthSeries(
      section.querySelector('[data-health-metric="battery"]'),
      samples.battery || [],
      "battery",
      health,
    );
    renderNodeHealthSeries(
      section.querySelector('[data-health-metric="temperature"]'),
      samples.temperature || [],
      "temperature",
      health,
    );
    for (const metric of ["current", "humidity"]) {
      const sectionMetric = section.querySelector(`[data-health-metric="${metric}"]`);
      if (!sectionMetric) continue;
      sectionMetric.hidden = !(samples[metric] || []).length;
      if (!sectionMetric.hidden) renderNodeHealthSeries(sectionMetric, samples[metric], metric, health);
    }
  }

  const nodeHealthHistoryRequests = new WeakMap();

  async function loadNodeHealthHistory(root, node, days = 1, bounds = null) {
    const section = root.querySelector(".node-health-history");
    if (!section) return;
    const key = String(node.public_key || "").toUpperCase();
    if (!key) return;
    const request = Symbol();
    nodeHealthHistoryRequests.set(section, request);
    const rangeStatus = section.querySelector(".node-health-selected-range");
    const requestedAt = Date.now();
    const date = new Intl.DateTimeFormat(getLocale(), { dateStyle: "medium" });
    const selection = rangeStatus ? t("node.healthSelectedRange", {
      from: date.format(bounds?.from ?? requestedAt - days * 86_400_000),
      to: date.format(bounds ? bounds.to - 1 : requestedAt),
    }) : "";
    if (rangeStatus) rangeStatus.textContent = `${selection} · ${t("node.healthHistoryLoading")}`;
    for (const button of section.querySelectorAll("[data-health-days]")) {
      const active = !bounds && Number(button.dataset.healthDays) === days;
      button.classList.toggle("active", active);
      button.setAttribute("aria-pressed", String(active));
    }
    const exportButton = section.querySelector("[data-health-export]");
    if (exportButton) exportButton.hidden = true;
    try {
      const params = new URLSearchParams({ key, days });
      if (bounds) {
        params.set("from", bounds.from);
        params.set("to", bounds.to);
      }
      const data = await getJson(`/api/node-health?${params}`);
      if (!section.isConnected || nodeHealthHistoryRequests.get(section) !== request) return;
      const empty = section.querySelector(".node-health-history-empty");
      if (empty) empty.hidden = true;
      renderNodeHealthHistory(section, data, bounds ?? { from: requestedAt - days * 86_400_000, to: Math.max(Date.now(), requestedAt + 1) });
      if (rangeStatus) {
        let first = Infinity;
        let last = -Infinity;
        for (const series of Object.values(data.samples || {})) {
          for (const sample of series) {
            const at = Date.parse(sample.at);
            if (!Number.isFinite(at)) continue;
            first = Math.min(first, at);
            last = Math.max(last, at);
          }
        }
        rangeStatus.textContent = Number.isFinite(first) ? `${selection} · ${t("node.healthAvailableRange", {
          from: date.format(first), to: date.format(last),
        })}` : selection;
      }
      if (exportButton) {
        const rows = healthExportRows(data?.samples || {});
        exportButton.hidden = rows.length === 0;
        exportButton.onclick = () => {
          if (!rows.length) return;
          const prefix = `health-${node.name || key.slice(0, 8)}-${days}d`;
          exportController.downloadTextFile(
            exportFileName(prefix, "csv"),
            buildCsv(HEALTH_EXPORT_COLUMNS, rows),
            "text/csv;charset=utf-8",
          );
        };
      }
    } catch (error) {
      console.error("Historii zdraví nodu se nepodařilo načíst", error);
      if (!section.isConnected || nodeHealthHistoryRequests.get(section) !== request) return;
      if (rangeStatus) rangeStatus.textContent = selection;
      const empty = section.querySelector(".node-health-history-empty");
      if (empty) {
        empty.hidden = false;
        empty.textContent = t("node.healthHistoryUnavailable");
      }
    }
  }

  return { nodeHealthConfig, nodeHealthHistory, nodeHealthSummary, loadNodeHealthHistory, openNodeHealthChart };
}
