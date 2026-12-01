import { describe, it, expect } from "vitest";
import {
  creatureRow,
  LIBRARY_KINDS, LIBRARY_STATES, normalizePrefs, kindOf, worstState, creationState, packItemState, creationRow, packItemRow,
  actorRow, countCopies, filterRows, rowMatches, sortRows, groupRows, groupKey, countRows, copyIdentifier
} from "../module/scripts/core/library.mjs";
import { searchWords } from "../module/scripts/core/creations.mjs";

const creation = (over={}) => ({ uuid: "Compendium.world.darsh-homebrew.Item.aaa", name: "Frost Wave", recipes: [{ type: "push", values: {} }],
  base: null, keepBase: true, ...over });
const entry = (over={}) => ({ _id: "aaa", uuid: "Compendium.world.darsh-homebrew.Item.aaa", name: "Frost Wave", img: "icons/x.webp", type: "spell",
  system: { identifier: "frost-wave" }, _stats: { modifiedTime: 100 }, ...over });
const pack = (over={}) => ({ id: "winter", title: "Winter pack", enabled: true, active: true, warnings: [], ...over });

describe("library: kinds, states, preferences", () => {
  it("sorts documents into kinds, an actor never being taken for an item", () => {
    expect(kindOf({ document: "Item", type: "spell" })).toBe("spell");
    expect(kindOf({ document: "Item", type: "feat" })).toBe("feature");
    expect(kindOf({ document: "Item", type: "loot" })).toBe("otherItem");
    expect(kindOf({ document: "Actor", type: "npc", origin: "world" })).toBe("actor");
    // The slot the creature import will fill: an actor created by the workshop.
    expect(kindOf({ document: "Actor", type: "npc", origin: "creation" })).toBe("creature");
    for ( const k of ["spell", "feature", "otherItem", "actor", "creature"] ) expect(LIBRARY_KINDS).toContain(k);
  });

  it("gives a creation its state, the most serious first", () => {
    expect(creationState({ creation: creation(), exists: false, errors: ["x"] })).toBe("orphan");
    expect(creationState({ creation: creation(), exists: true, errors: ["x"], textChanged: true })).toBe("error");
    expect(creationState({ creation: creation(), exists: true, textChanged: true })).toBe("textChanged");
    expect(creationState({ creation: creation(), exists: null })).toBe("unknown");
    expect(creationState({ creation: creation({ recipes: [] }), exists: true })).toBe("empty");
    expect(creationState({ creation: creation({ recipes: [], base: { push: {} } }), exists: true })).toBe("valid");
    expect(creationState({ creation: creation({ recipes: [], base: { push: {} }, keepBase: false }), exists: true })).toBe("empty");
    expect(creationState({ creation: creation(), exists: true })).toBe("valid");
  });

  it("gives pack items the pack's state, and an actor the most worrying of what it carries", () => {
    expect(packItemState(pack())).toBe("valid");
    expect(packItemState(pack({ warnings: [{ code: "AliasesUnsupported" }] }))).toBe("partial");
    expect(packItemState(pack({ enabled: false }))).toBe("inactive");
    expect(packItemState(pack({ active: false }))).toBe("inactive");
    expect(worstState(["valid", "empty", "textChanged"])).toBe("textChanged");
    expect(worstState([])).toBe("valid");
    expect(LIBRARY_STATES[0]).toBe("error");
  });

  it("keeps a user's choices, and nothing it does not know", () => {
    expect(normalizePrefs(null)).toEqual({ layout: "grid", sort: "name", dir: "asc", group: "kind", kinds: [], states: [] });
    expect(normalizePrefs({ layout: "list", sort: "date", dir: "desc", group: "origin", kinds: ["spell", "dragon"], states: ["error", 3] }))
      .toEqual({ layout: "list", sort: "date", dir: "desc", group: "origin", kinds: ["spell"], states: ["error"] });
  });
});

