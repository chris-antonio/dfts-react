// Writes the tokens/ folder from the Figma variables snapshot (figma/variables.snapshot.json):
// one W3C design-token JSON file per variable collection, and one per mode when a collection has several.
//   tokens/foundations/   Foundations library: dimensions, motion, typography, brand-DFT, brand-DFT2,
//                         theme.<mode> (4 modes), viewport.<mode> (3 modes)
//   tokens/components/    Components library: applied.json
// Usage: npm run tokens   |   npm run tokens -- --check
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const snap = JSON.parse(fs.readFileSync(path.join(root, "figma/variables.snapshot.json"), "utf8"));
const check = process.argv.includes("--check");

const dotted = (c, n) => `${c}.${n.split("/").join(".")}`;
const byKey = new Map();
for (const lib of Object.values(snap)) for (const v of lib.variables) byKey.set(`${v.c}|${v.n}`, v);

const typeOf = (v) => {
  if (v.t === "COLOR") return "color";
  if (v.t === "STRING") return "string";
  const g = v.n.split("/")[0];
  if (v.c === "motion") return g === "duration" || g === "delay" ? "duration" : "number";
  if (v.c === "typography") return g === "font-weight" ? "fontWeight" : "dimension";
  if (v.c === "dimensions" || v.c === "viewport") return "dimension";
  return "number";
};
const typeOfRef = (v, mode, seen = 0) => {
  const val = v.m[mode];
  if (val && typeof val === "object" && val.alias && seen < 8) {
    const t = byKey.get(`${val.col}|${val.alias}`);
    return t ? typeOfRef(t, Object.keys(t.m).includes(mode) ? mode : Object.keys(t.m)[0], seen + 1) : undefined;
  }
  return typeOf(v);
};
const value = (v, mode, type) => {
  const val = v.m[mode];
  if (val && typeof val === "object" && val.alias) return `{${dotted(val.col, val.alias)}}`;
  if (type === "color") {
    const h = String(val).replace("#", "");
    const c = [0, 2, 4].map((i) => Math.round((parseInt(h.slice(i, i + 2), 16) / 255) * 1e4) / 1e4);
    const alpha = h.length === 8 ? Math.round((parseInt(h.slice(6, 8), 16) / 255) * 1e4) / 1e4 : 1;
    return { colorSpace: "srgb", components: c, alpha, hex: "#" + h.slice(0, 6).toUpperCase() };
  }
  if (type === "dimension") return { value: val, unit: "px" };
  if (type === "duration") return { value: val, unit: "ms" };
  return val;
};

const out = {};
for (const [libName, lib] of Object.entries(snap)) {
  const dir = libName === "foundations" ? "tokens/foundations" : "tokens/components";
  const cols = new Map();
  for (const v of lib.variables) {
    if (!cols.has(v.c)) cols.set(v.c, []);
    cols.get(v.c).push(v);
  }
  for (const [col, vars] of cols) {
    const modes = Object.keys(vars[0].m);
    for (const mode of modes) {
      const doc = { $extensions: { "com.figma.collectionName": col, "com.figma.modeName": mode, "com.figma.file": lib.file } };
      for (const v of vars) {
        const parts = v.n.split("/");
        let node = doc;
        for (const p of parts.slice(0, -1)) node = node[p] ??= {};
        const type = typeOfRef(v, mode);
        const val = v.m[mode];
        node[parts.at(-1)] = {
          $type: type,
          $value: value(v, mode, type),
          $extensions: { "com.figma.variableName": v.n, ...(val && val.alias ? { "com.figma.aliasData": { targetVariableName: val.alias, targetVariableSetName: val.col } } : {}) },
        };
      }
      const file = modes.length === 1 && mode.toLowerCase() === "all" ? `${col}.json` : modes.length === 1 && mode === "Default" ? `${col.toLowerCase()}.json` : `${col}.${mode}.json`;
      out[`${dir}/${file}`] = JSON.stringify(doc, null, 2) + "\n";
    }
  }
}

const walk = (d) => fs.existsSync(path.join(root, d))
  ? fs.readdirSync(path.join(root, d), { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(`${d}/${e.name}`) : e.name.endsWith(".json") ? [`${d}/${e.name}`] : [])
  : [];
const stale = walk("tokens").filter((f) => !out[f]);
const count = Object.values(snap).reduce((n, l) => n + l.variables.length, 0);

if (check) {
  let bad = stale.length;
  for (const f of stale) console.error("stale file:", f);
  for (const [p, text] of Object.entries(out))
    if (!fs.existsSync(path.join(root, p)) || fs.readFileSync(path.join(root, p), "utf8") !== text) { console.error("out of date:", p); bad++; }
  if (bad) { console.error("Run `npm run tokens` and commit tokens/."); process.exit(1); }
  console.log(`tokens/ is up to date (${Object.keys(out).length} files, ${count} variables)`);
} else {
  for (const f of stale) { fs.unlinkSync(path.join(root, f)); console.log("removed", f); }
  for (const [p, text] of Object.entries(out)) { fs.mkdirSync(path.dirname(path.join(root, p)), { recursive: true }); fs.writeFileSync(path.join(root, p), text); console.log("wrote", p); }
  console.log(`${count} variables in ${Object.keys(out).length} files`);
}
