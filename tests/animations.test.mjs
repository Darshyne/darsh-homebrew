import { describe, it, expect } from "vitest";
import { choiceErrors, normalizeChoice, choiceOf, creationAnimations, readAnimations, proposalOf } from "../module/scripts/core/animations.mjs";
import { normalizeStore } from "../module/scripts/core/creations.mjs";
import { readPack, buildPack, packToJson, registrationPlan, ISSUE_CODES } from "../module/scripts/core/packs.mjs";
import { readFileSync } from "node:fs";

const fr = JSON.parse(readFileSync(new URL("../module/lang/fr.json", import.meta.url)));
const en = JSON.parse(readFileSync(new URL("../module/lang/en.json", import.meta.url)));

describe("animation choices of the workshop", () => {
  it("a choice is one of as, none, play (+ an optional bearer look)", () => {
    expect(choiceErrors({ as: "fire-bolt" })).toEqual([]);
    expect(choiceErrors({ none: true })).toEqual([]);
    expect(choiceErrors({ play: { kind: "self", animation: "jb2a.static_electricity.01.blue", sound: "sounds/zap.ogg", volume: 0.4 } })).toEqual([]);
    expect(choiceErrors({ as: "x", bearer: { animation: "jb2a.thunderwave.center.blue" } })).toEqual([]);
    expect(choiceErrors({})).toHaveLength(1);
    expect(choiceErrors({ none: true, bearer: { animation: "a.b" } })[0]).toMatch(/not with none/);
    expect(choiceErrors({ play: { kind: "boom", animation: "a.b" } })[0]).toMatch(/kind/);
    expect(normalizeChoice({ as: " fire-bolt ", none: false })).toEqual({ as: "fire-bolt" });
    expect(normalizeChoice({ as: 3 })).toBe(null);
  });

  it("a creation keeps its model's identifier and its choice; a bad choice is dropped, the creation kept", () => {
    const store = normalizeStore({ v: 1, entries: {
      a: { uuid: "x", name: "A", recipes: [], from: "fire-bolt" },
      b: { uuid: "y", name: "B", recipes: [], animation: { none: true } },
      c: { uuid: "z", name: "C", recipes: [], animation: { what: 1 }, from: "Not An Id" }
    } });
    expect(store.entries.a.from).toBe("fire-bolt");
    expect(store.entries.b.animation).toEqual({ none: true });
    expect(store.entries.c.animation).toBeUndefined();
    expect(store.entries.c.from).toBeUndefined();
  });

  it("the choice in force: the GM's, else the model's look (inherited), else none registered", () => {
    expect(choiceOf("my-bolt", { from: "fire-bolt" })).toEqual({ as: "fire-bolt" });
    expect(choiceOf("my-bolt", { from: "fire-bolt", animation: { none: true } })).toEqual({ none: true });
    expect(choiceOf("fire-bolt", { from: "fire-bolt" })).toBe(null);
    expect(choiceOf("pasted", {})).toBe(null);
    const store = normalizeStore({ v: 1, entries: { v: { from: "fire-bolt" }, w: {}, x: { animation: { as: "longsword" } } } });
    expect(creationAnimations(store)).toEqual({ v: { as: "fire-bolt" }, x: { as: "longsword" } });
  });

  it("a pack's animations: the good choices kept, the bad ones a warning, never a refusal", () => {
    const { animations, errors } = readAnimations({ ok: { as: "fire-bolt" }, "Bad Id": { none: true }, bad: { play: {} } });
    expect(animations).toEqual({ ok: { as: "fire-bolt" } });
    expect(errors).toHaveLength(3);
    // DAS · Animations' own check, when active, may set more aside.
    const checked = readAnimations({ a: { as: "x" }, b: { as: "y" } }, () => ({ identifiers: ["a"], errors: ["items.b: unknown"] }));
    expect(Object.keys(checked.animations)).toEqual(["a"]);
    expect(checked.errors).toEqual(["items.b: unknown"]);
  });

  it("proposal words for what DAS · Animations describes", () => {
    expect(proposalOf({ by: "jb2a", action: "spell", kind: "shot" }).key).toBe("Projectile");
    expect(proposalOf({ by: "jb2a", action: "weapon" }).key).toBe("Arme");
    expect(proposalOf({ by: "none" }).key).toBe("Aucune");
    expect(proposalOf({ by: null, missing: "jb2a" }).key).toBe("SansBibliotheque");
    expect(proposalOf(null).key).toBe("Inconnue");
    for ( const key of ["Inconnue", "Aucune", "Blfx", "Aa", "Mur", "Zone", "Consommable", "SansBibliotheque", "Rien", "Arme", "Projectile",
      "SurCible", "Soin", "Teleportation", "Sort"] ) {
      expect(fr[`DHB.Animation.Proposition.${key}`], key).toBeTruthy();
      expect(en[`DHB.Animation.Proposition.${key}`], key).toBeTruthy();
    }
  });
});

describe("the pack format reads `animations`", () => {
  const validate = () => [];
  const base = { format: "das-pack", formatVersion: 2, id: "my-pack", title: "My pack", version: "1.0.0", contentVersion: 1,
    rules: { "my-bolt": { onHit: {} } } };

  it("kept in the read pack, warned when partly bad, absent when empty", () => {
    const read = readPack({ ...base, animations: { "my-bolt": { as: "fire-bolt" }, x: { play: {} } } }, { validate });
    expect(read.errors).toEqual([]);
    expect(read.pack.animations).toEqual({ "my-bolt": { as: "fire-bolt" } });
    expect(read.warnings.map(w => w.code)).toContain("Animations");
    expect(ISSUE_CODES).toContain("Animations");
    expect(readPack(base, { validate }).pack.animations).toBeUndefined();
  });

  it("export writes them sorted; the registration plan carries them", () => {
    const pack = buildPack({ id: "p", title: "P", contentVersion: 1, rules: { a: {} }, animations: { z: { none: true }, a: { as: "fire-bolt" } } });
    const text = packToJson(pack);
    expect(Object.keys(JSON.parse(text).animations)).toEqual(["a", "z"]);
    const store = { v: 1, packs: { p: { pack: { ...pack, requires: { modules: [] } }, enabled: true } } };
    const plan = registrationPlan(store, { contentVersion: 1, engineVersion: "0.300.0", modules: [] });
    expect(plan[0]?.animations ?? {}).toEqual(pack.animations);
    expect(JSON.parse(packToJson(buildPack({ id: "q", title: "Q", contentVersion: 1, rules: { a: {} } }))).animations).toBeUndefined();
  });
});