describe("library: rows", () => {
  it("makes a creation row from its index entry, without loading the item", () => {
    const row = creationRow({ identifier: "frost-wave", creation: creation(), entry: entry(), exists: true, recipeNames: ["Push"],
      copies: { items: 1, actors: 2 }, labels: ["Sort"] });
    expect(row).toMatchObject({ key: "creation:frost-wave", document: "Item", kind: "spell", origin: "creation", state: "valid",
      name: "Frost Wave", img: "icons/x.webp", automations: 1, copies: { items: 1, actors: 2 }, updated: 100 });
    // The search answers to the name, the identifier, the automations and the labels, without case or accents.
    expect(rowMatches(row, { words: searchWords("PUSH frost") })).toBe(true);
    expect(rowMatches(row, { words: searchWords("sort") })).toBe(true);
    expect(rowMatches(row, { words: searchWords("fire") })).toBe(false);
  });

  it("still shows a creation whose item is gone, under its stored name", () => {
    const row = creationRow({ identifier: "old", creation: creation({ name: "Vieux sort" }), entry: null, exists: false });
    expect(row).toMatchObject({ name: "Vieux sort", state: "orphan", img: null, kind: "otherItem" });
  });

  it("makes pack item rows and actor rows on the same model", () => {
    const p = packItemRow({ entry: entry({ _id: "bbb", name: "Épée glacée", type: "weapon", system: { identifier: "epee-glacee" } }), pack: pack(), automated: true });
    expect(p).toMatchObject({ key: "pack:winter:bbb", origin: "pack", originId: "winter", originTitle: "Winter pack", kind: "weapon", state: "valid", automations: 1 });
    expect(rowMatches(p, { words: searchWords("epee winter") })).toBe(true);
    const a = actorRow({ actor: { uuid: "Actor.x", name: "Garde", type: "npc", updated: 5 }, carried: ["creation:frost-wave", "pack:winter:bbb"],
      states: ["valid", "textChanged"], names: ["Frost Wave"] });
    expect(a).toMatchObject({ document: "Actor", kind: "actor", origin: "world", count: 2, state: "textChanged" });
    expect(rowMatches(a, { words: searchWords("frost") })).toBe(true);
  });
});

describe("library: copies", () => {
  it("counts copies per identifier, never the managed item itself, and an actor once", () => {
    const managed = { "frost-wave": ["Compendium.x.Item.aaa"], "epee": ["Compendium.x.Item.bbb"] };
    const { byIdentifier, byActor } = countCopies([
      { identifier: "frost-wave", uuid: "Compendium.x.Item.aaa" },
      { identifier: "frost-wave", uuid: "Item.w1" },
      { identifier: "frost-wave", uuid: "Actor.a.Item.1", actorUuid: "Actor.a" },
      { identifier: "frost-wave", uuid: "Actor.a.Item.2", actorUuid: "Actor.a" },
      { identifier: "frost-wave", uuid: "Actor.b.Item.1", actorUuid: "Actor.b" },
      { identifier: "epee", uuid: "Actor.b.Item.2", actorUuid: "Actor.b" },
      { identifier: "other", uuid: "Actor.c.Item.1", actorUuid: "Actor.c" },
      { identifier: null, uuid: "Item.z" }
    ], managed);
    expect(byIdentifier).toEqual({ "frost-wave": { items: 1, actors: 2 }, epee: { items: 0, actors: 1 } });
    expect(byActor).toEqual({ "Actor.a": ["frost-wave"], "Actor.b": ["frost-wave", "epee"] });
  });
});

