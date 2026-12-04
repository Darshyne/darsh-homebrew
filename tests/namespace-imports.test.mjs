/**
 * Guard for a defect seen in play (fixed in e0d2008): a file called `engine.listStatuses()` without importing the adapter, so
 * the creator window failed to render ("engine is not defined") — only at the moment that line ran, and no test imported the
 * file. The shared syntax test checks that imported names exist; it cannot see a name that was never imported.
 *
 * What is checked: every name this module imports as a namespace somewhere (`import * as engine from …`) is, in each file
 * that uses it as `name.something`, bound in that file — by an import, a declaration, a parameter or a destructuring.
 * Reading is textual (comments and quoted strings blanked, template literals kept since `${engine.x()}` is code): a name that
 * only ever appears as `name.` in a file is reported.
 */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = join(import.meta.dirname, "..");
const SCRIPTS = join(ROOT, "module/scripts");

function filesUnder(dir) {
  return readdirSync(dir).sort().flatMap(name => {
    const full = join(dir, name);
    if ( statSync(full).isDirectory() ) return filesUnder(full);
    return name.endsWith(".mjs") ? [full] : [];
  });
}

/** The code with comments and quoted strings blanked (same length); template literals are kept whole. */
export function bare(text) {
  let out = "";
  let i = 0;
  const blank = (from, to) => { out += text.slice(from, to).replace(/[^\n]/g, " "); };
  while ( i < text.length ) {
    const two = text.slice(i, i + 2);
    if ( two === "//" ) {
      const end = text.indexOf("\n", i);
      const stop = end < 0 ? text.length : end;
      blank(i, stop); i = stop;
    } else if ( two === "/*" ) {
      const end = text.indexOf("*/", i + 2);
      const stop = end < 0 ? text.length : end + 2;
      blank(i, stop); i = stop;
    } else if ( (text[i] === "\"") || (text[i] === "'") ) {
      const quote = text[i];
      let j = i + 1;
      while ( (j < text.length) && (text[j] !== quote) && (text[j] !== "\n") ) j += text[j] === "\\" ? 2 : 1;
      out += quote; blank(i + 1, j); out += text[j] ?? ""; i = j + 1;
    } else {
      out += text[i]; i += 1;
    }
  }
  return out;
}

const sources = filesUnder(SCRIPTS).map(file => ({ file: relative(ROOT, file).split("\\").join("/"), raw: readFileSync(file, "utf8") }));
const namespaces = [...new Set(sources.flatMap(({ raw }) => [...raw.matchAll(/import\s*\*\s*as\s+([A-Za-z_$][\w$]*)/g)].map(m => m[1])))].sort();

/** Names used as `name.x` in this code without being bound anywhere in it. */
export function unbound(code, names) {
  return names.filter(name => {
    const id = name.replace(/\$/g, "\\$");
    if ( !new RegExp(`(?<![.\\w$])${id}\\s*\\??\\.(?!\\.)`).test(code) ) return false;
    // Bound: the name stands somewhere on its own — an import clause, a declaration, a parameter, a destructuring —, that is
    // neither a member (`x.name`), a member access (`name.x`) nor an object key (`name: value`).
    return !new RegExp(`(?<![.\\w$])${id}(?![\\w$])(?!\\s*\\??\\.)(?!\\s*:)`).test(code);
  });
}

describe("namespaces used are imported", () => {
  it("finds the namespaces this module imports", () => {
    expect(namespaces).toContain("engine");
  });

  it("reports a namespace used without an import, and only then", () => {
    const names = ["engine"];
    expect(unbound(bare("const a = engine.listStatuses();"), names)).toEqual(["engine"]);
    expect(unbound(bare("const a = `<p>${engine?.name()}</p>`;"), names)).toEqual(["engine"]);
    expect(unbound(bare("import * as engine from \"./engine.mjs\";\nconst a = engine.listStatuses();"), names)).toEqual([]);
    expect(unbound(bare("// engine.x()\nconst a = \"engine.x\"; const b = c.engine.x; const d = { engine: 1 };"), names)).toEqual([]);
    expect(unbound(bare("export function f(engine) { return engine.x; }"), names)).toEqual([]);
  });

  it("every file that writes `namespace.x` binds that namespace", () => {
    const faults = sources.flatMap(({ file, raw }) => unbound(bare(raw), namespaces).map(name => `${file}: \`${name}.\` is used but \`${name}\` is not imported`));
    expect(faults).toEqual([]);
  });
});
