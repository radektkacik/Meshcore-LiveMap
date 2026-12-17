import { buildCsv } from "./export-model.js";

export const REPORT_CSV_COLUMNS = ["section", "subject", "metric", "value", "detail"];

export function formatHealthDuration(ms) {
  const value = Number(ms);
  if (!Number.isFinite(value) || value <= 0) return "0 min";
  if (value < 3_600_000) return `${Math.round(value / 60_000)} min`;
  if (value < 86_400_000) return `${Number((value / 3_600_000).toFixed(1))} h`;
  return `${Number((value / 86_400_000).toFixed(1))} d`;
}

function iso(value) {
  const time = Number(value);
  return Number.isFinite(time) && time > 0 ? new Date(time).toISOString() : "";
}

function round(value, digits = 2) {
  const number = Number(value);
  return Number.isFinite(number) ? Number(number.toFixed(digits)) : null;
}

export function networkReportRows(report, nodeName = (key) => String(key || "").slice(0, 8).toUpperCase()) {
  const rows = [];
  const summary = report?.summary || {};
  const filters = report?.filters || {};
  const method = report?.method || {};
  const pair = (a, b) => `${nodeName(a)} ↔ ${nodeName(b)}`;
  const from = report?.from ?? report?.since;
  const to = report?.to ?? report?.until;
  rows.push({
    section: "summary",
    subject: "",
    metric: "window",
    value: `${iso(from)} – ${iso(to)}`,
    detail: `hours=${round(report?.hours, 2)}; bucket_min=${round(Number(method.bucketMs) / 60_000, 2)}; buckets=${method.bucketCount ?? report?.bucketCount ?? ""}`,
  });
  rows.push({
    section: "summary",
    subject: "",
    metric: "filters",
    value: `types=${filters.types || "all"}; min_hash_bytes=${filters.minHashBytes || 1}`,
    detail: `min_observations=${method.minObservations ?? ""}; snr_delta_db=${method.snrDeltaDb ?? ""}; activity_ratio=${method.activityChangeRatio ?? ""}`,
  });
  rows.push({ section: "summary", subject: "", metric: "available_from", value: iso(report.availableFrom),
    detail: `covered_buckets=${report.coveredBuckets ?? ""}; sizes=${filters.sizes?.join(",") ?? "by_minimum"}` });
  for (const [section, truncated] of Object.entries(report.truncated || {})) {
    rows.push({ section: "summary", subject: section, metric: "truncated", value: truncated,
      detail: `returned=${report[section]?.length ?? 0}; total=${summary[section] ?? 0}` });
  }
  for (const [metric, value] of [
    ["packets", summary.packets],
    ["link_observations", summary.observations],
    ["links", summary.links],
    ["links_with_gaps", summary.linksWithGaps],
    ["outages", summary.outages],
    ["anomalies", summary.anomalies],
    ["snr_changes", summary.snrChanges],
    ["activity_changes", summary.activityChanges],
    ["average_continuity_pct", summary.averageContinuity == null ? null : round(summary.averageContinuity * 100, 1)],
  ]) {
    rows.push({ section: "summary", subject: "", metric, value: value ?? "", detail: "" });
  }
  for (const [metric, rule] of Object.entries(method.rules || {})) {
    rows.push({ section: "method", subject: "", metric, value: rule, detail: "" });
  }
  for (const link of report?.links || []) {
    rows.push({
      section: "link",
      subject: pair(link.a, link.b),
      metric: "continuity_pct",
      value: round(Number(link.continuity) * 100, 1),
      detail: `observations=${link.observations}; buckets=${link.buckets}/${link.bucketCount}; gaps=${link.gapCount}; max_gap_s=${round(Number(link.maxGapMs) / 1000, 1)}; snr_avg_db=${link.snr?.avg ?? ""}; snr_delta_db=${link.snr?.deltaDb ?? ""}`,
    });
  }
  for (const outage of report?.outages || []) {
    rows.push({
      section: "outage",
      subject: pair(outage.a, outage.b),
      metric: "duration_s",
      value: round(Number(outage.durationMs) / 1000, 1),
      detail: `from=${iso(outage.from)}; to=${iso(outage.to)}; missing_buckets=${outage.missingBuckets}`,
    });
  }
  for (const anomaly of report?.anomalies || []) {
    if (anomaly.type === "snr_shift") {
      rows.push({
        section: "anomaly",
        subject: pair(anomaly.a, anomaly.b),
        metric: "snr_shift_db",
        value: anomaly.deltaDb,
        detail: `first_half_avg_db=${anomaly.firstHalfAvgDb}; second_half_avg_db=${anomaly.secondHalfAvgDb}; samples=${anomaly.firstHalfSamples}/${anomaly.secondHalfSamples}; threshold_db=${anomaly.thresholdDb}; observations=${anomaly.observations}`,
      });
    } else {
      rows.push({
        section: "anomaly",
        subject: pair(anomaly.a, anomaly.b),
        metric: "activity_change",
        value: anomaly.changePercent,
        detail: `first_half=${anomaly.firstHalfObservations}; second_half=${anomaly.secondHalfObservations}; ratio=${anomaly.ratio}; threshold_ratio=${anomaly.thresholdRatio}; observations=${anomaly.observations}`,
      });
    }
  }
  return rows;
}

export function networkReportCsv(report, nodeName) {
  return buildCsv(REPORT_CSV_COLUMNS, networkReportRows(report, nodeName));
}
