// Små SVG-diagram utan beroenden. Färger kommer från CSS-variabler så att
// ljust/mörkt tema fungerar; tooltips läses från data-tip av app.js.

const NS = 'http://www.w3.org/2000/svg';

function el(name, attrs = {}, parent) {
  const n = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) if (v != null) n.setAttribute(k, v);
  if (parent) parent.appendChild(n);
  return n;
}

function svgRoot(container, width, height, label) {
  container.innerHTML = '';
  const svg = el('svg', { viewBox: `0 0 ${width} ${height}`, width: '100%', role: 'img', 'aria-label': label, class: 'chart-svg' });
  container.appendChild(svg);
  return svg;
}

// Rita i containerns faktiska bredd så att text inte skalas ned i smala kort.
function widthOf(container) {
  return Math.max(300, Math.round(container.clientWidth || 760));
}

function niceMax(v) {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= v) return m * p;
  return 10 * p;
}

// Bandrader längst ned som visar vilket loggformat en period kommer från.
function formatBands(svg, buckets, x, bw, y0, h) {
  let start = 0;
  for (let i = 1; i <= buckets.length; i++) {
    const cur = buckets[start].formats.join('+');
    if (i < buckets.length && buckets[i].formats.join('+') === cur) continue;
    const x0 = x(start);
    const x1 = x(i - 1) + bw;
    el('rect', { x: x0, y: y0, width: Math.max(1, x1 - x0 - 2), height: h, rx: 2, class: `band band-${buckets[start].formats.at(-1)}`, 'data-tip': `Loggformat ${cur}` }, svg);
    if (x1 - x0 > 26) el('text', { x: (x0 + x1) / 2, y: y0 + h - 3, 'text-anchor': 'middle', class: 'band-label' }, svg).textContent = cur;
    start = i;
  }
}

function xLabels(svg, buckets, x, bw, y) {
  const step = Math.max(1, Math.ceil(buckets.length / Math.max(3, Math.floor(bw * buckets.length / 70))));
  buckets.forEach((b, i) => {
    if (i % step) return;
    el('text', { x: x(i) + bw / 2, y, 'text-anchor': 'middle', class: 'axis-label' }, svg).textContent = b.period;
  });
}

export function barChart(container, buckets, { valueOf, tipOf, label }) {
  const W = widthOf(container);
  const H = 240;
  const m = { l: 40, r: 8, t: 10, b: 44 };
  const svg = svgRoot(container, W, H, label);
  if (!buckets.length) return;
  const max = niceMax(Math.max(...buckets.map(valueOf)));
  const iw = W - m.l - m.r;
  const ih = H - m.t - m.b;
  const slot = iw / buckets.length;
  const bw = Math.max(1, slot - 2);
  const x = (i) => m.l + i * slot;
  const y = (v) => m.t + ih - (v / max) * ih;
  for (let t = 0; t <= 4; t++) {
    const v = (max / 4) * t;
    el('line', { x1: m.l, x2: W - m.r, y1: y(v), y2: y(v), class: t ? 'grid' : 'baseline' }, svg);
    el('text', { x: m.l - 6, y: y(v) + 4, 'text-anchor': 'end', class: 'axis-label' }, svg).textContent = Math.round(v);
  }
  buckets.forEach((b, i) => {
    const v = valueOf(b);
    if (!v) return;
    const top = y(v);
    const h = m.t + ih - top;
    const r = Math.min(4, bw / 2, h);
    // Rundade hörn bara i datats ände, rak mot baslinjen.
    const x0 = x(i);
    const d = `M${x0},${m.t + ih}V${top + r}Q${x0},${top} ${x0 + r},${top}H${x0 + bw - r}Q${x0 + bw},${top} ${x0 + bw},${top + r}V${m.t + ih}Z`;
    el('path', { d, class: 'bar s1' }, svg);
    el('rect', { x: x0 - 1, y: m.t, width: slot, height: ih, class: 'hit', 'data-tip': tipOf(b) }, svg);
  });
  xLabels(svg, buckets, x, bw, H - 26);
  formatBands(svg, buckets, x, bw, H - 18, 16);
}

