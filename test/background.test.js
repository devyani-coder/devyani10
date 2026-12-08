// Site background (test cycle 2026-12-08, updated for the bakery redraw the same day): public/images/pattern.svg
// (a faint 280×280 tile of hand-drawn bakery items in cocoa brown #8b5e3c) and the last `body` / `.site-header`
// rules in public/styles.css (honey glow top-right, rose glow bottom-left over the tiled pattern, solid --bg
// fallback, header at 0.92 white with a blur). Case IDs match docs/test-reports/2026-12-08-site-background.md
// and docs/test-reports/2026-12-08-cake-photos-bakery-background.md. The app runs on a random port with an in-memory
// database; data/cakes.db is never touched.
import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { openDb } from '../src/db.js';
import { createApp } from '../src/app.js';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
const SVG_PATH = 'public/images/pattern.svg';
const SVG_URL = '/images/pattern.svg';
const svg = read(SVG_PATH);
const css = read('public/styles.css');
const MAX_SVG_BYTES = 4096;
const COCOA = '#8b5e3c'; // the one colour the tile draws in
const TILE = 280;
const MAX_OPACITY = 0.15; // "faint": nothing in the tile may be drawn stronger than this
const MIN_CONTRAST = 4.5; // WCAG AA for normal text
const PASSWORD = 'test-admin-pw';

