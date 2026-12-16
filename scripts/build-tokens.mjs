// Generates the tokens/ folder (W3C design-token JSON, one file per category and theme)
// from styles/tokens.css.  Usage: npm run tokens   |   npm run tokens -- --check
import fs from "node:fs";// A workflow (.github/workflows/tokens.yml) also runs this on non-main branches.

import path from "node:path";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const css = fs.readFileSync(path.join(root, "styles/tokens.css"), "utf8");
const check = process.argv.includes("--check");

const SECTION_FILE = {
  1: "color-primitives", "1a": "dimensions", 2: "theme-light", 3: "spacing", 4: "radius", 5: "border-width", 6: "typography",
  7: "text-styles", 8: "sizes", 9: "breakpoints", 10: "effects", 11: "motion", 12: "components-light",
};

// 1. parse blocks into { file, group, name, value }
const rows = [];
let block = null, section = 0, group = null;
for (const raw of css.split("\n")) {
  const line = raw.trim();
  if (/^:root\s*\{/.test(line)) { block = "light"; continue; }
  if (/^\[data-theme="dark"\]\s*\{/.test(line)) { block = "dark"; section = 0; group = null; continue; }
  if (line === "}") { block = null; continue; }
  if (!block) continue;
  const c = line.match(/^\/\*\s*(.*?)\s*\*\/$/);
  if (c) {
    const s = c[1].match(/^-+\s*(\d+[a-z]?)\./);
    if (s) { section = s[1]; group = null; }
    else if (!c[1].startsWith("--")) group = c[1].replace(/\s*\(.*$/, "");
    continue;
  }
  const body = line.replace(/\/\*.*?\*\//g, "");
  for (const decl of body.split(/;(?![^()]*\))/)) {
    const m = decl.trim().match(/^(--[\w-]+)\s*:\s*(.+)$/);
    if (!m) continue;
    let file;
    if (block === "dark") file = group === "Semantic" ? "theme-dark" : "components-dark";
    else file = SECTION_FILE[section];
    const g = group && group !== "Semantic" ? group : m[1].slice(2).split("-")[0];
    rows.push({ file, group: g.toLowerCase().replace(/\s+/g, "-"), name: m[1], value: m[2].trim() });
  }
}

// 2. index and types
const dark = new Set(["theme-dark", "components-dark"]);
const keyOf = (r) => { const n = r.name.slice(2); return n.toLowerCase().startsWith(r.group + "-") ? n.slice(r.group.length + 1) : n; };
const pathOf = (r) => `${r.group}.${keyOf(r)}`;
const byName = new Map();
for (const r of rows) if (!dark.has(r.file)) byName.set(r.name, r);
const typeOf = (v, seen = 0) => {
  const a = v.match(/^var\((--[\w-]+)\)$/);
  if (a) { const t = byName.get(a[1]); return t && seen < 8 ? typeOf(t.value, seen + 1) : undefined; }
  if (/^(#[0-9a-f]{3,8}|rgba?\(.*\))$/i.test(v)) return "color";
  if (/^-?[\d.]+(px|rem|em)$/.test(v)) return "dimension";
  if (/^-?[\d.]+$/.test(v)) return "number";
  if (/\d+px.*(rgba?\(|#)/.test(v)) return "shadow";
  if (/^\d+ms$|^[\d.]+s$/.test(v)) return "duration";
  if (/cubic-bezier|ease/.test(v)) return "cubicBezier";
  return undefined;
};
const refOf = (v) => {
  const a = v.match(/^var\((--[\w-]+)\)$/);
  if (!a) return v;
  const t = byName.get(a[1]);
  return t ? `{${pathOf(t)}}` : v;
};

// 3. write files
const files = {};
for (const r of rows) {
  const f = (files[r.file] ??= {});
  const g = (f[r.group] ??= {});
  const tok = { $value: refOf(r.value) };
  const t = typeOf(r.value);
  if (t) tok.$type = t;
  tok.$extensions = { css: { var: r.name } };
  g[keyOf(r)] = tok;
}
const out = {};
for (const [name, tree] of Object.entries(files)) {
  const doc = { $description: `DFTS tokens: ${name}. Generated from styles/tokens.css by scripts/build-tokens.mjs. Do not edit by hand.`, ...tree };
  if (name.endsWith("-dark")) doc.$extensions = { "com.figma.modeName": "Dark" };
  if (name.endsWith("-light")) doc.$extensions = { "com.figma.modeName": "Light" };
  out[`tokens/${name}.json`] = JSON.stringify(doc, null, 2) + "\n";
}
const count = Object.values(files).reduce((n, f) => n + Object.values(f).reduce((m, g) => m + Object.keys(g).length, 0), 0);

const stale = fs.existsSync(path.join(root, "tokens"))
  ? fs.readdirSync(path.join(root, "tokens")).filter((f) => f.endsWith(".json") && !out[`tokens/${f}`]) : [];

if (check) {
  let bad = 0;
  for (const f of stale) { console.error("stale file:", `tokens/${f}`); bad++; }
  for (const [p, text] of Object.entries(out))
    if (!fs.existsSync(path.join(root, p)) || fs.readFileSync(path.join(root, p), "utf8") !== text) { console.error("out of date:", p); bad++; }
  if (bad) { console.error("Run `npm run tokens` and commit tokens/."); process.exit(1); }
  console.log(`tokens/ is up to date (${count} tokens)`);
} else {
  fs.mkdirSync(path.join(root, "tokens"), { recursive: true });
  for (const f of stale) { fs.unlinkSync(path.join(root, "tokens", f)); console.log("removed tokens/" + f); }
  for (const [p, text] of Object.entries(out)) { fs.writeFileSync(path.join(root, p), text); console.log("wrote", p); }
  console.log(`${count} tokens in ${Object.keys(out).length} files`);
}
