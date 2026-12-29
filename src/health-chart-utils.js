// Millivolts per cell; keep aligned with battery status in the health stores.
const batteryLimits = new Map([
  ["liion", [3600, 3400]],
  ["lifepo4", [3200, 3000]],
  ["lto", [2400, 2200]],
  ["lead", [2050, 1950]],
]);

// Typical per-cell discharge curves use the same chemistry thresholds as the
// health stores. Values are only an estimate because voltage depends on load
// and temperature; percentages are rounded and clamped to 0–100.
const batteryCurves = new Map([
  ["liion", [[3000, 0], [3400, 15], [3600, 40], [3800, 70], [4000, 90], [4050, 100]]],
  ["lifepo4", [[2500, 0], [2900, 5], [3000, 15], [3100, 30], [3200, 50], [3300, 80], [3350, 100]]],
  ["lto", [[1500, 0], [2000, 10], [2200, 25], [2400, 55], [2600, 100]]],
  ["lead", [[1750, 0], [1850, 10], [1950, 30], [2050, 65], [2100, 100]]],
]);

function batteryChemistry(health) {
  const { batteryType, voltageSource } = health || {};
  if (batteryType === "auto") return "liion";
  if (batteryType === "lto-vlastik") return voltageSource === "bms" ? "lto" : null;
  return batteryType;
}

export function batteryPercent(health) {
  if (!health || health.voltageSource === "none") return null;
  const mv = Number(health.batteryMv);
  const cells = Number(health.batteryCells);
  if (!Number.isFinite(mv) || mv <= 0 || !Number.isInteger(cells) || cells < 1) return null;
  const curve = batteryCurves.get(batteryChemistry(health));
  if (!curve) return null;
  const perCell = mv / cells;
  if (perCell <= curve[0][0]) return 0;
  for (let index = 1; index < curve.length; index += 1) {
    const [voltage, percent] = curve[index];
    if (perCell <= voltage) {
      const [previousVoltage, previousPercent] = curve[index - 1];
      return Math.round(previousPercent
        + ((perCell - previousVoltage) / (voltage - previousVoltage)) * (percent - previousPercent));
    }
  }
  return 100;
}

export function healthChartReferences(metric, health) {
  if (metric === "current" || metric === "temperature") return [{ kind: "zero", value: 0 }];
  if (metric !== "battery" || !health || health.voltageSource === "none") return [];
  const { batteryCells } = health;
  const limits = batteryLimits.get(batteryChemistry(health));
  if (!limits || !Number.isInteger(batteryCells) || batteryCells < 1) return [];
  return [
    { kind: "warn", value: limits[0] * batteryCells },
    { kind: "critical", value: limits[1] * batteryCells },
  ];
}

export function nearestHealthPoint(points, time) {
  let low = 0;
  let high = points.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (points[mid].time < time) low = mid + 1;
    else high = mid;
  }
  const before = points[low - 1];
  const after = points[low];
  if (!before) return after;
  if (!after) return before;
  return time - before.time <= after.time - time ? before : after;
}

export function smoothHealthDips(points, metric, gapMs) {
  if (!["battery", "current"].includes(metric)) return points.map((point) => ({ ...point }));
  const result = points.map((point) => ({ ...point }));
  for (let i = 1; i < points.length - 1; i += 1) {
    for (const length of [2, 1]) {
      const rightIndex = i + length;
      if (rightIndex >= points.length) continue;
      const left = points[i - 1], right = points[rightIndex];
      if (points.slice(i - 1, rightIndex + 1).some((point, index, all) => index && point.time - all[index - 1].time > gapMs)) continue;
      const median = (left.value + right.value) / 2;
      const threshold = metric === "battery" ? 30 : Math.max(30, 1.5 * Math.max(Math.abs(left.value), Math.abs(right.value)));
      if (points.slice(i, rightIndex).every((point) => left.value - point.value > threshold && right.value - point.value > threshold)) {
        for (let n = i; n < rightIndex; n += 1) result[n].value = median;
        i = rightIndex - 1;
        break;
      }
    }
  }
  return result;
}
