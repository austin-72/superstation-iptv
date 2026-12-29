'use strict';
// Extra CSS for older TV browsers (no CSS variables, clamp(), flexbox gap, aspect-ratio, :focus-visible, color-mix()):
// each fallback is written so newer browsers ignore it. Used when the web app's stylesheet is bundled.

/**
 * Browsers without CSS variables (Chrome before 49 — e.g. 2017 Tizen TVs) drop every declaration that uses var().
 * Give them the default theme's values first; browsers that understand var() use the later declaration as usual.
 */
/** A selector list split at its top-level commas (not the ones inside :is(…), :not(…) and the like). */
function splitSelectors(sel) {
  const out = [];
  let depth = 0, from = 0;
  for (let i = 0; i < sel.length; i++) {
    const ch = sel[i];
    if (ch === '(' || ch === '[') depth++;
    else if (ch === ')' || ch === ']') depth--;
    else if (ch === ',' && depth === 0) { out.push(sel.slice(from, i)); from = i + 1; }
  }
  out.push(sel.slice(from));
  return out.map((x) => x.trim()).filter(Boolean);
}

function varFallbacks(css) {
  const root = {};
  // (The first :root block holds the defaults.)
  const first = /:root\s*\{([^{}]*)\}/.exec(css);
  if (first) first[1].replace(/(--[\w-]+)\s*:\s*([^;]+)/g, (d, k, v) => { root[k] = v.trim(); });
  const resolve = (val, depth = 0) => {
    if (depth > 6) return null;
    let failed = false;
    const out = val.replace(/var\(\s*(--[\w-]+)\s*(?:,\s*([^()]*(?:\([^()]*\))*[^()]*))?\)/g, (m, name, fb) => {
      const v = root[name] !== undefined ? root[name] : fb !== undefined ? fb.trim() : null;
      if (v === null) { failed = true; return m; }
      return v;
    });
    if (failed) return null;
    return /var\(/.test(out) ? resolve(out, depth + 1) : out;
  };
  return css.replace(/([{;]\s*)([\w-]+)(\s*:\s*)([^;{}]*var\(--[^;{}]*)(?=[;}])/g, (m, pre, prop, colon, val) => {
    const plain = resolve(val);
    return plain && plain !== val ? `${pre}${prop}${colon}${plain}; ${prop}${colon}${val}` : m;
  });
}

const MIXED = (() => { const c = '(rgba?\\([^()]*\\)|var\\(--[\\w-]+\\)|#[0-9a-fA-F]{3,8}|transparent|[a-z]+)'; return new RegExp(`color-mix\\(in srgb,\\s*${c}\\s*(\\d+)%\\s*,\\s*${c}\\s*\\)`, 'g'); })();
const unmixed = (decl) => decl.replace(MIXED, (m, a, pct, b) => (b === 'transparent' ? (+pct >= 60 ? a : 'rgba(128,128,128,.22)') : +pct >= 50 ? a : b));
/**
 * A value with var() in it is only looked at once it's needed: a browser that has var() but not clamp(), min(), max(),
 * color-mix() or env() keeps it, finds it means nothing, and then has no value at all — the simpler one written in front of it
 * is gone by then. (3.1.1, seen in Chrome 69: Home's banner lost its margins, buttons and lines their colours.) For those,
 * the simpler one again, where only they read it. Right after the rule, so that later rules still win.
 */
function lostWithVar(css) {
  return css.replace(/(?<=^|[{};])(\s*)([^{}@;]+?)\s*\{([^{}]*)\}/g, (m, ws, sel, decls) => {
    const size = [], colour = [], safe = [];
    decls.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(?:^|;)\s*([\w-]+)\s*:\s*([^;]*var\(--[^;]*)/g, (d, prop, val) => {
      if (prop.startsWith('--')) return d;
      val = val.trim();
      const noEnv = val.replace(/env\(\s*[\w-]+\s*(?:,\s*([^()]*))?\)/g, (e, fb) => (fb ? fb.trim() : '0px'));
      if (/\b(clamp|min|max)\(/.test(val)) { const plain = noCompare(noEnv); if (plain) size.push(`${prop}: ${unmixed(plain)};`); }
      else if (/\bcolor-mix\(/.test(val)) { const plain = unmixed(noEnv); if (!/color-mix\(/.test(plain)) colour.push(`${prop}: ${plain};`); }
      else if (noEnv !== val && !/env\(/.test(noEnv)) safe.push(`${prop}: ${noEnv};`);
      return d;
    });
    const s = sel.replace(/\/\*[\s\S]*?\*\//g, '').trim();
    const block = (cond, list) => (list.length ? ` @supports not (${cond}) { ${s} { ${list.join(' ')} } }` : '');
    return m + block('width: clamp(1px, 1px, 1px)', size) + block('color: color-mix(in srgb, red 50%, blue)', colour) + block('top: env(safe-area-inset-top)', safe);
  });
}

/**
 * Older TV browsers ignore a whole declaration that uses color-mix(): put a simpler one in front of each
 * (the stronger of the two colours, or a light grey veil when mixing with transparent).
 * Then the other fallbacks (CSS variables, clamp(), :focus-visible, flexbox gap, aspect-ratio).
 */
function cssFallbacks(css) {
  css = lostWithVar(css);
  // (3.1.1: without its comments. One with a ";" or a "{" in it was taken for the start of the next rule's selector, and a
  // selector with half a comment in it makes a browser drop the whole rule.)
  css = css.replace(/"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|\/\*[\s\S]*?\*\//g, (m) => (m[0] === '/' ? '' : m));
  css = varFallbacks(css);
  // env(safe-area-inset-…) (Chrome before 69): 0 there.
  css = css.replace(/([{;]\s*)([\w-]+)(\s*:\s*)([^;{}]*\benv\([^;{}]*)(?=[;}])/g, (m, pre, prop, colon, val) => {
    if (prop.startsWith('--')) return m;
    const plain = val.replace(/env\(\s*[\w-]+\s*(?:,\s*([^()]*))?\)/g, (e, fb) => (fb ? fb.trim() : '0px'));
    return plain !== val && !/env\(/.test(plain) ? `${pre}${prop}${colon}${plain}; ${prop}${colon}${val}` : m;
  });
  const C = '(rgba?\\([^()]*\\)|var\\(--[\\w-]+\\)|#[0-9a-fA-F]{3,8}|transparent|[a-z]+)';
  const mix = new RegExp(`color-mix\\(in srgb,\\s*${C}\\s*(\\d+)%\\s*,\\s*${C}\\s*\\)`, 'g');
  const simple = (decl) => decl.replace(mix, (m, a, pct, b) => (b === 'transparent' ? (+pct >= 60 ? a : 'rgba(128,128,128,.22)') : +pct >= 50 ? a : b));
  css = css.replace(/([{;]\s*)([\w-]+\s*:[^;{}]*color-mix\([^;{}]*)(?=[;}])/g, (m, pre, decl) => (decl.startsWith('--') ? m : `${pre}${simple(decl)}; ${decl}`));
  // A custom property takes any value, so a browser without color-mix() keeps --x: color-mix(…) and every var(--x)
  // then comes out invalid (not the earlier fallback). Give those browsers the simple value in an @supports block.
  css = css.replace(/(?<=^|[{};])(\s*)([^{}@;]+?)\s*\{([^{}]*)\}/g, (m, ws, sel, decls) => {
    const vars = [];
    decls.replace(/(--[\w-]+\s*:[^;]*color-mix\([^;]*)/g, (d, decl) => { const plain = simple(decl.trim()); if (!/color-mix\(/.test(plain)) vars.push(`${plain};`); });
    return vars.length ? `${m} @supports not (color: color-mix(in srgb, red 50%, blue)) { ${sel.replace(/\/\*[\s\S]*?\*\//g, '').trim()} { ${vars.join(' ')} } }` : m;
  });
  // clamp() / min() / max() (Chrome before 79): a plain value first, which older browsers keep and newer ones replace.
  css = css.replace(/([{;]\s*)([\w-]+)(\s*:\s*)([^;{}]*\b(?:clamp|min|max)\([^;{}]*)(?=[;}])/g, (m, pre, prop, colon, val) => {
    // (Custom properties take anything, so there a later value always wins: those go in an @supports block below.)
    if (prop.startsWith('--')) return m;
    const plain = noCompare(val);
    return plain && plain !== val ? `${pre}${prop}${colon}${plain}; ${prop}${colon}${val}` : m;
  });
  // (Right after the rule they belong to, so later rules — .tv's own values — still win.)
  css = css.replace(/(?<=^|[{};])(\s*)([^{}@;]+?)\s*\{([^{}]*)\}/g, (m, ws, sel, decls) => {
    const vars = [];
    decls.replace(/(--[\w-]+)\s*:\s*([^;]*\b(?:clamp|min|max)\([^;]*)/g, (d, prop, val) => { const plain = noCompare(val.trim()); if (plain) vars.push(`${prop}: ${plain};`); });
    return vars.length ? `${m} @supports not (width: clamp(1px, 1px, 1px)) { ${sel.replace(/\/\*[\s\S]*?\*\//g, '').trim()} { ${vars.join(' ')} } }` : m;
  });
  // :focus-visible (Chrome before 86) makes an older browser drop the whole rule — including the other selectors
  // listed with it, and the focus ring a TV remote needs. Repeat those parts in rules it understands.
  css = css.replace(/(?<=^|[{};])(\s*)([^{}@;]+?)\s*\{([^{}]*)\}/g, (m, ws, sel, decls) => {
    if (!sel.includes(':focus-visible')) return m;
    const sels = splitSelectors(sel.replace(/\/\*[\s\S]*?\*\//g, ''));
    const other = sels.filter((x) => !x.includes(':focus-visible'));
    const tv = sels.filter((x) => x.includes(':focus-visible')).map((x) => '.tv ' + x.replace(/:focus-visible/g, ':focus'));
    return `${m}${other.length ? ` ${other.join(', ')} {${decls}}` : ''} ${tv.join(', ')} {${decls}}`;
  });
  return gridFallbacks(flexGapFallbacks(oldNames(css)));
}

/**
 * Names that came later than the thing itself, with the older ones put in front (newer browsers use the later one, which
 * says the same). (3.0.10: none of these had one.)
 * - inset (Chrome before 87: Tizen up to 6.5, webOS up to 6; the PlayStation 4): top, right, bottom and left. Without them
 *   what covers a picture or the screen shrank to its text in the corner: the card at a film's end, a multiview tile's
 *   "Reconnecting…".
 * - gap in a grid (Chrome 57 to 65: Tizen 5): grid-gap. Posters, settings and the on-screen keyboard's keys sat touching.
 * - place-items (Chrome before 59): align-items and justify-items.
 */
function oldNames(css) {
  const before = (prop, make) => { css = css.replace(new RegExp(`([{;]\\s*)${prop}\\s*:\\s*([^;{}]+)(?=[;}])`, 'g'), (m, pre, val) => { const old = make(val.trim()); return old ? `${pre}${old}; ${m.slice(pre.length)}` : m; }); };
  before('inset', (val) => {
    const imp = /\s*!important$/.test(val) ? ' !important' : '';
    const p = topLevelParts(val.replace(/\s*!important$/, ''));
    if (!p || p.length > 4) return '';
    const [t, r = t, b = t, l = r] = p;
    return `top: ${t}${imp}; right: ${r}${imp}; bottom: ${b}${imp}; left: ${l}${imp}`;
  });
  // (Not where it's plainly a flex box: those browsers have no gap there under any name.)
  css = css.replace(/\{([^{}]*)\}/g, (m, decls) => (/display\s*:\s*(inline-)?flex\b/.test(decls) ? m : `{${decls.replace(/(^|[;\s])((?:row-|column-)?gap\s*:)([^;]+)/g, (d, pre, name, val) => `${pre}grid-${name}${val}; ${name}${val}`)}}`));
  before('place-items', (val) => (/^[a-z-]+$/.test(val) ? `align-items: ${val}; justify-items: ${val}` : ''));
  return css;
}
/**
 * Browsers without CSS grid at all (Chrome before 57: Tizen 3 and 4, webOS 3 and 4 — TVs of 2016 to 2018). (3.0.10: there
 * was nothing for them: one poster filled the screen, Live TV's groups came above its channels, and the guide, the PIN
 * pad and the on-screen keyboard were a single column.) There, the same places as wrapping flex boxes: as many equal
 * columns, or the widths the grid gives each. Only the pages a TV shows; like the others, right after the rule they
 * copy, so that later rules still win.
 */
const TV_GRIDS = /^((?:html)?\.tv )?\.(lh-g|ol-hour|ol-day|ol-events|hits-dlg|tp-alike-grid|view-mood|view-together|view-mine|person-page|kid-page|osk-on|grid|lib|live-layout|chr|osk-keys|sr-cols|sr-rows|guide|pin-keys|pf-grid|av-grid|vp-menu|vp-stats|st-wrap|themes|facts|pc-grid|tp-extra|hit|km-grid|grid2|kv|msg-page|onb-grid|trl-stage|route-cards|pv-grid)\b/;
function gridFallbacks(css) {
  return css.replace(/(?<=^|[{};])(\s*)([^{}@;]+?)\s*\{([^{}]*)\}/g, (m, ws, sel, decls) => {
    const sels = splitSelectors(sel.replace(/\/\*[\s\S]*?\*\//g, '')).filter((x) => TV_GRIDS.test(x));
    // (The last of each: a plain value may be in front of it already, and that's the one an old browser has.)
    const get = (prop) => { const all = [...decls.matchAll(new RegExp(`(?:^|[;\\s])${prop}\\s*:\\s*([^;]+)`, 'g'))].map((x) => x[1].trim()); return all.map((v) => noCompare(v)).filter((v) => v && !/var\(/.test(v))[0] || ''; };
    const cols = get('grid-template-columns'), isGrid = /display\s*:\s*grid\b/.test(decls);
    if (!sels.length || (!cols && !isGrid)) return m;
    const [row = isGrid ? '0px' : '1rem', col = row] = topLevelParts(get('gap')) || [];
    const to = (suffix) => sels.map((x) => x + suffix).join(', ');
    const len = (v) => (/^0(?![.\d])/.test(v) ? '0px' : v); // (calc() takes no plain 0)
    const rep = /^repeat\(\s*(auto-fill|auto-fit|\d+)\s*,\s*(.+)\)$/.exec(cols);
    const flexible = (t) => /fr\)?$/.test(t);
    let out = '';
    const box = (wrap = 'wrap') => { out += `${to('')} { display: flex; flex-wrap: ${wrap}; } `; };
    if (!cols || (!rep && topLevelParts(cols).length === 1 && flexible(cols))) out = `${to('')} { display: block; } ${isGrid ? `${to(' > * + *')} { margin-top: ${row}; }` : `${to(' > :nth-child(n)')} { width: auto; margin: 0 0 ${row}; }`}`; // (one column where there were several: their widths undone)
    else if (rep && !/^\d/.test(rep[1])) {
      const min = /^minmax\(\s*(.+?)\s*,\s*1fr\)$/.exec(rep[2]);
      if (!min) return m;
      box(); out += `${to(' > *')} { flex: ${rep[1] === 'auto-fit' ? 1 : 0} 1 ${min[1]}; width: ${min[1]}; margin: 0 ${col} ${row} 0; }`;
    } else if (rep && flexible(rep[2])) { box(); out += `${to(' > *')} { flex: none; width: calc(${+(100 / +rep[1]).toFixed(4)}% - ${len(col)} - .1px); margin: 0 ${col} ${row} 0; }`; }
    else if (rep) { // (so many of one width: the PIN pad, the pictures on "Who's watching?")
      const w = /content|auto/.test(rep[2]) ? '' : rep[2];
      out += `${to('')} { display: flex; flex-wrap: wrap;${w ? ` max-width: calc((${w} + ${len(col)}) * ${rep[1]} + 1px);` : ''} } ${to(' > *')} { flex: none;${w ? ` width: ${w};` : ''} margin: 0 calc(${len(col)} / 2) ${row}; }`;
    } else {
      const tracks = topLevelParts(cols).map((t) => { const x = /^minmax\([^,]+,\s*(.+)\)$/.exec(t); return x && !flexible(x[1]) ? x[1] : t; }), n = tracks.length, rows = topLevelParts(get('grid-template-rows')) || [];
      const fixed = tracks.filter((t) => !flexible(t) && !/content|auto/.test(t)), fr = tracks.filter(flexible).length, loose = n - fixed.length - fr;
      box();
      tracks.forEach((t, i) => {
        const w = flexible(t) ? `calc((100%${fixed.concat(loose ? [`${loose * 9}rem`] : []).map((x) => ` - ${x}`).join('')} - ${len(col)} * ${n}) / ${fr} - .1px)` : /content|auto/.test(t) ? 'auto' : t;
        out += `${to(` > :nth-child(${n}n+${i + 1})`)} { flex: ${flexible(t) && loose ? '1 1' : '0 0'} ${w}; ${w === 'auto' ? '' : `width: ${w}; `}min-width: 0; margin: 0 ${i + 1 < n || !fr ? col : flexible(t) || i + 1 === n ? col : 0} ${rows.length ? 0 : row} 0; } `;
      });
      rows.forEach((h, j) => { out += `${to(` > :nth-child(n+${j * n + 1})`)} { height: ${h}; } `; });
    }
    return `${m} @supports not (display: grid) { ${out.trim()} }`;
  });
}
/** "a b" split at its top-level spaces only (clamp(1rem, 3vw, 2rem) is one value); null when brackets don't match. */
function topLevelParts(val) {
  const parts = [];
  let depth = 0, cur = '';
  for (const ch of val) {
    if (ch === '(') depth++;
    else if (ch === ')') depth--;
    if (/\s/.test(ch) && !depth) { if (cur) parts.push(cur); cur = ''; } else cur += ch;
  }
  if (cur) parts.push(cur);
  return depth || !parts.length ? null : parts;
}

/** clamp(a, b, c) → c, min(a, b) → a, max(a, b) → a (old browsers are mostly big TV screens). '' if it can't. */
function noCompare(val) {
  for (let guard = 0; guard < 10; guard++) {
    const m = /\b(clamp|min|max)\(/.exec(val);
    if (!m) return val;
    let i = m.index + m[0].length, depth = 1, args = [], cur = '';
    for (; i < val.length && depth; i++) {
      const ch = val[i];
      if (ch === '(') depth++;
      else if (ch === ')') { depth--; if (!depth) break; }
      if (ch === ',' && depth === 1) { args.push(cur.trim()); cur = ''; } else cur += ch;
    }
    if (depth) return '';
    args.push(cur.trim());
    const pick = m[1] === 'clamp' ? args[2] : args[0];
    if (!pick) return '';
    val = val.slice(0, m.index) + pick + val.slice(i + 1);
  }
  return '';
}

/**
 * Boxes sized with aspect-ratio (posters, thumbnails) collapse on browsers without it (Chrome before 88 — many 2019–21
 * TVs). For them, a zero-width spacer holds the shape open (the classic padding trick).
 */
function aspectFallbacks(css) {
  const rules = [];
  const flat = css.replace(/\/\*[\s\S]*?\*\//g, '');
  // (Placed by a rule of their own already.)
  const placed = new Set(), depth = depths(flat), where = within(flat);
  // (3.2.0: in the same @media as the rule it's for. A shape for a phone's picture of a series was given to a TV's as well: a
  // plain colour behind every series there.)
  const add = (at, rule) => { const w = where(at); rules.push(w.length ? `${w.map((x) => x + ' { ').join('')}${rule}${' }'.repeat(w.length)}` : rule); };
  flat.replace(/(?<=^|[{};])\s*([^{}@;]+?)\s*\{([^{}]*)\}/g, (m, sel, decls, at) => { if (!depth[at + m.indexOf(sel)] && /(?:^|[;\s])position\s*:\s*(absolute|fixed|sticky)/.test(decls)) splitSelectors(sel).forEach((x) => placed.add(x)); return m; });
  const PLACED = { test: (sel) => splitSelectors(sel).some((x) => placed.has(x)) };
  flat.replace(/(?<=^|[{};])\s*([^{}@;]+?)\s*\{([^{}]*)\}/g, (m, sel, decls, at) => {
    const a = /(?:^|;)\s*aspect-ratio\s*:\s*([\d.]+)\s*(?:\/\s*([\d.]+))?/.exec(decls);
    if (!a || /#player-layer|card-art/.test(sel)) return m;
    const pct = +((+(a[2] || 1) / +a[1]) * 100).toFixed(3);
    const sels = splitSelectors(sel);
    // (What fills it lies over the spacer: beside it, "height: 100%" of a box without a height of its own is the picture's
    // own height, and a poster in an episode's wide box made each row as tall as the screen. 3.1.2)
    const kids = (x) => ['img', 'video', '.art'].map((k) => `${x} > ${k}`).join(', ');
    if (!/::/.test(sel)) add(at + m.indexOf(sel), `${/position\s*:/.test(decls) || PLACED.test(sel) ? '' : `${sels.join(', ')} { position: relative; } `}${sels.map(kids).join(', ')} { position: absolute; top: 0; left: 0; width: 100%; height: 100%; }`);
    add(at + m.indexOf(sel), `${sels.map((x) => x + '::before').join(', ')} { content: ''; float: left; width: 0; padding-top: ${pct}%; } ${sels.map((x) => x + '::after').join(', ')} { content: ''; display: block; clear: both; }`);
    return m;
  });
  // Wide cards (16:9) need their own fallback next to the poster one in the stylesheet.
  rules.push('.card.wide .card-art, .card.channel .card-art { padding-top: 56.25%; }');
  return `\n@supports not (aspect-ratio: 1) {\n${rules.join('\n')}\n}\n`;
}

/**
 * Older TV browsers (Chrome before 84, Safari before 14.1) ignore `gap` on flex boxes, so everything sits touching.
 * For them (the page marks <html class="no-flexgap">), space the children with margins instead. Each extra rule goes
 * right after the one it copies, so it stays inside the same @media block.
 */
/** What's said of the page as a whole stands on <html> itself, where no-flexgap is too: "html.tv .nav" is "html.no-flexgap.tv
 *  .nav" there. (Under .no-flexgap — "…html.tv .nav" — it was nothing at all: every TV rule with a gap of its own, 300 of them,
 *  left older TVs with the other screens' space or none.) */
const ON_ROOT = /^(?:html|:root)(?![\w-])|^(?=\.(?:tv|lite|kb|reduce-motion|bg-still|plain-font|theme-light)(?![\w-]))/;
const noGap = (sel) => (ON_ROOT.test(sel) ? sel.replace(ON_ROOT, (m) => m + '.no-flexgap') : `.no-flexgap ${sel}`);
/** What takes no place in the row it begins: hidden, or lying over it. The next one is the first there. (A short list: a rule
 *  that ends in * is looked at for everything on the page, and one for each of the 120 such things cost a TV more than all the
 *  others together. Not what follows a page's unseen heading: a banner drawn to the screen's edge.) */
const NO_PLACE = ['[hidden]', '.sr-only:not(h1):not(h2)', '.hero-bg', '.sb-i', '.hs-i', '.switch input', '.ve-auto input'];
function flexGapFallbacks(css) {
  // How deep each rule lies: 0 is outside any @media.
  const depth = depths(css);
  // What a box is as a whole: its gap, its direction and "flex" are often in rules apart (the TV's own gap, a row that wraps
  // on a narrow screen). (3.1.1: only a rule with both was seen: the top menu, for one, had none.)
  const boxes = new Map(), inside = new Map(), autos = new Map();
  // (".mi.tile" is a .mi as well: what those say of it.)
  const boxOf = (key) => boxes.get(key) || (/^([.#][\w-]+){2,}$/.test(key) ? Object.assign({}, ...key.match(/[.#][\w-]+/g).map((x) => boxes.get(x))) : null);
  const len = (v) => (/^0(px|rem|em)?$/.test(v) ? '0px' : v);
  // Takes away what a box's fallback had put between the ones in it.
  const undo = (b) => (b.dir === 'column' ? 'margin-top: 0;' : b.dir === 'back' ? 'margin-right: 0;' : b.wrap ? 'margin-right: 0; margin-bottom: 0;' : 'margin-left: 0;');
  const out = css.replace(/(?<=^|[{};])(\s*)([^{}@;]+?)\s*\{([^{}]*)\}/g, (m, ws, sel, decls, at) => {
    sel = sel.replace(/\/\*[\s\S]*?\*\//g, '').trim();
    const own = {}, all = decls.replace(/\/\*[\s\S]*?\*\//g, '');
    // (A child pushed to a side with an automatic margin keeps that.)
    const auto = autoSides(all), sels = splitSelectors(sel);
    const keep = auto.length ? ` ${sels.filter((x) => !/::/.test(x)).map((x) => noGap(x)).join(', ')} { ${auto.map((x) => `margin-${x}: auto !important;`).join(' ')} }` : '';
    // (And one that has it no longer — on a TV, say — has the other then: `keep` would have the last word.)
    let back = '';
    if (/margin(-left|-right)?\s*:/.test(all)) {
      const now = marginSides(all);
      for (const x of sels) {
        if (x.includes('no-flexgap')) continue;
        const key = lastOf(x), had = autos.get(key);
        if (had && x !== key) for (const side of had) if (now[side] && now[side] !== 'auto') back += ` ${noGap(x)} { margin-${side}: ${now[side]} !important; }`;
        if (auto.length && x === key) autos.set(key, auto);
      }
    }
    all.replace(/(?:^|;)\s*(display|flex-direction|flex-wrap|flex-flow|gap|row-gap|column-gap)\s*:\s*([^;!]+)/g, (d, prop, val) => {
      val = val.trim();
      if (prop === 'display') own.flex = /flex\b/.test(val) ? 1 : 0;
      else if (prop === 'gap') {
        // (Split "row column" at top-level spaces only: clamp(1rem, 3vw, 2rem) is one value. And of a value given twice the
        // one an old browser takes: the first, plain one.)
        const parts = topLevelParts(noCompare(val) || val);
        if (parts && parts.length < 3) { own.row = len(parts[0]); own.col = len(parts[1] || parts[0]); }
      } else if (prop === 'row-gap') own.row = len(noCompare(val) || val);
      else if (prop === 'column-gap') own.col = len(noCompare(val) || val);
      if (/direction|flow/.test(prop) && /row|column/.test(val)) own.dir = /column/.test(val) ? 'column' : /row-reverse/.test(val) ? 'back' : 'row';
      if (/wrap|flow/.test(prop) && /wrap/.test(val)) own.wrap = /nowrap/.test(val) ? 0 : 1;
      return d;
    });
    if (!Object.keys(own).length) return m + keep + back;
    // (`at` is where the rule starts: its own "{" isn't counted yet.)
    const outside = depth[at + ws.length] === 0;
    let extra = '';
    for (const x of sels) {
      if (/::|:(before|after)\b/.test(x)) continue;
      // ("html.tv .nav" in two rules: what the first said counts for the second too.)
      const key = lastOf(x), was = { ...boxOf(key), ...inside.get(x) }, now = { ...was, ...own };
      if (outside) { if (x === key) boxes.set(key, now); else inside.set(x, { ...inside.get(x), ...own }); }
      const before = was.flex && (was.row || was.col) ? was : null;
      if (!now.flex) { if (before && own.flex === 0) extra += ` ${noGap(x)} > * { ${undo(before)} }`; continue; }
      const { row = '0px', col = '0px' } = now;
      if (row === '0px' && col === '0px' && !before) continue;
      const b = `${noGap(x)} >`;
      // (Another direction than before: what that had put between them goes first.)
      if (before && (before.dir || 'row') !== (now.dir || 'row') || before && !!before.wrap !== !!now.wrap) extra += ` ${b} * { ${undo(before)} }`;
      if (now.dir === 'column') extra += ` ${b} * + * { margin-top: ${row}; }`;
      else if (now.dir === 'back') extra += ` ${b} * + * { margin-right: ${col}; }`;
      // Lines that wrap: the space goes after each, or every line but the first begins a gap further in.
      else if (now.wrap) extra += ` ${b} * { margin-right: ${col}; margin-bottom: ${row}; } ${b} :last-child:not(.i) { margin-right: 0; }`;
      // (An icon followed by text — a text node, which `* + *` can't see — gets its space on the icon; a number after text
      // on the number. And the first one seen has none, when the ones before it are hidden.)
      else if (col !== '0px' || before) extra += ` ${b} * + *, ${b} small:only-child, ${b} .dim:only-child { margin-left: ${col}; } ${b} .i:only-child { margin-right: ${col}; }`;
    }
    return m + extra + keep + back;
  });
  return `${out}\n${NO_PLACE.map((x) => `.no-flexgap ${x}:first-child + *`).join(', ')} { margin-left: 0; }${aspectFallbacks(css)}`;
}
/** What a rule gives the margins at the sides: { left, right }, '' where it says nothing of it. */
function marginSides(decls) {
  const side = { left: '', right: '' };
  decls.replace(/(?:^|;)\s*margin(-left|-right)?\s*:\s*([^;!]+)/g, (d, one, val) => {
    if (one) side[one.slice(1)] = val.trim();
    else { const p = topLevelParts(val.trim()) || []; side.right = p[p.length > 1 ? 1 : 0] || ''; side.left = p[p.length > 3 ? 3 : p.length > 1 ? 1 : 0] || ''; }
    return d;
  });
  return side;
}
/** The sides ("left", "right") a rule gives an automatic margin. */
const autoSides = (decls) => { const m = marginSides(decls); return Object.keys(m).filter((x) => m[x] === 'auto'); };
/** How many blocks each character of a stylesheet lies in. */
function depths(css) {
  const depth = new Uint8Array(css.length + 1);
  for (let i = 0, d = 0, note = false; i < css.length; i++) {
    if (!note && css[i] === '/' && css[i + 1] === '*') note = true;
    else if (note && css[i] === '*' && css[i + 1] === '/') { note = false; i++; depth[i] = d; continue; }
    if (!note) { if (css[i] === '{') d++; else if (css[i] === '}') d--; }
    depth[i] = d;
  }
  return depth;
}
/** Which blocks (@media …) a place in a stylesheet lies in, from the outside in: a function of the place. */
function within(css) {
  const marks = [{ at: 0, in: [] }];
  for (let i = 0, from = 0, stack = []; i < css.length; i++) {
    const ch = css[i];
    if (ch === '{') { const head = css.slice(from, i).trim(); stack = [...stack, head]; if (head[0] === '@') marks.push({ at: i, in: stack }); from = i + 1; } else if (ch === '}') { const head = stack[stack.length - 1] || ''; stack = stack.slice(0, -1); if (head[0] === '@') marks.push({ at: i, in: stack }); from = i + 1; } else if (ch === ';') from = i + 1;
  }
  return (at) => { let a = 0, b = marks.length - 1; while (a < b) { const m = (a + b + 1) >> 1; if (marks[m].at <= at) a = m; else b = m - 1; } return marks[a].in; };
}
/** The last part of a selector, what it is about: "html.tv .mainnav" → ".mainnav". */
function lastOf(sel) {
  let cut = 0, depth = 0;
  for (let i = 0; i < sel.length; i++) {
    if (sel[i] === '(' || sel[i] === '[') depth++;
    else if (sel[i] === ')' || sel[i] === ']') depth--;
    else if (!depth && /[\s>+~]/.test(sel[i])) cut = i + 1;
  }
  return sel.slice(cut);
}

/**
 * The same styles without what stands in for `gap`: a thousand rules, most of them ending in "*", which a browser looks at for
 * every single thing on the page and which are for older ones only (html.no-flexgap). For browsers known to have it (hasGap);
 * one that hasn't after all asks for the whole of it: web/js/compat.js.
 */
const withoutGaps = (css) => css.replace(/(?<=^|[{};])\s*([^{}@;]*\.no-flexgap[^{}@;]*)\{[^{}]*\}/g, (m, sel) => (splitSelectors(sel).every((x) => x.includes('.no-flexgap')) ? '' : m));
/** Does the browser that says this of itself know `gap` between flex boxes? (Chrome 84, Safari 14.1, Firefox 63. Not sure: no.) */
function hasGap(ua) {
  ua = String(ua || '');
  if (/PlayStation|Trident|Edge\/1/.test(ua)) return false;
  const chrome = /Chrom(?:e|ium)\/(\d+)/.exec(ua), ios = /(?:iPhone|iPad|iPod)[^)]* OS (\d+)_(\d+)/.exec(ua), safari = /Version\/(\d+)\.(\d+)[^ ]* (?:Mobile\/\w+ )?Safari\//.exec(ua), fox = /Firefox\/(\d+)/.exec(ua);
  if (chrome) return +chrome[1] >= 84;
  if (ios) return +ios[1] > 14 || (+ios[1] === 14 && +ios[2] >= 5);
  if (fox) return +fox[1] >= 63;
  return !!safari && /Macintosh/.test(ua) && (+safari[1] > 14 || (+safari[1] === 14 && +safari[2] >= 1));
}

module.exports = { cssFallbacks, withoutGaps, hasGap };