// ---------------------------------------------------------------- tiny XML parser (well-formedness)
// Enough XML for a hand-written SVG: elements, quoted attributes, comments, text. Throws on anything else.
function parseXml(src) {
  let s = src.replace(/^﻿/, '').replace(/^<\?xml[^?]*\?>/, '');
  if (/<!DOCTYPE|<!ENTITY|<!\[CDATA\[|<\?/i.test(s)) throw new Error('DOCTYPE, ENTITY, CDATA or processing instruction not allowed');
  const root = { name: '#root', attrs: {}, children: [], parent: null };
  const stack = [root];
  const tagRe = /<!--([\s\S]*?)-->|<(\/?)([A-Za-z_][\w:.-]*)((?:\s+[A-Za-z_][\w:.-]*\s*=\s*(?:"[^"<]*"|'[^'<]*'))*)\s*(\/?)>/y;
  let i = 0;
  const checkText = (text) => {
    if (text.includes('<') || text.includes('>')) throw new Error(`stray angle bracket near ${JSON.stringify(text.slice(0, 30))}`);
    for (const m of text.matchAll(/&([^;\s]*);?/g)) {
      if (!/^&(amp|lt|gt|quot|apos|#\d+|#x[0-9a-f]+);$/i.test(m[0])) throw new Error(`bad entity ${m[0]}`);
    }
  };
  while (i < s.length) {
    const next = s.indexOf('<', i);
    const text = s.slice(i, next === -1 ? s.length : next);
    checkText(text);
    if (text.trim() && stack.length === 1) throw new Error('text outside the root element');
    if (next === -1) break;
    tagRe.lastIndex = next;
    const m = tagRe.exec(s);
    if (!m) throw new Error(`malformed tag at offset ${next}`);
    i = tagRe.lastIndex;
    if (m[1] !== undefined) {
      if (m[1].includes('--') || m[1].endsWith('-')) throw new Error('"--" inside a comment');
      continue;
    }
    const [, , close, name, attrText, selfClose] = m;
    if (close) {
      if (attrText.trim() || selfClose) throw new Error(`bad closing tag </${name}>`);
      const open = stack.pop();
      if (open.name !== name) throw new Error(`</${name}> closes <${open.name}>`);
      continue;
    }
    const attrs = {};
    for (const a of attrText.matchAll(/([A-Za-z_][\w:.-]*)\s*=\s*("([^"]*)"|'([^']*)')/g)) {
      if (a[1] in attrs) throw new Error(`duplicate attribute ${a[1]} on <${name}>`);
      const v = a[3] ?? a[4];
      checkText(v);
      attrs[a[1]] = v;
    }
    const parent = stack[stack.length - 1];
    if (parent === root && root.children.length) throw new Error('more than one root element');
    const node = { name, attrs, children: [], parent };
    parent.children.push(node);
    if (!selfClose) stack.push(node);
  }
  if (stack.length !== 1) throw new Error(`<${stack[stack.length - 1].name}> is never closed`);
  if (root.children.length !== 1) throw new Error('no root element');
  return root.children[0];
}
const allNodes = (n) => [n, ...n.children.flatMap(allNodes)];
const svgRoot = parseXml(svg);
const nodes = allNodes(svgRoot);
const drawn = nodes.filter((n) => ['path', 'circle', 'ellipse', 'rect', 'line', 'polyline', 'polygon'].includes(n.name));
const num = (v, fallback = 1) => (v === undefined ? fallback : Number(v));
// Effective opacity of a drawn element: product of opacity (and fill/stroke-opacity) up the tree.
function effectiveOpacity(n, kind) {
  let o = 1;
  for (let p = n; p; p = p.parent) o *= num(p.attrs.opacity) * num(p.attrs[`${kind}-opacity`]);
  return o;
}
const inherited = (n, attr) => { for (let p = n; p; p = p.parent) if (p.attrs[attr] !== undefined) return p.attrs[attr]; return undefined; };

// Absolute points (incl. control points) of a path using M L H V Q C Z and their lower-case forms.
function pathPoints(d) {
  const toks = d.match(/[a-zA-Z]|-?\d*\.?\d+(?:e-?\d+)?/g);
  const pts = [];
  let x = 0, y = 0, sx = 0, sy = 0, cmd = null, k = 0;
  const n = () => Number(toks[k++]);
  while (k < toks.length) {
    if (/[a-zA-Z]/.test(toks[k])) cmd = toks[k++];
    const rel = cmd === cmd.toLowerCase();
    switch (cmd.toUpperCase()) {
      case 'M': case 'L': { const a = n(), b = n(); x = rel ? x + a : a; y = rel ? y + b : b; if (cmd.toUpperCase() === 'M') { sx = x; sy = y; cmd = rel ? 'l' : 'L'; } break; }
      case 'H': { const a = n(); x = rel ? x + a : a; break; }
      case 'V': { const a = n(); y = rel ? y + a : a; break; }
      case 'Q': { const cx = n(), cy = n(), a = n(), b = n(); pts.push([rel ? x + cx : cx, rel ? y + cy : cy]); x = rel ? x + a : a; y = rel ? y + b : b; break; }
      case 'C': { const c = [n(), n(), n(), n()], a = n(), b = n(); pts.push([rel ? x + c[0] : c[0], rel ? y + c[1] : c[1]], [rel ? x + c[2] : c[2], rel ? y + c[3] : c[3]]); x = rel ? x + a : a; y = rel ? y + b : b; break; }
      case 'Z': x = sx; y = sy; break;
      default: throw new Error(`path command ${cmd} not handled by this test`);
    }
    pts.push([x, y]);
  }
  return pts;
}

// transform="rotate(a cx cy)" is the only transform the tile may use (BG-SVG-N-04); apply it (and any on
// parent groups) so the seam check sees where a mark really lands.
const parseRotate = (t) => { const m = t.match(/^\s*rotate\(\s*(-?[\d.]+)(?:[\s,]+(-?[\d.]+)[\s,]+(-?[\d.]+))?\s*\)\s*$/); return m && { a: +m[1], cx: +(m[2] ?? 0), cy: +(m[3] ?? 0) }; };
const rotate = ([x, y], { a, cx, cy }) => { const r = (a * Math.PI) / 180; const dx = x - cx, dy = y - cy; return [cx + dx * Math.cos(r) - dy * Math.sin(r), cy + dx * Math.sin(r) + dy * Math.cos(r)]; };
const placed = (n, p) => { for (let q = n; q; q = q.parent) if (q.attrs.transform) p = rotate(p, parseRotate(q.attrs.transform)); return p; };
// Points that bound a drawn element after its transforms, and how far the drawing reaches beyond each point.
// (Bezier curves stay inside their control points, so checking those is enough.)
function bounds(n) {
  const a = n.attrs;
  if (n.name === 'path') return pathPoints(a.d).map((p) => ({ p: placed(n, p), r: 0 }));
  if (n.name === 'circle') return [{ p: placed(n, [+a.cx, +a.cy]), r: +a.r }];
  if (n.name === 'rect') { const x = +a.x, y = +a.y, w = +a.width, h = +a.height; return [[x, y], [x + w, y], [x, y + h], [x + w, y + h]].map((p) => ({ p: placed(n, p), r: 0 })); }
  return assert.fail(`no bounds check for <${n.name}>`);
}

// ---------------------------------------------------------------- CSS helpers
const rulesOf = (selector) => [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
  .filter((m) => m[1].replace(/\/\*[\s\S]*?\*\//g, '').trim() === selector)
  .map((m) => Object.fromEntries(m[2].replace(/\/\*[\s\S]*?\*\//g, '').split(';').map((d) => d.trim()).filter(Boolean)
    .map((d) => { const c = d.indexOf(':'); return [d.slice(0, c).trim(), d.slice(c + 1).replace(/\s+/g, ' ').trim()]; })));
const lastBody = rulesOf('body').at(-1);
const lastHeader = rulesOf('.site-header').at(-1);
const rootVars = Object.fromEntries([...rulesOf(':root')[0] ? Object.entries(rulesOf(':root')[0]) : []].filter(([k]) => k.startsWith('--')));
const splitLayers = (v) => { const out = []; let depth = 0, cur = ''; for (const ch of v) { if (ch === '(') depth++; if (ch === ')') depth--; if (ch === ',' && !depth) { out.push(cur.trim()); cur = ''; } else cur += ch; } out.push(cur.trim()); return out; };

// ---------------------------------------------------------------- colour maths (WCAG 2.x)
const hex = (s) => { const h = s.replace('#', ''); const f = h.length === 3 ? [...h].map((c) => c + c).join('') : h; return [0, 2, 4].map((i) => parseInt(f.slice(i, i + 2), 16)); };
const over = (base, top, a) => base.map((v, i) => v * (1 - a) + top[i] * a);
const lum = (c) => { const [r, g, b] = c.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contrast = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const rgba = (s) => { const m = s.match(/rgba\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*([\d.]+)\s*\)/); return m && { rgb: [+m[1], +m[2], +m[3]], a: +m[4] }; };

// Darkest page background a text line can sit on: --bg, then the strongest pattern mark, then both glows at
// full strength (CSS paints the first layer on top, so the pattern is painted first and glow 1 last).
function worstBackground() {
  const layers = splitLayers(lastBody['background-image']);
  let c = hex(rootVars['--bg']);
  let strongest = { a: 0, rgb: [0, 0, 0] };
  for (const n of drawn) {
    for (const kind of ['stroke', 'fill']) {
      const paint = inherited(n, kind) ?? (kind === 'fill' ? '#000000' : 'none');
      if (paint === 'none') continue;
      const a = effectiveOpacity(n, kind);
      if (a > strongest.a) strongest = { a, rgb: hex(paint) };
    }
  }
  c = over(c, strongest.rgb, strongest.a);
  for (const layer of layers.slice(0, -1).reverse()) { const g = rgba(layer); c = over(c, g.rgb, g.a); }
  return c;
}

// The glows as real radial gradients: "radial-gradient(RXpx RYpx at PX% PY%, rgba(...), transparent S%)" on the
// body box (w × h). Alpha falls linearly from the centre to S% of the ellipse radius.
const glowLayers = splitLayers(lastBody['background-image']).slice(0, -1).map((layer) => {
  const m = layer.match(/^radial-gradient\((\d+)px (\d+)px at (\d+)% (\d+)%, (rgba\([^)]*\)), transparent (\d+)%\)$/);
  assert.ok(m, `glow layer not in the expected form: ${layer}`);
  const [rx, ry, px, py, stop] = [m[1], m[2], m[3], m[4], m[6]].map(Number);
  const { rgb, a } = rgba(m[5]);
  return { rgb, alphaAt: (x, y, w, h) => { const d = Math.hypot((x - (w * px) / 100) / rx, (y - (h * py) / 100) / ry); return d >= stop / 100 ? 0 : a * (1 - d / (stop / 100)); } };
});
const SIZES = [320, 375, 414, 480, 768, 1024, 1280, 1920].flatMap((w) => [600, 800, 1200, 3000].map((h) => [w, h]));
// Darkest real spot for a text colour: strongest pattern mark, then both glows as they really are at each point.
function realWorst(text) {
  const mark = drawn.flatMap((n) => ['stroke', 'fill'].map((kind) => {
    const paint = inherited(n, kind) ?? (kind === 'fill' ? '#000000' : 'none');
    return paint === 'none' ? null : { rgb: hex(paint), a: effectiveOpacity(n, kind) };
  })).filter(Boolean).sort((p, q) => q.a - p.a)[0];
  const under = over(hex(rootVars['--bg']), mark.rgb, mark.a);
  let worst = { ratio: Infinity, at: '' };
  for (const [w, h] of SIZES) {
    for (let x = 0; x <= w; x += w / 60) for (let y = 0; y <= h; y += h / 60) {
      let c = under;
      for (const g of [...glowLayers].reverse()) c = over(c, g.rgb, g.alphaAt(x, y, w, h));
      const ratio = contrast(text, c);
      if (ratio < worst.ratio) worst = { ratio, at: `${Math.round(x)},${Math.round(y)} on ${w}×${h}` };
    }
  }
  return worst;
}

// ---------------------------------------------------------------- app on a random port
let server, base;
before(async () => {
  const app = createApp({ db: openDb(':memory:'), adminPassword: PASSWORD });
  await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => new Promise((resolve) => server.close(resolve)));
const get = (path, opts = {}) => fetch(`${base}${path}`, { redirect: 'manual', signal: AbortSignal.timeout(5000), ...opts });
const assertNoFraming = (res) => {
  assert.equal(res.headers.get('x-frame-options'), 'DENY');
  assert.equal(res.headers.get('content-security-policy'), "frame-ancestors 'none'");
};

// ================================================================ the SVG tile
describe('BG-SVG public/images/pattern.svg', () => {
  test('BG-SVG-P-01 is well-formed XML with one <svg> root in the SVG namespace', () => {
    assert.equal(svgRoot.name, 'svg');
    assert.equal(svgRoot.attrs.xmlns, 'http://www.w3.org/2000/svg');
  });

  test(`BG-SVG-P-02 is a ${TILE}×${TILE} tile (width, height and viewBox agree)`, () => {
    assert.equal(svgRoot.attrs.width, String(TILE));
    assert.equal(svgRoot.attrs.height, String(TILE));
    assert.equal(svgRoot.attrs.viewBox, `0 0 ${TILE} ${TILE}`);
  });

  test(`BG-SVG-P-03 draws only in cocoa brown (${COCOA}) and has a transparent background`, () => {
    assert.ok(drawn.length >= 20, `the tile draws the bakery items (${drawn.length} marks)`);
    for (const n of drawn) {
      const stroke = inherited(n, 'stroke') ?? 'none';
      assert.ok(stroke === 'none' || stroke.toLowerCase() === COCOA, `${n.name} stroke ${stroke}`);
      const fill = inherited(n, 'fill');
      assert.ok(fill === 'none' || fill?.toLowerCase() === COCOA, `${n.name} fill ${fill}`);
    }
    // Rects are only small outlines (rolling pin, whisk handle): none filled, none anywhere near tile size.
    for (const r of drawn.filter((n) => n.name === 'rect')) {
      assert.equal(inherited(r, 'fill'), 'none');
      assert.ok(+r.attrs.width <= TILE / 4 && +r.attrs.height <= TILE / 4, `rect ${r.attrs.width}×${r.attrs.height}`);
    }
    assert.equal(svgRoot.attrs.style, undefined);
    assert.equal(svgRoot.attrs.fill, undefined);
  });

  test('BG-SVG-P-04 every element is a known, harmless SVG drawing element', () => {
    const allowed = new Set(['svg', 'g', 'path', 'circle', 'rect']);
    for (const n of nodes) assert.ok(allowed.has(n.name), `<${n.name}> not expected`);
  });

  test('BG-SVG-N-01 contains no <script>, event handlers, <foreignObject>, <style> or links', () => {
    assert.doesNotMatch(svg, /<\s*script/i);
    assert.doesNotMatch(svg, /<\s*foreignObject/i);
    assert.doesNotMatch(svg, /<\s*(style|a|use|image|iframe|object|embed|animate|set)\b/i);
    assert.doesNotMatch(svg, /\son[a-z]+\s*=/i);
    for (const n of nodes) for (const k of Object.keys(n.attrs)) assert.ok(!/^on/i.test(k), `${k} on <${n.name}>`);
  });

  test('BG-SVG-N-02 references nothing outside the file (no href, url(), http, data: or javascript:)', () => {
    assert.doesNotMatch(svg, /href\s*=/i);
    assert.doesNotMatch(svg, /url\s*\(/i);
    assert.doesNotMatch(svg, /javascript:|data:|https?:\/\/(?!www\.w3\.org\/2000\/svg")/i);
    assert.doesNotMatch(svg, /@import/i);
  });

  test('BG-SVG-N-03 the well-formedness check really rejects broken XML (guards the parser itself)', () => {
    for (const bad of [
      '<svg><g></svg>', '<svg><path d="M0 0"></svg>', '<svg a=1></svg>', '<svg a="1" a="2"/>',
      '<svg/><svg/>', 'x<svg/>', '<svg>&nbsp;</svg>', '<!DOCTYPE svg [<!ENTITY x "y">]><svg/>', '<svg><!-- a -- b --></svg>',
    ]) assert.throws(() => parseXml(bad), undefined, bad);
    assert.equal(parseXml('<svg a="1"><g/><!-- ok --></svg>').name, 'svg');
  });

  test(`BG-SVG-B-01 is small: under ${MAX_SVG_BYTES} bytes on disk`, () => {
    const size = statSync(new URL(`../${SVG_PATH}`, import.meta.url)).size;
    assert.ok(size > 0 && size < MAX_SVG_BYTES, `${size} bytes`);
  });

  test(`BG-SVG-B-02 stays faint: every mark is drawn at opacity > 0 and ≤ ${MAX_OPACITY}`, () => {
    for (const n of drawn) {
      for (const kind of ['stroke', 'fill']) {
        const paint = inherited(n, kind) ?? (kind === 'fill' ? '#000' : 'none');
        if (paint === 'none') continue;
        const o = effectiveOpacity(n, kind);
        assert.ok(o > 0 && o <= MAX_OPACITY, `${n.name} ${kind} opacity ${o}`);
      }
    }
    // The shipped range from the change description.
    const groupOpacities = nodes.filter((n) => n.attrs.opacity).map((n) => Number(n.attrs.opacity));
    assert.deepEqual(groupOpacities, [0.14, 0.10]);
  });

  test(`BG-SVG-E-01 every mark (after its rotation) stays inside the ${TILE}×${TILE} tile, so nothing is cut off at the seams`, () => {
    const tile = Number(svgRoot.attrs.width);
    for (const n of drawn) {
      const stroke = inherited(n, 'stroke');
      const half = stroke === undefined || stroke === 'none' ? 0 : num(inherited(n, 'stroke-width'), 1) / 2;
      for (const { p: [x, y], r } of bounds(n)) {
        const m = r + half;
        assert.ok(x - m >= 0 && x + m <= tile && y - m >= 0 && y + m <= tile, `${n.name} point ${x.toFixed(1)},${y.toFixed(1)}`);
      }
    }
  });

  test('BG-SVG-E-02 the path reader used by BG-SVG-E-01 handles relative commands correctly', () => {
    assert.deepEqual(pathPoints('M10 10 l5 5 v10 h-3 q1 2 3 4 z'), [[10, 10], [15, 15], [15, 25], [12, 25], [13, 27], [15, 29], [10, 10]]);
    assert.deepEqual(pathPoints('M0 0 L1 1 2 2'), [[0, 0], [1, 1], [2, 2]]);
    assert.deepEqual(pathPoints('M10 10 C0 0 20 0 30 10 c1 1 2 2 3 3'), [[10, 10], [0, 0], [20, 0], [30, 10], [31, 11], [32, 12], [33, 13]]);
    const q = (p) => p.map((v) => Math.round(v * 1000) / 1000 || 0);
    assert.deepEqual(q(rotate([10, 0], parseRotate('rotate(90)'))), [0, 10]);
    assert.deepEqual(q(rotate([12, 10], parseRotate('rotate(-90 10 10)'))), [10, 8]);
    // A mark rotated past the edge is caught: the rolling pin's far handle turned 90° about the pin's centre lands lower down.
    const pin = parseXml('<svg><g transform="rotate(90 240 110)"><rect x="268" y="107" width="6" height="6" rx="3"/></g></svg>');
    assert.ok(bounds(pin.children[0].children[0]).some(({ p: [, y] }) => y > 140));
  });

  test('BG-SVG-N-04 the only transform used is rotate(), so the seam check (BG-SVG-E-01) sees every mark where it is drawn', () => {
    const transformed = nodes.filter((n) => n.attrs.transform !== undefined);
    assert.ok(transformed.length >= 1);
    for (const n of transformed) assert.ok(parseRotate(n.attrs.transform), `<${n.name} transform="${n.attrs.transform}">`);
    for (const bad of ['translate(10 0)', 'scale(2)', 'matrix(1 0 0 1 0 0)', 'rotate(10) translate(5)', 'skewX(5)']) assert.equal(parseRotate(bad), null, bad);
  });
});

// ================================================================ served by the app
describe('BG-SRV pattern and stylesheet served by the app', () => {
  test('BG-SRV-P-01 GET /images/pattern.svg → 200 image/svg+xml, same bytes as the file, anti-framing headers', async () => {
    const res = await get(SVG_URL);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type'), /^image\/svg\+xml\b/);
    assertNoFraming(res);
    assert.equal(await res.text(), svg);
  });

  test('BG-SRV-P-02 GET /styles.css → 200 text/css with the anti-framing headers and the pattern rule', async () => {
    const res = await get('/styles.css');
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type'), /^text\/css\b/);
    assertNoFraming(res);
    assert.ok((await res.text()).includes(`url('${SVG_URL}')`));
  });

  test('BG-SRV-E-01 HEAD /images/pattern.svg → 200 with headers and no body', async () => {
    const res = await get(SVG_URL, { method: 'HEAD' });
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type'), /^image\/svg\+xml\b/);
    assertNoFraming(res);
    assert.equal(await res.text(), '');
  });

  for (const path of ['/pattern.svg', '/images/pattern', '/images/pattern.svgz', '/images/pattern.svg/', '/images/', '/images']) {
    test(`BG-SRV-N-01 mistyped path ${path} → 404 with the anti-framing headers, no redirect`, async () => {
      const res = await get(path);
      assert.equal(res.status, 404);
      assertNoFraming(res);
      await res.arrayBuffer();
    });
  }

  for (const method of ['POST', 'PUT', 'DELETE']) {
    test(`BG-SRV-N-02 ${method} /images/pattern.svg is not accepted (404, file unchanged)`, async () => {
      const res = await get(SVG_URL, { method, headers: { 'content-type': 'image/svg+xml' }, body: method === 'DELETE' ? undefined : '<svg/>' });
      assert.equal(res.status, 404);
      assertNoFraming(res);
      await res.arrayBuffer();
      assert.equal(read(SVG_PATH), svg);
    });
  }
});

// ================================================================ the CSS
describe('BG-CSS background and header rules in public/styles.css', () => {
  test('BG-CSS-P-01 body has three layers: honey glow top-right, rose glow bottom-left, then the tiled pattern', () => {
    const layers = splitLayers(lastBody['background-image']);
    assert.equal(layers.length, 3);
    assert.equal(layers[0], 'radial-gradient(900px 520px at 100% 0%, rgba(214, 160, 92, 0.12), transparent 65%)');
    assert.equal(layers[1], 'radial-gradient(800px 480px at 0% 100%, rgba(194, 84, 111, 0.06), transparent 65%)');
    assert.equal(layers[2], `url('${SVG_URL}')`);
    assert.deepEqual(splitLayers(lastBody['background-repeat']), ['no-repeat', 'no-repeat', 'repeat']);
  });

  test('BG-CSS-P-02 the pattern layer is tiled at the SVG\'s own size (280px 280px)', () => {
    const sizes = splitLayers(lastBody['background-size']);
    assert.deepEqual(sizes, ['auto', 'auto', `${svgRoot.attrs.width}px ${svgRoot.attrs.height}px`]);
  });

  test('BG-CSS-P-03 styles.css references exactly that file, once, and no other url()', () => {
    const urls = [...css.matchAll(/url\(\s*(['"]?)([^'")]+)\1\s*\)/g)].map((m) => m[2]);
    assert.deepEqual(urls, [SVG_URL]);
  });

  test('BG-CSS-P-04 a solid background-color fallback (--bg) is kept on body and on :root', () => {
    assert.equal(lastBody['background-color'], 'var(--bg)');
    assert.match(rootVars['--bg'], /^#[0-9a-f]{6}$/i);
    assert.equal(rulesOf(':root')[0].background, 'var(--bg)');
  });

  test('BG-CSS-P-05 the sticky header is white at least 0.9 opaque, with a blur', () => {
    const bg = rgba(lastHeader.background);
    assert.deepEqual(bg.rgb, [255, 255, 255]);
    assert.ok(bg.a >= 0.9 && bg.a <= 1, `alpha ${bg.a}`);
    assert.match(lastHeader['backdrop-filter'], /^blur\(\d+px\)$/);
    assert.ok(rulesOf('.site-header').some((r) => r.position === 'sticky'));
  });

  test('BG-CSS-B-01 the glows are faint: each colour stop at most 0.12 alpha and fades to transparent', () => {
    for (const layer of splitLayers(lastBody['background-image']).slice(0, 2)) {
      const g = rgba(layer);
      assert.ok(g.a > 0 && g.a <= 0.12, `alpha ${g.a}`);
      assert.match(layer, /transparent \d+%\)$/);
    }
  });

  test('BG-CSS-N-01 no rule after the pattern rule resets body background, and the shorthand is not used in it', () => {
    const at = css.lastIndexOf(`url('${SVG_URL}')`);
    assert.doesNotMatch(css.slice(at), /\bbody\s*\{[^}]*background(-image)?\s*:/);
    assert.equal(lastBody.background, undefined);
  });

  test('BG-CSS-E-01 cards and panels stay solid white (--surface)', () => {
    for (const sel of ['.cake-card', '.faq', '.review', '.contact-item', '.menu-panel']) {
      const rules = rulesOf(sel);
      assert.ok(rules.length, sel);
      assert.equal(rules.findLast((r) => r.background)?.background, 'var(--surface)', sel);
    }
  });

  test('BG-CSS-E-02 the menu panel is position: absolute, not fixed (backdrop-filter makes the header the box for fixed children)', () => {
    for (const r of rulesOf('.menu-panel')) assert.notEqual(r.position, 'fixed');
    assert.equal(rulesOf('.menu-panel')[0].position, 'absolute');
  });

  test('BG-CSS-E-03 dark-mode browsers: text and background colours are both set, and no dark-scheme block half-applies', () => {
    const root = rulesOf(':root')[0];
    assert.equal(root.color, 'var(--text)');
    assert.equal(root.background, 'var(--bg)');
    assert.doesNotMatch(css, /prefers-color-scheme/);
    assert.doesNotMatch(css, /color-scheme\s*:\s*[^;]*dark/);
  });
});

// ================================================================ contrast
describe('BG-CON text contrast on the patterned page background', () => {
  const worst = worstBackground();

  for (const [id, name, varName] of [['01', 'body text', '--text'], ['02', 'muted text', '--muted']]) {
    // Muted text failed this (3.81:1) with the old --muted #7a6660; regression test for BG-BUG-01 (case BG-CON-P-02).
    test(`BG-CON-P-${id} ${name} (${varName}) is at least ${MIN_CONTRAST}:1 on the darkest spot of the background`, () => {
      const ratio = contrast(hex(rootVars[varName]), worst);
      assert.ok(ratio >= MIN_CONTRAST, `${varName} ${rootVars[varName]} on rgb(${worst.map(Math.round)}) = ${ratio.toFixed(2)}:1`);
    });
    test(`BG-CON-B-${id} ${name} (${varName}) is also at least ${MIN_CONTRAST}:1 on plain --bg and on white cards`, () => {
      assert.ok(contrast(hex(rootVars[varName]), hex(rootVars['--bg'])) >= MIN_CONTRAST);
      assert.ok(contrast(hex(rootVars[varName]), hex(rootVars['--surface'])) >= MIN_CONTRAST);
    });
  }

  // Link colour. On the strict worst case above (both glows at full strength on one spot) it is 4.41:1 with the
  // bakery background (4.49:1 with the old one), but the glows sit in opposite corners and only meet, faintly,
  // on small screens (BG-CON-E-02), so the real darkest spot is the honey corner over a pattern line.
  test(`BG-CON-P-03 link colour (--accent-dark) is at least ${MIN_CONTRAST}:1 on the darkest real spot of the background`, () => {
    const { ratio, at } = realWorst(hex(rootVars['--accent-dark']));
    assert.ok(ratio >= MIN_CONTRAST, `--accent-dark ${rootVars['--accent-dark']} = ${ratio.toFixed(2)}:1 at ${at}`);
  });
  test(`BG-CON-B-03 link colour (--accent-dark) is also at least ${MIN_CONTRAST}:1 on plain --bg and on white cards`, () => {
    assert.ok(contrast(hex(rootVars['--accent-dark']), hex(rootVars['--bg'])) >= MIN_CONTRAST);
    assert.ok(contrast(hex(rootVars['--accent-dark']), hex(rootVars['--surface'])) >= MIN_CONTRAST);
  });

  test('BG-CON-E-02 where the glows meet (small screens) they are weaker than the honey glow alone in its corner (320–1920 px wide, 600–3000 px tall)', () => {
    const under = over(hex(rootVars['--bg']), hex(COCOA), 0.14);
    const honeyCorner = lum(over(under, glowLayers[0].rgb, 0.12));
    let overlaps = 0;
    for (const [w, h] of SIZES) {
      for (let x = 0; x <= w; x += w / 60) for (let y = 0; y <= h; y += h / 60) {
        const [a0, a1] = glowLayers.map((g) => g.alphaAt(x, y, w, h));
        if (a0 && a1) overlaps++;
        const c = over(over(under, glowLayers[1].rgb, a1), glowLayers[0].rgb, a0);
        assert.ok(lum(c) >= honeyCorner, `darker than the honey corner at ${Math.round(x)},${Math.round(y)} on ${w}×${h}`);
      }
    }
    assert.ok(overlaps > 0, 'the sample grid does reach the overlap on a 320×600 page');
    // Sanity: each glow is at full strength in its own corner.
    assert.equal(glowLayers[0].alphaAt(1280, 0, 1280, 900), 0.12);
    assert.equal(glowLayers[1].alphaAt(0, 900, 1280, 900), 0.06);
  });

  test('BG-CON-E-01 the worst-case background really is darker than --bg (the calculation uses all layers)', () => {
    const bg = hex(rootVars['--bg']);
    assert.ok(lum(worst) < lum(bg));
    assert.ok(contrast(hex('#000000'), hex('#ffffff')) > 20.9 && contrast(hex('#777777'), hex('#ffffff')) < 4.5);
  });
});

// ================================================================ pages link styles.css
const PUBLIC_PAGES = readdirSync(new URL('../public/', import.meta.url)).filter((f) => f.endsWith('.html')).sort();
const ADMIN_VIEWS = readdirSync(new URL('../views/', import.meta.url)).filter((f) => f.endsWith('.html')).sort();
const LINK = '<link rel="stylesheet" href="/styles.css">';
const ADMIN_ROUTES = { 'admin.html': '/admin', 'admin-cakes.html': '/admin/cakes', 'admin-customers.html': '/admin/customers', 'admin-reviews.html': '/admin/reviews' };

describe('BG-PG every page uses styles.css (and so gets the background)', () => {
  test('BG-PG-P-01 the page lists are what we expect (guard: a new page must be added here)', () => {
    assert.equal(PUBLIC_PAGES.length, 13);
    assert.deepEqual(ADMIN_VIEWS, Object.keys(ADMIN_ROUTES).sort());
  });

  for (const page of PUBLIC_PAGES) {
    test(`BG-PG-P-02 public/${page} links /styles.css exactly once and has no inline body/header background`, () => {
      const html = read(`public/${page}`);
      assert.equal(html.split(LINK).length - 1, 1);
      assert.doesNotMatch(html, /<body[^>]*style=/i);
      assert.doesNotMatch(html, /<style[\s\S]*?\b(body|\.site-header)\s*\{[^}]*background/i);
    });
  }

  for (const view of ADMIN_VIEWS) {
    test(`BG-PG-P-03 views/${view} links /styles.css once and its <style> does not override body/header background`, () => {
      const html = read(`views/${view}`);
      assert.equal(html.split(LINK).length - 1, 1);
      assert.doesNotMatch(html, /<style[\s\S]*?(^|[\s}])(body|\.site-header)\s*\{[^}]*background/i);
    });
  }

  for (const [view, route] of Object.entries(ADMIN_ROUTES)) {
    test(`BG-PG-P-04 GET ${route} with the owner login serves the page with the stylesheet link`, async () => {
      const res = await get(route, { headers: { authorization: `Basic ${Buffer.from(`owner:${PASSWORD}`).toString('base64')}` } });
      assert.equal(res.status, 200);
      assertNoFraming(res);
      assert.ok((await res.text()).includes(LINK), view);
    });
  }
});
