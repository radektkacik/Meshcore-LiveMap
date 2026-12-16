export function nodeLabelLimit(zoom) {
  if (zoom < 9) return 0;
  if (zoom < 10) return 32;
  if (zoom < 11) return 55;
  if (zoom < 12) return 90;
  if (zoom < 13) return 140;
  if (zoom < 14) return 210;
  return 400;
}

export function nodeLabelPriority(entry) {
  const tier = entry?.tier === "top" ? 0 : entry?.tier === "second" ? 1 : 2;
  const active = entry?.active ? 0 : 1;
  const role = entry?.node?.role === "repeater" ? 0 : entry?.node?.role === "companion" ? 1 : 2;
  return tier * 100 + active * 10 + role;
}

export function labelBoxForNodeText(text, point, fontScale = 1) {
  const width = Math.max(26, String(text || "").length * 6.8 * fontScale + 14);
  const height = Math.max(18, 18 * fontScale);
  return {
    left: point.x + 9,
    right: point.x + 9 + width,
    top: point.y - 10,
    bottom: point.y - 10 + height,
  };
}

export function labelBoxesOverlap(a, b, gap = 4) {
  return a.left < b.right + gap
    && a.right + gap > b.left
    && a.top < b.bottom + gap
    && a.bottom + gap > b.top;
}

export function selectNodeLabels(candidates, { limit = Infinity, fontScale = 1, gap = 4 } = {}) {
  const placed = [];
  const selected = [];
  for (const candidate of candidates) {
    if (selected.length >= limit) break;
    const box = candidate.box || labelBoxForNodeText(candidate.text, candidate.point, fontScale);
    if (placed.some((other) => labelBoxesOverlap(box, other, gap))) continue;
    placed.push(box);
    selected.push({ ...candidate, box });
  }
  return selected;
}