// Linjediagram för andelar (0–100 %). series: [{name, cls, values: [v|null]}]
export function rateChart(container, buckets, series, { label, tipOf, minGames = 1 }) {
  const W = widthOf(container);
  const H = 260;
  const m = { l: 40, r: 90, t: 12, b: 44 };
  const svg = svgRoot(container, W, H, label);
  if (!buckets.length) return;
  const iw = W - m.l - m.r;
  const ih = H - m.t - m.b;
  const slot = iw / buckets.length;
  const x = (i) => m.l + i * slot + slot / 2;
  const y = (v) => m.t + ih - v * ih;
  for (const v of [0, 0.25, 0.5, 0.75, 1]) {
    el('line', { x1: m.l, x2: W - m.r, y1: y(v), y2: y(v), class: v === 0 ? 'baseline' : v === 0.5 ? 'grid mid' : 'grid' }, svg);
    el('text', { x: m.l - 6, y: y(v) + 4, 'text-anchor': 'end', class: 'axis-label' }, svg).textContent = `${v * 100}%`;
  }
  const labels = [];
  series.forEach((s) => {
    let d = '';
    let pen = false;
    s.values.forEach((v, i) => {
      if (v == null || (s.games && s.games[i] < minGames)) {
        pen = false;
        return;
      }
      d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`;
      pen = true;
    });
    el('path', { d, class: `line ${s.cls}` }, svg);
    s.values.forEach((v, i) => {
      if (v == null || (s.games && s.games[i] < minGames)) return;
      const lone = (i === 0 || s.values[i - 1] == null) && (i === s.values.length - 1 || s.values[i + 1] == null);
      if (lone || buckets.length <= 24) el('circle', { cx: x(i), cy: y(v), r: lone ? 3.5 : 2.5, class: `dot ${s.cls}` }, svg);
    });
    const lastIdx = s.values.findLastIndex((v, i) => v != null && !(s.games && s.games[i] < minGames));
    if (lastIdx >= 0) labels.push({ y: y(s.values[lastIdx]), text: s.name, cls: s.cls });
  });
  // Direktetiketter till höger, utan överlapp.
  labels.sort((a, b) => a.y - b.y);
  for (let i = 1; i < labels.length; i++) if (labels[i].y - labels[i - 1].y < 13) labels[i].y = labels[i - 1].y + 13;
  for (const l of labels) {
    el('line', { x1: W - m.r + 4, x2: W - m.r + 12, y1: l.y, y2: l.y, class: `key ${l.cls}` }, svg);
    el('text', { x: W - m.r + 15, y: l.y + 4, class: 'direct-label' }, svg).textContent = l.text;
  }
  // Hovring per period.
  const cross = el('line', { y1: m.t, y2: m.t + ih, class: 'crosshair', visibility: 'hidden' }, svg);
  buckets.forEach((b, i) => {
    const hit = el('rect', { x: m.l + i * slot, y: m.t, width: slot, height: ih, class: 'hit', 'data-tip': tipOf(b, i) }, svg);
    hit.addEventListener('mouseenter', () => {
      cross.setAttribute('x1', x(i));
      cross.setAttribute('x2', x(i));
      cross.setAttribute('visibility', 'visible');
    });
    hit.addEventListener('mouseleave', () => cross.setAttribute('visibility', 'hidden'));
  });
  xLabels(svg, buckets, (i) => m.l + i * slot, slot, H - 26);
  formatBands(svg, buckets, (i) => m.l + i * slot, slot, H - 18, 16);
}

// 100 %-staplar per rad, t.ex. spioner mot legosoldater per karta.
export function splitBars(container, rows, { label, nameOf, tipOf, left = (r) => r.spyWins, right = (r) => r.mercWins, cls = ['s1', 's2'] }) {
  const rowH = 26;
  const W = widthOf(container);
  const m = { l: Math.min(190, W * 0.4), r: 50, t: 4, b: 4 };
  const H = m.t + m.b + rows.length * rowH;
  const svg = svgRoot(container, W, H, label);
  const iw = W - m.l - m.r;
  rows.forEach((r, i) => {
    const y = m.t + i * rowH + 4;
    const h = rowH - 10;
    const lv = left(r);
    const rv = right(r);
    const total = lv + rv;
    el('text', { x: m.l - 8, y: y + h / 2 + 4, 'text-anchor': 'end', class: 'row-label' }, svg).textContent = nameOf(r);
    if (!total) return;
    const sw = (lv / total) * iw;
    if (lv) el('rect', { x: m.l, y, width: Math.max(0, sw - (rv ? 1 : 0)), height: h, rx: 3, class: `bar ${cls[0]}` }, svg);
    if (rv) el('rect', { x: m.l + sw + (lv ? 1 : 0), y, width: Math.max(0, iw - sw - (lv ? 1 : 0)), height: h, rx: 3, class: `bar ${cls[1]}` }, svg);
    el('text', { x: W - m.r + 6, y: y + h / 2 + 4, class: 'axis-label' }, svg).textContent = `n=${total}`;
    el('rect', { x: 0, y: y - 4, width: W, height: rowH, class: 'hit', 'data-tip': tipOf(r) }, svg);
  });
  el('line', { x1: m.l + iw / 2, x2: m.l + iw / 2, y1: 0, y2: H, class: 'grid mid' }, svg);
}
