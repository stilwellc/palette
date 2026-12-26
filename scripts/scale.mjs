#!/usr/bin/env node
// Keeps every spacing and type size on palette's two scales (see reference/style-guide.md, "Spacing,
// type and grid"). Spacing is padding, margin and gap; type is font-size and the size in a font
// shorthand. Values in px only: line heights, radii, positions and chart units are left alone.
// Negative margins are left alone (they centre or bleed things).
// Usage: node scripts/scale.mjs                  check assets/*.css, templates/ and examples/
//        node scripts/scale.mjs <files...>       check those files (a page you are building)
//        node scripts/scale.mjs --fix [files]    snap every off-scale value to the nearest step
// Exit 1 lists each off-scale value with its file, line and the step it should be.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// 4px base with an 8px rhythm. 1px is allowed for hairline nudges, 2 and 6 for icon padding only.
export const SPACE = [0, 1, 2, 4, 6, 8, 12, 16, 20, 24, 32, 40, 48, 56, 64, 80, 96, 128];
// Text steps (body and UI) then display steps (headlines, big numbers). 11 is the floor.
export const TYPE = [11, 12, 13, 14, 15, 17, 19, 21, 24, 28, 32, 40, 48, 56, 64, 72, 88, 112];
// Above this a size is free: a poster headline or a 440px number is sized to its canvas.
export const DISPLAY_FREE = 112;

// A value halfway between two steps goes up for spacing (more air) and down for type (a 12.5px
// label becomes 12, so a line that fit still fits).
const nearest = (v, steps, up) => {
  const a = Math.abs(v);
  let best = steps[0];
  for (const s of steps) {
    const d = Math.abs(s - a), bd = Math.abs(best - a);
    if (d < bd || (d === bd && (up ? s > best : s < best))) best = s;
  }
  return Math.sign(v) * best || 0;
};

const SPACE_PROP = /^(padding|margin|gap|row-gap|column-gap)(-(top|right|bottom|left|inline|block)(-(start|end))?)?$/;
// a declaration: prop: value, ended by ; } " or a newline
const DECL = /(^|[;{\s"'`])([a-z-]+)\s*:\s*([^;}"'`\n]*)/g;

function fixValue(prop, value, onHit) {
  if (SPACE_PROP.test(prop)) {
    return value.replace(/(-?\d*\.?\d+)px\b/g, (m, n) => {
      const v = parseFloat(n);
      if (v < 0 || v > 128) return m;           // a negative margin or a space past the scale is geometry (centring, a drawer's room, a safe zone)
      const to = nearest(v, SPACE, true);
      if (to === v) return m;
      onHit(m, `${to}px`); return `${to}px`;
    });
  }
  if (prop === 'font-size' || prop === 'font') {
    // font shorthand: the size is the first px token, before any /line-height
    let done = false;
    return value.replace(/(^|[\s])(\d*\.?\d+)px(?=\s*(\/|$|\s))/g, (m, pre, n) => {
      if (done) return m; done = true;
      const v = parseFloat(n);
      if (v > DISPLAY_FREE) return m;           // poster and thumbnail display sizes are set by the composition
      const to = nearest(v, TYPE, false);
      if (to === v) return m;
      onHit(`${n}px`, `${to}px`); return `${pre}${to}px`;
    });
  }
  return value;
}

export function scan(text, file, fix) {
  const hits = [];
  // only CSS: a .css file, or <style> blocks and style="" attributes in HTML
  const regions = [];
  if (file.endsWith('.css')) regions.push([0, text.length]);
  else {
    for (const m of text.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)) regions.push([m.index + m[0].indexOf(m[1]), m.index + m[0].indexOf(m[1]) + m[1].length]);
    for (const m of text.matchAll(/\sstyle="([^"]*)"/g)) regions.push([m.index + m[0].indexOf('"') + 1, m.index + m[0].length - 1]);
  }
  regions.sort((a, b) => b[0] - a[0]);   // back to front so offsets stay valid
  let out = text;
  for (const [s, e] of regions) {
    const css = out.slice(s, e).replace(/\/\*[\s\S]*?\*\//g, c => ' '.repeat(c.length));   // ignore comments
    let fixed = '', last = 0;
    for (const m of css.matchAll(DECL)) {
      const [, pre, prop, value] = m;
      const vs = m.index + pre.length + m[0].slice(pre.length).indexOf(value, prop.length);
      const nv = fixValue(prop, value, (from, to) => {
        const line = out.slice(0, s + vs).split('\n').length;
        hits.push({ file, line, prop, from, to });
      });
      if (nv !== value) { fixed += out.slice(s + last, s + vs) + nv; last = vs + value.length; }
    }
    if (last) out = out.slice(0, s) + fixed + out.slice(s + last);
  }
  if (fix && out !== text) fs.writeFileSync(file, out);
  return hits;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const args = process.argv.slice(2), fix = args.includes('--fix');
  let files = args.filter(a => a !== '--fix');
  if (!files.length) files = [
    ...['style.css', 'ui.css'].map(f => path.join(root, 'assets', f)),
    ...['templates', 'examples'].flatMap(d => fs.readdirSync(path.join(root, d)).filter(f => f.endsWith('.html')).map(f => path.join(root, d, f))),
  ];
  let all = [];
  for (const f of files) all = all.concat(scan(fs.readFileSync(f, 'utf8'), f, fix));
  for (const h of all) console.log(`${path.relative(process.cwd(), h.file)}:${h.line}  ${h.prop} ${h.from} → ${h.to}`);
  if (fix) console.log(`scale: snapped ${all.length} value(s)`);
  else if (all.length) { console.log(`scale: ${all.length} value(s) off the spacing or type scale (node scripts/scale.mjs --fix snaps them)`); process.exit(1); }
  else console.log(`scale: OK (${files.length} file(s))`);
}
