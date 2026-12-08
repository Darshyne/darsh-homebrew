/**
 * Wave C (2026-12-08): the connector's test functions (`api.mcp`) are not shipped to every client at world start. The entry point
 * holds stand-ins (`test-loader.mjs`) that load `testing.mjs` on the first call. `testing.mjs` needs Foundry's application classes,
 * so its keys are read from its source (espree), not by importing it.
 */
import { describe, it, expect, vi } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import * as espree from "espree";

const SCRIPTS = join(import.meta.dirname, "..", "module", "scripts");
const read = file => readFileSync(join(SCRIPTS, file), "utf8");

/** The keys of `export const testApi = { … }` in testing.mjs, in their order. */
function testApiKeys() {
  const ast = espree.parse(read("testing.mjs"), { ecmaVersion: "latest", sourceType: "module" });
  const decl = ast.body.find(n => (n.type === "ExportNamedDeclaration") && (n.declaration?.declarations?.[0]?.id?.name === "testApi"));
  const init = decl?.declaration.declarations[0].init;
  if ( init?.type !== "ObjectExpression" ) throw new Error("testing.mjs: no `export const testApi = { … }`");
  return init.properties.map(p => {
    if ( (p.type !== "Property") || p.computed ) throw new Error(`testing.mjs: testApi holds a ${p.type} the loader cannot list`);
    return p.key.name ?? p.key.value;
  });
}

const files = dir => readdirSync(dir).flatMap(name => {
  const full = join(dir, name);
  return statSync(full).isDirectory() ? files(full) : (name.endsWith(".mjs") ? [full] : []);
});

// Mock of the test code for the loading checks: the real file needs Foundry. vi.mock also covers the loader's dynamic import().
vi.mock("../module/scripts/testing.mjs", () => ({ testApi: { etat: (...args) => ({ called: "etat", args }) } }));

describe("api.mcp loaded on demand", () => {
  it("lists in test-loader.mjs exactly the test functions of testing.mjs, in order", async () => {
    const { TEST_NAMES, lazyTestApi } = await import("../module/scripts/test-loader.mjs");
    expect([...TEST_NAMES]).toEqual(testApiKeys());
    expect(Object.keys(lazyTestApi)).toEqual([...TEST_NAMES]);
    expect(Object.isFrozen(lazyTestApi)).toBe(true);
  });

  it("the entry point gives api.mcp the stand-ins, and nothing imports testing.mjs statically", () => {
    expect(read("darsh-homebrew.mjs")).toMatch(/\bmcp: lazyTestApi\b/);
    const staticImport = /(?:^|\n)\s*(?:import|export)\s[^;]*?from\s*["'][^"']*\/testing\.mjs["']/;
    const offenders = files(SCRIPTS).filter(f => staticImport.test(readFileSync(f, "utf8"))).map(f => relative(SCRIPTS, f).split("\\").join("/"));
    expect(offenders, "only test-loader.mjs reaches testing.mjs, with a dynamic import()").toEqual([]);
  });

  it("loads the test code on the first call only, then a stand-in calls the real function", async () => {
    const loader = await import("../module/scripts/test-loader.mjs");
    expect(loader.testApiLoaded()).toBe(false);
    const first = loader.lazyTestApi.etat({ a: 1 });
    expect(first).toBeInstanceOf(Promise);
    expect(await first).toEqual({ called: "etat", args: [{ a: 1 }] });
    expect(loader.testApiLoaded()).toBe(true);
    // Once loaded, the value comes back as the real function returns it (synchronous here).
    expect(loader.lazyTestApi.etat(2)).toEqual({ called: "etat", args: [2] });
  });
});
