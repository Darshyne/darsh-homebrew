import { describe, it, expect } from "vitest";
import {
  CONDITIONS_VERSION, CONDITION_KINDS, EFFECT_KEYS, PROBLEM_CODES, SUMMARY_CODES, isConditionId, normalizeCondition, normalizeConditions,
  withCondition, suggestConditionId, definitionOf, definitionsOf, blankCondition, conditionProblems, summaryOf, citedConditions,
  readConditions, conditionConflicts
} from "../module/scripts/core/conditions.mjs";
import { conditionRow, LIBRARY_KINDS, filterRows } from "../module/scripts/core/library.mjs";

const glued = { name: " Glued ", kind: "condition", statuses: ["restrained", "restrained", ""], effects: ["noMovement"] };

describe("custom conditions: the store", () => {
  it("an identifier is letters and digits, no dash (dnd5e reads a dash as a level)", () => {
    for ( const id of ["glued", "wolfMark", "a1"] ) expect(isConditionId(id)).toBe(true);
    for ( const id of ["wolf-mark", "Wolf", "1a", "a", "wolf mark", "", null, "a".repeat(33)] ) expect(isConditionId(id)).toBe(false);
  });

  it("draws an identifier from a name, accents and punctuation dropped", () => {
    expect(suggestConditionId("Marked by the Wolf")).toBe("markedByTheWolf");
    expect(suggestConditionId("Englué !")).toBe("englue");
    expect(suggestConditionId("3 têtes")).toBe("tetes");
    expect(suggestConditionId("")).toBe("");
    expect(isConditionId(suggestConditionId("Un nom très très long qui dépasse la limite des identifiants"))).toBe(true);
  });

  it("a stored condition is always well formed; a real condition is always open to immunity", () => {
    const c = normalizeCondition(glued);
    expect(c).toEqual({ name: "Glued", img: "", description: "", kind: "condition", hud: true, statuses: ["restrained"], riders: [],
      effects: ["noMovement"], changes: [], immunity: true });
    expect(normalizeCondition({ kind: "marker" }).immunity).toBe(false);
    expect(normalizeCondition({ kind: "marker", immunity: true }).immunity).toBe(true);
    expect(normalizeCondition({ kind: "condition", immunity: false }).immunity).toBe(true);
    expect(normalizeCondition({ kind: "dragon" }).kind).toBe(CONDITION_KINDS[0]);
    expect(normalizeCondition({ exclusiveGroup: " size " }).exclusiveGroup).toBe("size");
    expect(normalizeCondition({ changes: [{ key: "system.attributes.ac.bonus", value: -2, type: "add" }, { key: " " }, "x"] }).changes)
      .toEqual([{ key: "system.attributes.ac.bonus", value: -2, type: "add" }]);
  });

  it("the setting: another version or a wrong shape gives an empty store; writing never changes the original", () => {
    expect(normalizeConditions(null)).toEqual({ v: CONDITIONS_VERSION, entries: {} });
    expect(normalizeConditions({ v: 99, entries: { glued } })).toEqual({ v: CONDITIONS_VERSION, entries: {} });
    expect(Object.keys(normalizeConditions({ v: 1, entries: { glued, "bad-id": glued, other: 3 } }).entries)).toEqual(["glued"]);
    const store = normalizeConditions(null);
    const next = withCondition(store, "glued", glued);
    expect(store.entries).toEqual({});
    expect(next.entries.glued.name).toBe("Glued");
    expect(withCondition(next, "glued", null).entries).toEqual({});
  });
});

describe("custom conditions: what DAS · Core receives", () => {
  it("a definition is the condition with its id; an empty image or group is left out", () => {
    expect(definitionOf("glued", glued)).toEqual({ id: "glued", name: "Glued", description: "", kind: "condition", hud: true,
      statuses: ["restrained"], riders: [], effects: ["noMovement"], changes: [], immunity: true });
    expect(definitionOf("m", { name: "M", img: "icons/svg/aura.svg", exclusiveGroup: "g" })).toMatchObject({ img: "icons/svg/aura.svg", exclusiveGroup: "g" });
    expect(definitionsOf({ zed: { name: "Z" }, alpha: { name: "A" } }).map(d => d.id)).toEqual(["alpha", "zed"]);
  });

  it("a draft started from an existing condition counts as it and takes its icon", () => {
    expect(blankCondition()).toMatchObject({ name: "", kind: "condition", statuses: [], hud: true });
    expect(blankCondition({ id: "restrained", img: "r.svg" })).toMatchObject({ statuses: ["restrained"], img: "r.svg" });
  });
});

