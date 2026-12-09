// Live picture of a "Design your own cake" while the customer picks options on the order form.
// Drawn as SVG with DOM methods (no innerHTML): sponge layers in the sponge colour, the filling between
// them and on top, flour speckles, the topping, the size (width) and the message on a little topper.
// Colours are presentation only; the choices and prices come from DESIGN_OPTIONS on the server.

const NS = 'http://www.w3.org/2000/svg';

const SPONGE = {
  vanilla: '#f3d9a0', chocolate: '#6b3e26', 'red-velvet': '#a3202f', lemon: '#f2df6b', coffee: '#a87a52',
};
const FILLING = {
  'vanilla-buttercream': '#fff1d2', 'chocolate-ganache': '#4a2a1a', 'cream-cheese': '#fffaf0',
  'salted-caramel': '#c98a3c', 'strawberry-compote': '#d9475d', 'coconut-ganache': '#3b2317',
};
// Speckles baked into the sponge for the healthier flours.
const FLOUR_SPECKS = {
  'whole-wheat': '#8a5a2e', ragi: '#5a3524', oat: '#fff4dc', almond: '#fff8ea',
};
const WIDTH = { '6in': 150, '8in': 180, '10in': 210 };
// Own keys only, so a key like 'constructor' falls back like any other unknown key (PRV-BUG-02).
const lookup = (table, key) => (Object.hasOwn(table, key) ? table[key] : undefined);

function node(tag, attrs = {}, parent) {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  if (parent) parent.append(el);
  return el;
}

// Same pseudo-random numbers every time for the same seed, so the picture doesn't jump about.
function seeded(seed) {
  let s = seed;
  return () => { s = (s * 9301 + 49297) % 233280; return s / 233280; };
}

/**
 * Draws the cake into `svg` (an <svg> element, replaced contents).
 * choices: { sponge, flour, filling, topping, diet, size, message, labels } with option keys;
 * `labels` is a short text for screen readers, e.g. "Chocolate sponge, ragi flour, …".
 */
