import { describe, it, expect } from "vitest";
import { describeVerdict, originOf, summarizeActor, assessItem, ORIGIN_KINDS, STATUSES, ASSESSMENTS } from "../module/scripts/core/verdict.mjs";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { CORE } from "./das-core.mjs";

const OWN = "darsh-homebrew";
const ctx = { ownSource: OWN };
const base = { status: "none", applies: true, identifier: "frost-wave", identifierFrom: "item", layers: [], keys: [], dataOnly: false,
  data: { activities: {}, effects: 0 } };

describe("item verdict, in the workshop's words", () => {
  it("names who brings a layer", () => {
    expect(originOf({ layer: "shipped", source: null }, OWN)).toEqual({ kind: "engine", id: null });
    expect(originOf({ layer: "registered", source: OWN }, OWN)).toEqual({ kind: "creations", id: null });
    expect(originOf({ layer: "registered", source: "pack:winter" }, OWN)).toEqual({ kind: "pack", id: "winter" });
    expect(originOf({ layer: "registered", source: "some-module" }, OWN)).toEqual({ kind: "module", id: "some-module" });
    for ( const layer of ["text", "enchant", "world", "item"] ) expect(originOf({ layer, source: null }, OWN)).toEqual({ kind: layer, id: null });
    expect(ORIGIN_KINDS).toContain(originOf({ layer: "world", source: null }, OWN).kind);
  });

  it("no verdict (older engine): nothing to show", () => {
    expect(describeVerdict(null, ctx)).toBe(null);
  });

  it("rules: origins with their keys, redundant ones marked, and the note for a table that repeats the engine", () => {
    const view = describeVerdict({ ...base, status: "rules", keys: ["recast", "aura"], layers: [
      { layer: "shipped", source: null, keys: ["recast"], redundant: [] },
      { layer: "registered", source: "pack:winter", keys: ["recast", "aura"], redundant: ["recast"] }
    ] }, ctx);
    expect(view.status).toBe("rules");
    expect(view.origins).toEqual([
      { kind: "engine", id: null, keys: [{ key: "recast", redundant: false }], unresolved: [] },
      { kind: "pack", id: "winter", keys: [{ key: "recast", redundant: true }, { key: "aura", redundant: false }], unresolved: [] }
    ]);
    expect(view.notes).toEqual(["Redundant"]);
    expect(view.unresolved).toEqual([]);
    expect(view.alias).toBe(null);
  });

  it("an alias: the identifier the item carries is kept beside the one it is read under", () => {
    const view = describeVerdict({ ...base, identifierFrom: "alias", alias: "wave-of-frost" }, ctx);
    expect(view.identifier).toBe("frost-wave");
    expect(view.identifierFrom).toBe("alias");
    expect(view.alias).toBe("wave-of-frost");
    // An alias is only said with its origin.
    expect(describeVerdict({ ...base, alias: "wave-of-frost" }, ctx).alias).toBe(null);
  });

  it("role selectors that found nothing on the item: named with who wrote the rule, and a note", () => {
    const view = describeVerdict({ ...base, status: "rules", keys: ["curesOn"], layers: [
      { layer: "registered", source: "pack:winter", keys: ["curesOn"], redundant: [], unresolved: ["@attack"] },
      { layer: "world", source: null, keys: [], redundant: [], unresolved: ["@effect:2"] }
    ], unresolved: [
      { layer: "registered", source: "pack:winter", key: "usageLimits", selector: "@attack", reason: "none" },
      { layer: "world", source: null, key: "savedEffects", selector: "@effect:2" }
    ], selectors: [{ layer: "registered", source: "pack:winter", key: "curesOn", selector: "@save:wis", id: "importSave000001" }] }, ctx);
    expect(view.unresolved).toEqual([
      { kind: "pack", id: "winter", key: "usageLimits", selector: "@attack", reason: "none" },
      { kind: "world", id: null, key: "savedEffects", selector: "@effect:2", reason: "none" }
    ]);
    expect(view.selectors).toEqual([{ kind: "pack", id: "winter", key: "curesOn", selector: "@save:wis", target: "importSave000001" }]);
    // Several alike, no rank: told apart from "nothing".
    expect(describeVerdict({ ...base, unresolved: [{ layer: "world", source: null, key: "curesOn", selector: "@save", reason: "several" }] }, ctx)
      .unresolved[0].reason).toBe("several");
    expect(describeVerdict(base, ctx).selectors).toEqual([]);
    expect(view.origins.map(o => o.unresolved)).toEqual([["@attack"], ["@effect:2"]]);
    expect(view.notes).toEqual(["Unresolved"]);
  });

  it("notes: content not applied at this level, data fix only, no identifier", () => {
    expect(describeVerdict({ ...base, status: "rules", applies: false, layers: [{ layer: "world", source: null, keys: ["recast"], redundant: [] }] }, ctx).notes).toEqual(["NotApplied"]);
    expect(describeVerdict({ ...base, status: "data", dataOnly: true, data: { activities: { save: 1 }, effects: 0 } }, ctx).notes).toEqual(["DataOnly"]);
    expect(describeVerdict({ ...base, identifier: null, identifierFrom: null }, ctx).notes).toEqual(["NoIdentifier"]);
    // A status applied or not only matters when there are rules.
    expect(describeVerdict({ ...base, status: "data", applies: false, data: { activities: { attack: 1 }, effects: 0 } }, ctx).notes).toEqual([]);
  });

  it("data: the activities by type; an unknown status or identifier origin is not passed on", () => {
    const view = describeVerdict({ ...base, status: "data", data: { activities: { attack: 1, save: 2 }, effects: 3 } }, ctx);
    expect(view.activities).toEqual([{ type: "attack", count: 1 }, { type: "save", count: 2 }]);
    expect(view.effects).toBe(3);
    const odd = describeVerdict({ ...base, status: "tested", identifierFrom: "elsewhere" }, ctx);
    expect(odd.status).toBe("none");
    expect(odd.identifierFrom).toBe(null);
  });

  it("is there something left to do? automated, dnd5e enough, what is not automated, or why DAS cannot tell", () => {
    const data = describeVerdict({ ...base, status: "data", data: { activities: { save: 1 }, effects: 0 } }, ctx);
    const draft = (over={}) => ({ proposals: [], gaps: [], unread: [], hasText: true, language: { read: "en", rulesRead: true }, ...over });
    expect(assessItem(null, null)).toBe(null);
    expect(assessItem(describeVerdict({ ...base, status: "rules" }, ctx), null).state).toBe("automated");
    const engine = describeVerdict({ ...base, status: "engine", handled: ["multiattack"] }, ctx);
    expect(engine.handled).toEqual(["multiattack"]);
    expect(assessItem(engine, null).state).toBe("automated");
    expect(assessItem(data, null).state).toBe("notRead");
    expect(assessItem(data, { draft: draft(), status: "automated" }).state).toBe("dnd5eEnough");
    const missing = assessItem(data, { status: "partial", draft: draft({
      proposals: [{ state: "read", kinds: ["forcedMove"] }, { state: "covered", kinds: ["outcomeStatus"] }, { state: "toCheck", kinds: ["forcedMove", "teleport"] }],
      gaps: [{ gap: "noBrick", kind: "willinglyMoves" }], unread: ["x"] }) });
    expect(missing).toEqual({ state: "toAutomate", missing: ["forcedMove", "teleport", "willinglyMoves"], unread: 1 });
    expect(assessItem(data, { draft: draft({ hasText: false }), status: "nothingRead" }).state).toBe("noText");
    expect(assessItem(data, { draft: draft({ language: { read: "fr", rulesRead: false } }), status: "nothingRead" }).state).toBe("notEnglish");
    expect(assessItem(data, { draft: draft(), status: "nothingRead" }).state).toBe("unrecognised");
  });

  it("an actor: items with nothing to show counted, the others from the most to the least in need of attention", () => {
    const rules = { ...base, status: "rules", layers: [{ layer: "shipped", source: null, keys: ["recast"], redundant: [] }] };
    const data = { ...base, status: "data", data: { activities: { attack: 1 }, effects: 0 } };
    const read = (status, over={}) => ({ status, draft: { proposals: [], gaps: [], unread: [], hasText: true, language: { read: "en", rulesRead: true }, ...over } });
    const out = summarizeActor([{ id: "a", name: "Zeal", verdict: rules }, { id: "b", name: "Rope", verdict: base, read: read("nothingRead", { hasText: false }) },
      { id: "c", name: "Bolt", verdict: data, read: read("automated") }, { id: "d", name: "Arc", verdict: data, read: read("partial", { gaps: [{ kind: "teleport" }] }) },
      { id: "f", name: "Hush", verdict: base, read: read("nothingRead") }, { id: "e", name: "Old", verdict: null }], ctx);
    expect(out.hidden).toBe(1);
    expect(out.counts).toEqual(Object.fromEntries(ASSESSMENTS.map(s => [s, { toAutomate: 1, unrecognised: 1, dnd5eEnough: 1, automated: 1 }[s] ?? 0])));
    expect(out.rows.map(r => r.name)).toEqual(["Arc", "Hush", "Bolt", "Zeal"]);
  });
});

