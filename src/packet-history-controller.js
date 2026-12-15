import { formatDate, formatDateTimeShort, formatNumber, t, tCount } from "./i18n.js";

export function bindPacketHistory({ elements, getJson }) {
  let selectedHours = 24;
  let latestRequestId = 0;

  function svgNode(name, attributes = {}) {
    const node = document.createElementNS("http://www.w3.org/2000/svg", name);
    for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, String(value));
    return node;
  }

  function renderPacketHistory(series, hours, granularity = "hour") {
    elements.packetHistoryChart.replaceChildren();
    elements.packetHistoryHover.textContent = "";
    elements.packetHistoryNote.textContent = granularity === "day"
      ? t("packetHistory.noteDaily")
      : t("packetHistory.note");
    const points = Array.isArray(series) ? series : [];
    const values = points.map((point) => (point.packets == null ? null : Number(point.packets)));
    const present = values.filter((value) => value != null);
    if (!points.length || !present.length) {
      const empty = document.createElement("div");
      empty.className = "packet-history-empty";
      empty.textContent = t("packetHistory.empty");
      elements.packetHistoryChart.appendChild(empty);
      elements.packetHistorySummary.textContent = "";
      return;
    }
    const total = present.reduce((sum, value) => sum + value, 0);
    const peak = Math.max(0, ...present);
    const average = Math.round(total / present.length);
    elements.packetHistorySummary.textContent = granularity === "day"
      ? `${t("packetHistory.summaryDaily", {
        avg: formatNumber(average),
        peak: formatNumber(Math.round(peak)),
      })} · ${t("packetHistory.coveragePeriod", { count: present.length, total: points.length })}`
      : `${t("packetHistory.summary", {
        avg: formatNumber(average),
        peak: formatNumber(Math.round(peak)),
        total: formatNumber(total),
      })} · ${tCount("packetHistory.coverage", present.length, { hours: points.length })}`;
    const width = 640;
    const height = 200;
    const left = 38;
    const right = 12;
    const top = 12;
    const bottom = 24;
    const plotWidth = width - left - right;
    const plotHeight = height - top - bottom;
    const maxValue = Math.max(1, peak);
    const x = (index) => left + (points.length === 1 ? plotWidth / 2 : (index / (points.length - 1)) * plotWidth);
    const y = (value) => top + plotHeight - (value / maxValue) * plotHeight;
    const svg = svgNode("svg", {
      "aria-label": t("packetHistory.title"),
      role: "img",
      viewBox: `0 0 ${width} ${height}`,
    });
    for (const ratio of [0, 0.5, 1]) {
      const lineY = top + plotHeight * (1 - ratio);
      svg.appendChild(svgNode("line", {
        class: "packet-history-grid",
        x1: left,
        x2: width - right,
        y1: lineY,
        y2: lineY,
      }));
      const label = svgNode("text", {
        "text-anchor": "end",
        class: "packet-history-axis",
        x: left - 5,
        y: lineY + 3,
      });
      label.textContent = formatNumber(Math.round(maxValue * ratio));
      svg.appendChild(label);
    }
    const step = granularity === "day"
      ? Math.max(1, Math.ceil(points.length / 8))
      : (hours > 48 ? 24 : 6);
    for (let index = 0; index < points.length; index += step) {
      const label = svgNode("text", {
        "text-anchor": "middle",
        class: "packet-history-axis",
        x: x(index),
        y: height - 6,
      });
      label.textContent = granularity === "day" || hours > 48
        ? formatDate(new Date(points[index].hour))
        : `${String(new Date(points[index].hour).getHours()).padStart(2, "0")}:00`;
      svg.appendChild(label);
    }
    const segments = [];
    let segment = [];
    for (let index = 0; index < values.length; index += 1) {
      if (values[index] == null) {
        if (segment.length) segments.push(segment);
        segment = [];
      } else {
        segment.push(index);
      }
    }
    if (segment.length) segments.push(segment);
    for (const indexes of segments) {
      if (indexes.length >= 2) {
        const area = [`M ${x(indexes[0])} ${top + plotHeight}`];
        for (const index of indexes) area.push(`L ${x(index)} ${y(values[index])}`);
        area.push(`L ${x(indexes.at(-1))} ${top + plotHeight}`, "Z");
        svg.appendChild(svgNode("path", { class: "packet-history-area", d: area.join(" ") }));
        const line = [`M ${x(indexes[0])} ${y(values[indexes[0]])}`];
        for (let offset = 1; offset < indexes.length; offset += 1) {
          line.push(`L ${x(indexes[offset])} ${y(values[indexes[offset]])}`);
        }
        svg.appendChild(svgNode("path", { class: "packet-history-line", d: line.join(" ") }));
      }
      if (indexes.length === 1 || points.length <= 48) {
        for (const index of indexes) {
          svg.appendChild(svgNode("circle", {
            class: "packet-history-dot",
            cx: x(index),
            cy: y(values[index]),
            r: 2.5,
          }));
        }
      }
    }
    const cursor = svgNode("line", {
      class: "packet-history-cursor",
      style: "display:none",
      x1: x(0),
      x2: x(0),
      y1: top,
      y2: top + plotHeight,
    });
    svg.appendChild(cursor);
    svg.appendChild(svgNode("rect", {
      fill: "transparent",
      height: plotHeight,
      width: plotWidth,
      x: left,
      y: top,
    }));
    svg.addEventListener("mousemove", (event) => {
      const rect = svg.getBoundingClientRect();
      const localX = ((event.clientX - rect.left) / rect.width) * width;
      const ratio = Math.min(1, Math.max(0, (localX - left) / plotWidth));
      const index = Math.min(points.length - 1, Math.max(0, Math.round(ratio * (points.length - 1))));
      const point = points[index];
      const value = values[index];
      const timeLabel = granularity === "day" ? formatDate(new Date(point.hour)) : formatDateTimeShort(point.hour);
      elements.packetHistoryHover.textContent = value == null
        ? t("packetHistory.noSample", { time: timeLabel })
        : t("packetHistory.hover", {
          packets: formatNumber(value),
          time: timeLabel,
        });
      cursor.setAttribute("x1", x(index));
      cursor.setAttribute("x2", x(index));
      cursor.style.display = "";
    });
    svg.addEventListener("mouseleave", () => {
      cursor.style.display = "none";
      elements.packetHistoryHover.textContent = "";
    });
    elements.packetHistoryChart.appendChild(svg);
  }

  async function loadPacketHistory(hours) {
    const allowed = [24, 168, 720, 8760];
    const requested = Number(hours);
    const nextHours = allowed.includes(requested) ? requested : 24;
    selectedHours = nextHours;
    for (const button of elements.packetHistoryWindows) {
      button.classList.toggle("active", Number(button.dataset.hours) === nextHours);
    }
    const requestId = ++latestRequestId;
    elements.packetHistorySummary.textContent = t("packetHistory.loading");
    elements.packetHistoryChart.replaceChildren();
    elements.packetHistoryHover.textContent = "";
    try {
      const data = await getJson(`/api/packet-history?hours=${nextHours}`);
      if (requestId !== latestRequestId) return;
      renderPacketHistory(data.series || [], nextHours, data.granularity || "hour");
    } catch (error) {
      if (requestId !== latestRequestId) return;
      console.error("Historii paketů se nepodařilo načíst", error);
      elements.packetHistorySummary.textContent = t("packetHistory.failed");
    }
  }

  function openPacketHistory() {
    if (!elements.packetHistoryDialog.open) elements.packetHistoryDialog.showModal();
    void loadPacketHistory(selectedHours);
  }

  elements.packetRateCard.addEventListener("click", openPacketHistory);
  elements.packetRateCard.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    openPacketHistory();
  });
  elements.packetHistoryClose.addEventListener("click", () => elements.packetHistoryDialog.close());
  for (const button of elements.packetHistoryWindows) {
    button.addEventListener("click", () => void loadPacketHistory(Number(button.dataset.hours)));
  }
  elements.packetRateCard.setAttribute("aria-label", t("packetHistory.openAria"));
  elements.packetRateCard.title = t("packetHistory.openTitle");
  document.querySelector("#packet-history-title").textContent = t("packetHistory.title");
  elements.packetHistoryClose.setAttribute("aria-label", t("packetHistory.close"));
  document.querySelector("#packet-history-windows").setAttribute("aria-label", t("packetHistory.period"));
  const packetHistoryWindowLabels = {
    24: t("packetHistory.window24"),
    168: t("packetHistory.window7d"),
    720: t("packetHistory.window30d"),
    8760: t("packetHistory.window1y"),
  };
  for (const button of elements.packetHistoryWindows) {
    button.textContent = packetHistoryWindowLabels[Number(button.dataset.hours)] || packetHistoryWindowLabels[24];
  }
  document.querySelector("#packet-history-dialog .los-note").textContent = t("packetHistory.note");
}