export function drawCakePreview(svg, choices) {
  const { sponge, flour, filling, topping, diet, size, message = '', labels = '' } = choices;
  svg.replaceChildren();
  svg.setAttribute('viewBox', '0 0 320 250');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', `Preview of your cake: ${labels}`.trim());

  const spongeColour = lookup(SPONGE, sponge) ?? '#f3d9a0';
  const fillColour = lookup(FILLING, filling) ?? '#fff1d2';
  const w = lookup(WIDTH, size) ?? 150;
  const cx = 160;
  const left = cx - w / 2;
  const layerH = 32;
  const fillH = 9;
  const bottom = 206;
  const top = bottom - (layerH * 3 + fillH * 2);
  const ry = Math.round(w * 0.13);

  // Plate and shadow
  node('ellipse', { cx, cy: bottom + 12, rx: w / 2 + 34, ry: 15, fill: '#000', opacity: 0.08 }, svg);
  node('ellipse', { cx, cy: bottom + 4, rx: w / 2 + 28, ry: 13, fill: '#ffffff', stroke: '#ecdcd4' }, svg);

  // Body: sponge layers with filling between (drawn bottom-up), then the rounded bottom edge.
  node('ellipse', { cx, cy: bottom, rx: w / 2, ry, fill: spongeColour, class: 'preview-sponge' }, svg);
  let y = bottom;
  for (let i = 0; i < 3; i++) {
    y -= layerH;
    node('rect', { x: left, y, width: w, height: layerH, fill: spongeColour, class: 'preview-sponge' }, svg);
    if (i < 2) {
      y -= fillH;
      node('rect', { x: left, y, width: w, height: fillH, fill: fillColour, class: 'preview-filling' }, svg);
    }
  }
  // Soft shading on the sides so it reads as round.
  node('rect', { x: left, y: top, width: w * 0.12, height: bottom - top, fill: '#000', opacity: 0.07 }, svg);
  node('rect', { x: left + w * 0.88, y: top, width: w * 0.12, height: bottom - top, fill: '#000', opacity: 0.1 }, svg);

  // Flour speckles in the sponge layers.
  if (lookup(FLOUR_SPECKS, flour)) {
    const rand = seeded(7);
    const specks = node('g', { fill: FLOUR_SPECKS[flour], opacity: 0.85, class: 'preview-flour' }, svg);
    for (let i = 0; i < Math.round(w / 3); i++) {
      const layer = Math.floor(rand() * 3);
      const ly = bottom - layerH * (layer + 1) - fillH * layer;
      node('circle', { cx: left + 6 + rand() * (w - 12), cy: ly + 4 + rand() * (layerH - 8), r: 1.2 + rand() * 0.8 }, specks);
    }
  }

  // Top, frosted with the filling, and a drip of it over the front edge.
  node('ellipse', { cx, cy: top, rx: w / 2, ry, fill: fillColour, class: 'preview-top' }, svg);
  const drip = node('g', { fill: fillColour, class: 'preview-drip' }, svg);
  const rand = seeded(3);
  for (let i = 0; i < 7; i++) {
    const x = left + 10 + (i / 6) * (w - 20);
    const edge = top + ry * Math.sqrt(Math.max(0, 1 - ((x - cx) / (w / 2)) ** 2));
    node('rect', { x: x - 5, y: edge - 4, width: 10, height: 8 + rand() * 16, rx: 5 }, drip);
  }

  // Topping on the top surface.
  const t = node('g', { class: `preview-topping preview-topping-${topping}` }, svg);
  const spots = (n, seed) => {
    const r = seeded(seed);
    return Array.from({ length: n }, () => {
      const a = r() * Math.PI * 2;
      const d = Math.sqrt(r()) * 0.8;
      return [cx + Math.cos(a) * d * (w / 2), top + Math.sin(a) * d * ry];
    });
  };
  if (topping === 'fresh-fruit') {
    spots(12, 11).forEach(([x, py], i) => {
      const colour = ['#c62f3e', '#3b4f9c', '#d94b5e', '#7a2b6e'][i % 4];
      node('circle', { cx: x, cy: py - 3, r: 5, fill: colour }, t);
      node('circle', { cx: x - 1.5, cy: py - 4.5, r: 1.3, fill: '#fff', opacity: 0.6 }, t);
    });
    node('path', { d: `M${cx - 6} ${top - 10} q6 -10 12 0 q-6 6 -12 0 z`, fill: '#4c8a3f' }, t);
  } else if (topping === 'dark-chocolate') {
    spots(16, 13).forEach(([x, py], i) => {
      node('rect', { x: x - 6, y: py - 3, width: 12, height: 3.5, rx: 1.75, fill: i % 2 ? '#3a2014' : '#5a3524',
        transform: `rotate(${(i * 37) % 180 - 90} ${x} ${py})` }, t);
    });
  } else if (topping === 'sprinkles') {
    spots(34, 17).forEach(([x, py], i) => {
      node('rect', { x: x - 3, y: py - 1, width: 6, height: 2, rx: 1,
        fill: ['#e94f64', '#f6c445', '#4fb0e0', '#6cc070', '#b673d6'][i % 5],
        transform: `rotate(${(i * 53) % 180} ${x} ${py})` }, t);
    });
  } else if (topping === 'toasted-almonds') {
    spots(14, 19).forEach(([x, py], i) => {
      node('ellipse', { cx: x, cy: py - 1, rx: 5, ry: 2.6, fill: '#e8c79a', stroke: '#b5895a', 'stroke-width': 0.8,
        transform: `rotate(${(i * 41) % 180} ${x} ${py})` }, t);
    });
  }

  // Message on a little topper sign above the cake.
  const text = message.trim();
  if (text) {
    const chars = [...text]; // counted by code point, so an emoji is never cut in half (PRV-BUG-01)
    const shown = chars.length > 22 ? `${chars.slice(0, 21).join('')}…` : text;
    const signW = Math.min(240, 24 + shown.length * 7.2);
    node('line', { x1: cx - signW / 4, y1: top - 4, x2: cx - signW / 4, y2: top - 40, stroke: '#b5895a', 'stroke-width': 2 }, svg);
    node('line', { x1: cx + signW / 4, y1: top - 4, x2: cx + signW / 4, y2: top - 40, stroke: '#b5895a', 'stroke-width': 2 }, svg);
    node('rect', { x: cx - signW / 2, y: top - 62, width: signW, height: 26, rx: 13, fill: '#fff', stroke: '#c2546f' }, svg);
    const label = node('text', { x: cx, y: top - 44, 'text-anchor': 'middle', 'font-size': 13, fill: '#9e3f57',
      'font-family': "'Playfair Display', Georgia, serif", 'font-style': 'italic', class: 'preview-message' }, svg);
    label.textContent = shown;
  }

  // Vegan / eggless label under the plate.
  if (diet === 'vegan' || diet === 'eggless') {
    const tag = node('text', { x: cx, y: 244, 'text-anchor': 'middle', 'font-size': 13, 'font-weight': 700,
      fill: diet === 'vegan' ? '#1e6b3a' : '#7a5a2e', class: 'preview-diet' }, svg);
    tag.textContent = diet === 'vegan' ? '🌱 Vegan' : 'Eggless';
  }
}
