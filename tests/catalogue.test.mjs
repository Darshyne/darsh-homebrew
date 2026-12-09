import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { CORE } from "./das-core.mjs";
import { defaultValues, parseFieldValue, searchKey, searchWords, matchesSearch, normalizeStore, compileTable } from "../module/scripts/core/creations.mjs";

// The engine's real catalogue (DAS_CORE, or the sibling repository: tests/das-core.mjs).
const core = file => import(pathToFileURL(resolve(CORE, "module/scripts/core", file)).href);
const { RECIPES, FACTS, FIELD_KINDS, RECIPES_VERSION, buildEntry } = await core("content/recipes.mjs");
const { validateEntry } = await core("content/content.mjs");
const form = readFileSync(new URL("../module/scripts/apps/automation-form.mjs", import.meta.url), "utf8");
const drawn = Array.from(form.matchAll(/case "([A-Za-z]+)":/g), m => m[1]);

describe("the recipes offered: the ones the form can draw (adapter/engine.mjs)", () => {
  it("DRAWN_KINDS is what the form draws: each `case` of fieldInput, and the condition editor", async () => {
    const { DRAWN_KINDS } = await import("../module/scripts/adapter/engine.mjs");
    expect([...DRAWN_KINDS].sort()).toEqual([...new Set([...drawn.filter(k => FIELD_KINDS.includes(k)), "condition"])].sort());
  });

  it("with listFor (DAS · Core 0.298.0+): the recipes of every drawn kind; without it: the engine's list as it is", async () => {
    const { recipes } = await import("../module/scripts/adapter/engine.mjs");
    const all = { a: { fields: [{ kind: "formula" }] }, b: { fields: [{ kind: "futureKind" }] } };
    const listFor = kinds => Object.fromEntries(Object.entries(all).filter(([, r]) => r.fields.every(f => kinds.includes(f.kind))));
    globalThis.game = { modules: { get: () => ({ api: { content: { recipes: { version: 1, all, list: {}, listFor } } } }) } };
    expect(Object.keys(recipes().list)).toEqual(["a"]);
    expect(recipes().version).toBe(1);
    const older = { version: 1, list: all };
    globalThis.game = { modules: { get: () => ({ api: { content: { recipes: older } } }) } };
    expect(recipes().list).toBe(all);
    delete globalThis.game;
  });
});

describe("the creator follows the engine's catalogue", () => {
  it("every field kind of the catalogue has its input in the form", () => {
    // `condition` has its own editor (`conditionInput`), the others a `case` of `fieldInput`.
    const missing = FIELD_KINDS.filter(k => (k !== "condition") && !drawn.includes(k));
    expect(missing).toEqual([]);
  });

  it("every kind of fact argument has its input in the condition editor", () => {
    const kinds = new Set(Object.values(FACTS).map(f => f.arg));
    // `size`, `creatureType`, `activityType` go through the default branch (a select fed by CONFIG or by the engine's options).
    const viaDefault = ["size", "creatureType", "activityType"];
    expect([...kinds].filter(k => !drawn.includes(k) && !viaDefault.includes(k))).toEqual([]);
  });

  it("a list field starts empty, and what its boxes give is kept as a list", () => {
    for ( const [type, recipe] of Object.entries(RECIPES) ) {
      const values = defaultValues(recipe);
      for ( const f of recipe.fields ) {
        if ( ["statuses", "damageTypes", "creatureTypes"].includes(f.kind) ) expect(values[f.key], `${type}.${f.key}`).toEqual([]);
      }
    }
    expect(parseFieldValue("multi", ["charmed", "", null, "frightened"])).toEqual(["charmed", "frightened"]);
  });

  it("a creation made of the newer recipes compiles into a valid table", () => {
    const store = normalizeStore({ v: 1, entries: { "blood-edge": { uuid: "Compendium.world.hb.Item.a", recipesVersion: RECIPES_VERSION, recipes: [
      { type: "hpCost", values: { formula: "1d4", damageType: "necrotic", irreducible: true } },
      { type: "ignoreCover", values: { roll: "attackRoll", cover: "anyPartial" } },
      { type: "lifesteal", values: { percent: 50 } },
      { type: "saveAdvantage", values: { statuses: ["charmed"], magic: false } },
      { type: "gmAlert", values: { text: "Describe the blade drinking." } }
    ] } } });
    const { table, errors } = compileTable(store, buildEntry);
    expect(errors).toEqual({});
    expect(table["blood-edge"]).toEqual({
      hpCost: { formula: "1d4", damageType: "necrotic", irreducible: true },
      attackIgnoresCover: true,
      lifesteal: { fraction: 0.5 },
      saveAdvantage: ["charmed"],
      gmAlert: [{ text: "Describe the blade drinking." }]
    });
    expect(validateEntry(table["blood-edge"])).toEqual([]);
  });
});

describe("catalogue search", () => {
  it("compares without case or accents", () => {
    expect(searchKey("Dégâts à chaque tour")).toBe("degats a chaque tour");
    expect(searchWords("  Vol   VIE ")).toEqual(["vol", "vie"]);
    expect(searchWords("")).toEqual([]);
  });

  it("keeps what holds every word typed; no word keeps everything", () => {
    const key = searchKey("Vol de vie L'utilisateur regagne des points de vie Dégâts");
    expect(matchesSearch(key, searchWords("vie degats"))).toBe(true);
    expect(matchesSearch(key, searchWords("vie abri"))).toBe(false);
    expect(matchesSearch(key, [])).toBe(true);
  });
});

describe("the willing-move brick (DAS · Core §594): offered to the GM", () => {
  it("the creator draws every field of moveDamage, and its values make a valid rule", () => {
    const recipe = RECIPES.moveDamage;
    expect(recipe, "DAS · Core with the moveDamage recipe (§594)").toBeTruthy();
    expect(recipe.fields.filter(f => !drawn.includes(f.kind)).map(f => f.kind)).toEqual([]);
    // What the text reader proposes for « if the target willingly moves 5 feet or more … takes 1d8 thunder damage, and the spell ends ».
    const { entry, errors } = buildEntry([{ type: "moveDamage", values: { distance: 5, units: "ft", formula: "(@scaling)d8", damageType: "thunder", endsEffect: true, markOnHit: true } }],
      { identifier: "invented-charge" });
    expect(errors).toEqual([]);
    expect(validateEntry(entry)).toEqual([]);
    expect(entry.triggers.map(d => [d.on].flat()[0])).toEqual(["hit", "movesWillingly"]);
  });
});
