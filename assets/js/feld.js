// Zeichnet das Spielfeld mit Aktionen oder Heatmap (105 x 68 Meter, Angriff nach rechts).
import { beschreibe, minute } from "./daten.js";

const L = 'fill="none" stroke="#6f86ae" stroke-width=".3"';
const LINIEN = `
  <rect x="0" y="0" width="105" height="68" ${L}/>
  <path d="M52.5 0V68M0 13.84H16.5V54.16H0M105 13.84H88.5V54.16H105M0 24.84H5.5V43.16H0M105 24.84H99.5V43.16H105" ${L}/>
  <circle cx="52.5" cy="34" r="9.15" ${L}/>
  <path d="M16.5 26.7A9.15 9.15 0 0 1 16.5 41.3M88.5 26.7A9.15 9.15 0 0 0 88.5 41.3M0 30.34H-1.5V37.66H0M105 30.34H106.5V37.66H105" ${L}/>
  <g fill="#6f86ae"><circle cx="52.5" cy="34" r=".5"/><circle cx="11" cy="34" r=".5"/><circle cx="94" cy="34" r=".5"/></g>`;

function heatmap(punkte) {
  const S = 21, Z = 14, raster = new Float64Array(S * Z);
  for (const [x, y] of punkte) {
    const cx = (x / 105) * S - 0.5, cy = (y / 68) * Z - 0.5;
    for (let j = Math.max(0, Math.floor(cy) - 2); j < Math.min(Z, cy + 3); j++)
      for (let i = Math.max(0, Math.floor(cx) - 2); i < Math.min(S, cx + 3); i++)
        raster[j * S + i] += Math.exp(-((i - cx) ** 2 + (j - cy) ** 2) / 1.6);
  }
  const max = Math.max(...raster, 1e-9);
  let svg = "";
  for (let j = 0; j < Z; j++) for (let i = 0; i < S; i++) {
    const v = raster[j * S + i] / max;
    if (v > 0.04) svg += `<rect x="${i * 5 + 0.1}" y="${((j * 68) / Z + 0.1).toFixed(2)}" width="4.8" height="4.66" rx=".4" fill="#f8f4ea" opacity="${(v * 0.92).toFixed(2)}"/>`;
  }
  return svg;
}

function marken(aktionen) {
  return aktionen.filter((a) => a.x !== undefined).map((a) => {
    const linie = a.x2 !== undefined
      ? `<path d="M${a.x} ${a.y}L${a.x2} ${a.y2}" stroke="#fff" stroke-width="${a.typ === "abschluss" ? 0.5 : 0.28}" opacity="${a.ok ? 0.55 : 0.4}" ${a.ok ? "" : 'stroke-dasharray="1 1"'}/>` : "";
    return `<g>${linie}<circle cx="${a.x}" cy="${a.y}" r="${a.typ === "abschluss" ? 1.35 : 0.95}" fill="${a.ok ? "#fff" : "#14284b"}" stroke="#fff" stroke-width=".35"/>
      <circle cx="${a.x}" cy="${a.y}" r="2.4" fill="transparent"><title>${minute(a.t)}. Minute: ${beschreibe(a)}</title></circle></g>`;
  }).join("");
}

export function feld(ziel, { aktionen = [], wege = null, titel = "Spielfeld", waehle = null } = {}) {
  ziel.innerHTML = `<svg viewBox="-2 -1 109 74" role="img" aria-label="${titel}" style="display:block;width:100%;height:auto;${waehle ? "cursor:crosshair" : ""}">
    ${wege ? heatmap(wege) : ""}${LINIEN}${marken(aktionen)}
    <path d="M44 71.2H60M58.4 70.2L60 71.2L58.4 72.2" fill="none" stroke="#b9c6dc" stroke-width=".35"/>
    <text x="42.6" y="72" text-anchor="end" font-size="2.8" fill="#b9c6dc">Angriffsrichtung</text></svg>`;
  if (waehle) {
    const svg = ziel.firstElementChild;
    svg.addEventListener("click", (e) => {
      const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.getScreenCTM().inverse());
      if (p.x >= 0 && p.x <= 105 && p.y >= 0 && p.y <= 68) waehle(Math.round(p.x * 10) / 10, Math.round(p.y * 10) / 10);
    });
  }
}