describe("custom conditions: problems and summary", () => {
  it("says what stops a draft from being saved", () => {
    const codes = (draft, context) => conditionProblems(draft, context).map(([code]) => code);
    expect(codes({ identifier: "glued", condition: glued })).toEqual([]);
    expect(codes({ identifier: "", condition: {} })).toEqual(["NomVide", "IdentifiantForme"]);
    expect(codes({ identifier: "glued", condition: glued }, { exists: id => id === "glued" })).toEqual(["IdentifiantPris"]);
    expect(codes({ identifier: "glued", condition: glued }, { exists: () => true, editing: true })).toEqual([]);
    expect(conditionProblems({ identifier: "glued", condition: glued }, { engineErrors: ["id: reserved"] })).toEqual([["Core", { error: "id: reserved" }]]);
    // The engine's verdict is not repeated while the identity itself is wrong.
    expect(codes({ identifier: "bad-id", condition: glued }, { engineErrors: ["id: shape"] })).toEqual(["IdentifiantForme"]);
    for ( const [code] of conditionProblems({ identifier: "", condition: {} }) ) expect(PROBLEM_CODES).toContain(code);
  });

  it("summarizes a condition in the order a GM reads it", () => {
    const nameOf = id => ({ restrained: "Restrained", prone: "Prone" })[id] ?? id;
    expect(summaryOf({ name: "Mark", kind: "marker" })).toEqual([["Marqueur", {}], ["RienDePlus", {}]]);
    expect(summaryOf({ name: "Mark", kind: "marker", immunity: true, hud: false }).map(([c]) => c)).toEqual(["MarqueurImmunite", "HorsHud"]);
    const lines = summaryOf({ ...glued, riders: ["prone"], changes: [{ key: "system.attributes.ac.bonus", value: -2 }], exclusiveGroup: "g" }, { nameOf });
    expect(lines).toEqual([["VraiEtat", {}], ["CompteComme", { list: "Restrained" }], ["PoseAussi", { list: "Prone" }], ["Effet.noMovement", {}],
      ["Changements", { n: 1, list: "system.attributes.ac.bonus -2" }], ["Groupe", { group: "g" }]]);
    for ( const [code] of lines ) expect(code.startsWith("Effet.") ? EFFECT_KEYS.includes(code.slice(6)) : SUMMARY_CODES.includes(code)).toBe(true);
  });
});

describe("custom conditions: in packs", () => {
  const world = { glued: normalizeCondition(glued), marked: normalizeCondition({ name: "Marked", statuses: ["glued"] }), lonely: normalizeCondition({ name: "Lonely" }) };

  it("finds the conditions rules cite, wherever they sit, and what those count as", () => {
    expect(citedConditions({ "my-spell": { saves: [{ onFail: { status: "marked" } }] } }, world)).toEqual(["glued", "marked"]);
    expect(citedConditions({ a: { effectEnds: ["status:glued"] }, b: { conditions: { "target.hasStatus": ["lonely"] } } }, world)).toEqual(["glued", "lonely"]);
    expect(citedConditions({ a: { status: "restrained" } }, world)).toEqual([]);
    expect(citedConditions(["lonely"], world)).toEqual(["lonely"]);
    expect(citedConditions({}, {})).toEqual([]);
  });

  it("reads a pack's table: good ones normalized, wrong ones as error lines", () => {
    expect(readConditions(undefined)).toEqual({ conditions: {}, errors: [] });
    expect(readConditions([]).errors).toHaveLength(1);
    const read = readConditions({ glued, "bad-id": glued, anon: { kind: "marker" }, refused: { name: "R" } },
      definition => (definition.id === "refused" ? ["no"] : []));
    expect(Object.keys(read.conditions)).toEqual(["glued"]);
    expect(read.errors).toHaveLength(3);
    expect(read.errors[2]).toBe("conditions.refused: no");
  });

  it("names the identifiers several sources declare, in merge order", () => {
    const plan = [{ source: "pack:a", conditions: { glued: {}, alone: {} } }, { source: "pack:b", conditions: { glued: {} } }];
    expect(conditionConflicts({ plan, world: ["glued", "mine"] })).toEqual([{ identifier: "glued", sources: ["pack:a", "pack:b", "world"] }]);
    expect(conditionConflicts({ plan: [{ source: "pack:a" }], world: [] })).toEqual([]);
  });
});

describe("custom conditions: in the library", () => {
  it("a condition is a row of its own kind, with no document behind it", () => {
    expect(LIBRARY_KINDS).toContain("condition");
    const row = conditionRow({ identifier: "glued", condition: world(), origin: "creation", bearers: 2, usedBy: ["Glue Bomb"], labels: ["Conditions"] });
    expect(row).toMatchObject({ key: "condition:glued", document: "Condition", uuid: null, kind: "condition", name: "Glued", origin: "creation",
      state: "valid", count: 2, automations: 1, condition: true });
    const fromPack = conditionRow({ identifier: "glued", condition: world(), origin: "pack", pack: { id: "p", title: "P" }, inForce: false });
    expect(fromPack).toMatchObject({ key: "condition:p:glued", originId: "p", originTitle: "P", state: "inactive" });
    expect(filterRows([row, fromPack], { query: "glue bomb" })).toEqual([row]);
    expect(filterRows([row, fromPack], { kinds: ["condition"], states: ["inactive"] })).toEqual([fromPack]);
  });
});

function world() { return normalizeCondition(glued); }