/** The engine's own verdict, when its code is at hand and has it: the workshop reads the real thing, not a guess of its shape. */
describe("with the engine's verdict", async () => {
  const file = resolve(CORE, "module/scripts/core/content/verdict.mjs");
  const mod = existsSync(file) ? await import(pathToFileURL(file).href) : null;
  it.skipIf(!mod)("statuses and layers are the ones the workshop knows", () => {
    expect([...mod.VERDICT_STATUSES]).toEqual([...STATUSES]);
    const verdict = mod.verdictFrom({ identifier: { id: "frost-wave", from: "item" }, activities: ["save"], layers: [
      { layer: "shipped", entry: { recast: true } }, { layer: "registered", source: "pack:winter", entry: { recast: true } }] });
    const view = describeVerdict(verdict, ctx);
    expect(view.status).toBe("rules");
    expect(view.origins.map(o => o.kind)).toEqual(["engine", "pack"]);
    expect(view.notes).toEqual(["Redundant"]);
    for ( const layer of mod.VERDICT_LAYERS ) expect(ORIGIN_KINDS).toContain(originOf({ layer, source: "x" }, OWN).kind);
  });
});

describe("the Homebrew entry of a sheet: greyed when DAS already automates", async () => {
  const { entryDone, actorEntryDone } = await import("../module/scripts/core/verdict.mjs");
  it("an item: rules that apply, or handled in the engine's code; never a creation, never an item without rule", () => {
    expect(entryDone({ status: "rules", applies: true })).toBe(true);
    expect(entryDone({ status: "rules", applies: false })).toBe(false);
    expect(entryDone({ status: "engine" })).toBe(true);
    expect(entryDone({ status: "data" })).toBe(false);
    expect(entryDone({ status: "none" })).toBe(false);
    expect(entryDone({ status: "rules", applies: true }, { creation: true })).toBe(false);
    expect(entryDone(null)).toBe(false);
  });
  it("an actor: every item that does something is done; items without activity nor rule do not count", () => {
    const rules = { verdict: { status: "rules", applies: true } };
    const none = { verdict: { status: "none" } };
    expect(actorEntryDone([rules, none, { verdict: { status: "engine" } }])).toBe(true);
    expect(actorEntryDone([rules, { verdict: { status: "data" } }])).toBe(false);
    expect(actorEntryDone([rules, { ...rules, creation: true }])).toBe(false);
    expect(actorEntryDone([none])).toBe(false);
    expect(actorEntryDone([])).toBe(false);
  });
});
