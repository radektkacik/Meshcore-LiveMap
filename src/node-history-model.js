export function buildNodeHistoryChart(samples, { width = 300, height = 64, pad = 5 } = {}) {
  const points = [];
  for (const sample of samples || []) {
    const time = Date.parse(sample?.sampledAt);
    const value = Number(sample?.usefulness);
    if (!Number.isFinite(time) || !Number.isFinite(value)) continue;
    const activity = sample?.lastActivityAt == null ? NaN : Date.parse(sample.lastActivityAt);
    points.push({
      time,
      value,
      active: sample?.active !== false,
      lastActivityAt: Number.isFinite(activity) ? activity : null,
    });
  }
  if (points.length < 2) {
    return { points, segments: [], outages: [], dot: null, outageHours: 0, min: null, max: null };
  }

  const firstTime = points[0].time;
  const timeSpan = Math.max(1, points.at(-1).time - firstTime);
  const x = (time) => pad + (width - 2 * pad) * Math.min(1, Math.max(0, (time - firstTime) / timeSpan));
  const y = (value) => height - pad - (height - 2 * pad) * Math.min(1, Math.max(0, value));
  const placed = points.map((point) => ({ ...point, x: x(point.time), y: y(point.value) }));

  const rawSegments = [];
  let current = [];
  for (const point of placed) {
    if (!point.active) {
      if (current.length) rawSegments.push(current);
      current = [];
      continue;
    }
    current.push(point);
  }
  if (current.length) rawSegments.push(current);
  const segments = rawSegments.map((segmentPoints) => {
    const line = segmentPoints.map((point) => `${point.x.toFixed(1)},${point.y.toFixed(1)}`).join(" ");
    const area = `${segmentPoints[0].x.toFixed(1)},${height - pad} ${line} ${segmentPoints.at(-1).x.toFixed(1)},${height - pad}`;
    return { points: segmentPoints, line, area };
  });

  const rawOutages = [];
  let open = null;
  for (let index = 0; index < placed.length; index += 1) {
    const point = placed[index];
    if (point.active) {
      if (open) {
        open.endTime = point.time;
        rawOutages.push(open);
        open = null;
      }
      continue;
    }
    if (!open) {
      open = {
        startTime: placed[index - 1]?.time ?? point.time,
        endTime: point.time,
        lastActivityAt: point.lastActivityAt,
        samples: 0,
      };
    }
    open.endTime = point.time;
    open.samples += 1;
    if (point.lastActivityAt != null) open.lastActivityAt = point.lastActivityAt;
  }
  if (open) rawOutages.push(open);
  const outages = rawOutages.map((outage) => {
    const left = x(outage.startTime);
    const right = Math.max(left + 1, x(outage.endTime));
    return { ...outage, x: left, width: right - left };
  });

  const last = placed.at(-1);
  return {
    points: placed,
    segments,
    outages,
    dot: last.active ? last : null,
    outageHours: placed.filter((point) => !point.active).length,
    min: Math.min(...placed.map((point) => point.value)),
    max: Math.max(...placed.map((point) => point.value)),
  };
}
