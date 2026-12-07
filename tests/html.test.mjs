/**
 * htmlLines (adapter/html.mjs): the text of HTML the module did not write, read in an inert document, one paragraph per line.
 * Node has no DOM: the parser is a stand-in that records what it is given and returns the text a browser would. That the
 * document is inert is checked on the code: the function parses with DOMParser("text/html") and never puts the HTML into
 * an element of the page (no innerHTML, no createElement), where an `<img onerror>` would run.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { htmlLines } from "../module/scripts/adapter/html.mjs";

/** A stand-in for DOMParser: keeps the calls, and gives the text of the markup with its tags removed (what textContent does). */
function fakeParser() {
  const calls = [];
  return {
    calls,
    parseFromString(text, type) {
      calls.push({ text, type });
      return { body: { textContent: text.replace(/<[^>]*>/g, "") } };
    }
  };
}

describe("htmlLines", () => {
  it("keeps one paragraph per line", () => {
    const parser = fakeParser();
    const text = htmlLines("<p>Goblin</p>  <p>Small Humanoid</p><p>AC 15</p>", parser);
    expect(text).toBe("Goblin\nSmall Humanoid\nAC 15");
    expect(text.split("\n")).toHaveLength(3);
  });

  it("leaves other whitespace as it is (line breaks inside a paragraph stay)", () => {
    const parser = fakeParser();
    expect(htmlLines("<p>Multiattack.\nThe goblin makes two attacks.</p>", parser)).toBe("Multiattack.\nThe goblin makes two attacks.");
  });

  it("parses as an inert text/html document", () => {
    const parser = fakeParser();
    const html = "<p>Bite</p><img src=x onerror=\"globalThis.ran = true\">";
    htmlLines(html, parser);
    expect(parser.calls).toEqual([{ text: html, type: "text/html" }]);
    expect(globalThis.ran).toBeUndefined();
  });

  it("reads nothing from an empty or missing biography", () => {
    expect(htmlLines("", fakeParser())).toBe("");
    expect(htmlLines(null, fakeParser())).toBe("");
    expect(htmlLines(undefined, { parseFromString: () => ({ body: null }) })).toBe("");
  });

  it("never puts the HTML into an element of the page", () => {
    const code = readFileSync(join(import.meta.dirname, "../module/scripts/adapter/html.mjs"), "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
    expect(code).toMatch(/new DOMParser\(\)/);
    expect(code).not.toMatch(/innerHTML|outerHTML|insertAdjacentHTML|createElement|document\./);
  });

  it("creatureText reads the biography through htmlLines, not through an element", () => {
    const code = readFileSync(join(import.meta.dirname, "../module/scripts/runtime/creatures.mjs"), "utf8");
    const body = code.slice(code.indexOf("export async function creatureText"));
    expect(body.slice(0, body.indexOf("\n}"))).toMatch(/return htmlLines\(/);
  });
});
