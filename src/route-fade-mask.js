import { routeFadeStops } from "./route-animation.js";

const svgNamespace = "http://www.w3.org/2000/svg";
let maskSequence = 0;

function svgElement(name, attributes = {}) {
  const element = document.createElementNS(svgNamespace, name);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
  return element;
}

export function createRouteFadeMask(line, segment, map, distance) {
  let currentPath;
  let definitions;
  let mask;
  let legs;
  let projectedAt;

  function remove() {
    definitions?.remove();
    currentPath = null;
  }
  line.on("remove", remove);

  return (progress) => {
    const path = line.getElement();
    if (!path?.ownerSVGElement) return;
    if (path !== currentPath) {
      remove();
      currentPath = path;
      projectedAt = "";
      const id = `route-fade-${++maskSequence}`;
      definitions = svgElement("defs");
      mask = svgElement("mask", { id, maskUnits: "userSpaceOnUse" });
      definitions.append(mask);
      legs = [];
      for (let index = 1; index < segment.points.length; index += 1) {
        const start = segment.stations[index - 1];
        const end = segment.stations[index];
        if (start === end) continue;
        const gradientId = `${id}-${index}`;
        const gradient = svgElement("linearGradient", { id: gradientId, gradientUnits: "userSpaceOnUse" });
        const stops = Array.from({ length: 4 }, () => svgElement("stop", { "stop-color": "#fff" }));
        gradient.append(...stops);
        definitions.append(gradient);
        const stroke = svgElement("line", { stroke: `url(#${gradientId})`, "stroke-width": 8, "stroke-linecap": "round" });
        mask.append(stroke);
        legs.push({ index, start, end, gradient, stops, stroke });
      }
      path.ownerSVGElement.prepend(definitions);
      path.setAttribute("mask", `url(#${id})`);
    }

    path.style.animationPlayState = "paused";
    const origin = map.getPixelOrigin();
    const projection = `${map.getZoom()}:${origin.x}:${origin.y}`;
    if (projection !== projectedAt) {
      projectedAt = projection;
      const points = segment.points.map((point) => map.latLngToLayerPoint(point));
      const xs = points.map(({ x }) => x);
      const ys = points.map(({ y }) => y);
      const left = Math.min(...xs) - 8;
      const top = Math.min(...ys) - 8;
      mask.setAttribute("x", left);
      mask.setAttribute("y", top);
      mask.setAttribute("width", Math.max(...xs) - left + 8);
      mask.setAttribute("height", Math.max(...ys) - top + 8);
      for (const { index, gradient, stroke } of legs) {
        const from = points[index - 1];
        const to = points[index];
        for (const element of [gradient, stroke]) {
          element.setAttribute("x1", from.x);
          element.setAttribute("y1", from.y);
          element.setAttribute("x2", to.x);
          element.setAttribute("y2", to.y);
        }
      }
    }
    for (const leg of legs) {
      const colors = routeFadeStops(distance, progress, leg.start, leg.end);
      const uniform = colors[0].opacity === colors.at(-1).opacity ? colors[0].opacity : null;
      if (uniform !== null && uniform === leg.lastUniform) continue;
      leg.lastUniform = uniform;
      colors.forEach(({ offset, opacity }, index) => {
        leg.stops[index].setAttribute("offset", offset);
        leg.stops[index].setAttribute("stop-opacity", opacity);
      });
    }
  };
}