describe("library: search, filters, order, groups", () => {
  const rows = [
    creationRow({ identifier: "b-sort", creation: creation({ name: "Bouclier" }), entry: entry({ name: "Bouclier", _stats: { modifiedTime: 300 } }), exists: true }),
    creationRow({ identifier: "a-don", creation: creation({ recipes: [] }), entry: entry({ name: "Ardeur", type: "feat", _stats: { modifiedTime: 200 } }), exists: true }),
    creationRow({ identifier: "z-err", creation: creation(), entry: entry({ name: "Zèle 10", type: "weapon", _stats: {} }), exists: true, errors: ["bad"] }),
    creationRow({ identifier: "z-err2", creation: creation(), entry: entry({ name: "Zèle 2", type: "weapon", _stats: { modifiedTime: 50 } }), exists: true }),
    packItemRow({ entry: entry({ _id: "p1", name: "Arc", type: "weapon" }), pack: pack({ id: "b-pack", title: "B pack" }) }),
    packItemRow({ entry: entry({ _id: "p2", name: "Anneau", type: "equipment" }), pack: pack({ id: "a-pack", title: "A pack", enabled: false }) }),
    actorRow({ actor: { uuid: "Actor.g", name: "Garde" }, carried: ["creation:b-sort"], states: ["valid"] })
  ];
  const names = list => list.map(r => r.name);

  it("filters by search, kind and state together", () => {
    expect(names(filterRows(rows, { query: "ZELE" }))).toEqual(["Zèle 10", "Zèle 2"]);
    expect(names(filterRows(rows, { kinds: ["weapon"], states: ["valid"] }))).toEqual(["Zèle 2", "Arc"]);
    expect(names(filterRows(rows, { kinds: ["actor"] }))).toEqual(["Garde"]);
    expect(filterRows(rows, {})).toHaveLength(rows.length);
  });

  it("sorts by name (numbers in order), kind, origin, state and date", () => {
    expect(names(sortRows(rows, "name"))).toEqual(["Anneau", "Arc", "Ardeur", "Bouclier", "Garde", "Zèle 2", "Zèle 10"]);
    expect(names(sortRows(rows, "name", "desc"))[0]).toBe("Zèle 10");
    expect(names(sortRows(rows, "kind"))).toEqual(["Bouclier", "Ardeur", "Arc", "Zèle 2", "Zèle 10", "Anneau", "Garde"]);
    expect(names(sortRows(rows, "origin"))).toEqual(["Ardeur", "Bouclier", "Zèle 2", "Zèle 10", "Anneau", "Arc", "Garde"]);
    expect(names(sortRows(rows, "state")).slice(0, 2)).toEqual(["Zèle 10", "Anneau"]);
    // The last changed first; without a date, last whatever the direction.
    expect(names(sortRows(rows, "date", "desc")).slice(0, 2)).toEqual(["Bouclier", "Ardeur"]);
    expect(names(sortRows(rows, "date", "desc")).at(-1)).toBe("Zèle 10");
    expect(names(sortRows(rows, "date", "asc")).at(-1)).toBe("Zèle 10");
  });

  it("groups by kind or by origin, packs by title, and keeps an empty pack when asked", () => {
    expect(groupRows(rows, "kind").map(g => g.key)).toEqual(["spell", "feature", "weapon", "equipment", "actor"]);
    expect(groupRows(rows, "origin", { extra: ["pack:c-empty"] }).map(g => g.key)).toEqual(["creation", "pack:a-pack", "pack:b-pack", "pack:c-empty", "world"]);
    expect(groupRows(rows, "none")).toEqual([{ key: "all", rows }]);
    expect(groupKey(rows[4], "origin")).toBe("pack:b-pack");
  });

  it("counts for the count line", () => {
    const c = countRows(rows, rows.slice(0, 2));
    expect(c).toMatchObject({ total: 7, shown: 2, origins: { creation: 4, pack: 2, world: 1 } });
    expect(c.states.error).toBe(1);
  });

  it("finds a free identifier for a copy", () => {
    expect(copyIdentifier("frost", [])).toBe("frost-copy");
    expect(copyIdentifier("frost", new Set(["frost-copy", "frost-copy-2"]))).toBe("frost-copy-3");
  });

  it("stays fast with a thousand rows", () => {
    const many = Array.from({ length: 1000 }, (_, i) => creationRow({ identifier: `c-${i}`, creation: creation({ name: `Objet ${i}` }),
      entry: entry({ name: `Objet ${i}`, _stats: { modifiedTime: i } }), exists: true, recipeNames: ["Push", "Prone"] }));
    const t = performance.now();
    groupRows(sortRows(filterRows(many, { query: "objet 9" }), "name"), "kind");
    expect(performance.now() - t).toBeLessThan(100);
  });
});

describe("creatureRow", () => {
  it("a creature is an Actor row of origin creation, kind creature, with its automated features", () => {
    const row = creatureRow({ identifier: "bog-hound", creature: { uuid: "Compendium.world.c.Actor.abc", name: "Bog Hound" },
      entry: { name: "Bog Hound", img: "x.webp", type: "npc" }, exists: true, features: ["Bite", "Retaliation"], automated: ["Retaliation"] });
    expect(row).toMatchObject({ key: "creature:bog-hound", document: "Actor", kind: "creature", origin: "creation", creature: true,
      state: "valid", automations: 1, count: 2 });
    expect(rowMatches(row, { words: searchWords("bite") })).toBe(true);
  });
  it("gone, unknown, or without any automation", () => {
    const base = { identifier: "x", creature: { name: "X" }, features: ["A"] };
    expect(creatureRow({ ...base, exists: false }).state).toBe("orphan");
    expect(creatureRow({ ...base, exists: null }).state).toBe("unknown");
    expect(creatureRow({ ...base, exists: true }).state).toBe("empty");
  });
});
