import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { CORE } from "./das-core.mjs";
import { knownState, KNOWN_STATES, ruleNeeds, missingForRule, RULE_NEEDS } from "../module/scripts/core/known.mjs";
import { buildNameIndex, findByIdentifier } from "../module/scripts/core/recognize.mjs";

/** The first line of the paste review (core/known.mjs): already here and automated, automated but missing here, already here, or new. */
describe("is the pasted spell already known?", () => {
  it("automated: a match DAS automates, or an item under the identifier while rules exist — with where it is", () => {
    const hit = { name: "Ember Lash", status: "rules", packLabel: "Spells", packageTitle: "Some Module" };
    expect(knownState({ hits: [hit, { name: "Ember Lash", status: "data" }] }))
      .toEqual({ state: "automated", automated: ["Ember Lash"], identifier: null, where: hit });
    const carrier = { name: "Lash of Embers", packLabel: "Items", packageTitle: "My World" };
    expect(knownState({ hits: [], byIdentifier: [carrier], coreRules: { identifier: "ember-lash", keys: ["triggers"] } }))
      .toEqual({ state: "automated", automated: ["Lash of Embers"], identifier: "ember-lash", where: carrier });
  });

  it("ruleOnly: rules exist under the identifier and no item here carries them — only the item is missing", () => {
    expect(knownState({ hits: [], coreRules: { identifier: "ember-lash", keys: ["triggers"] } }))
      .toEqual({ state: "ruleOnly", automated: [], identifier: "ember-lash", where: null });
    // An item under the identifier without any rule is only "exists" through its name, never "automated".
    expect(knownState({ hits: [], byIdentifier: [{ name: "Ember Lash" }], coreRules: null }).state).toBe("new");
  });

  it("checking while a verdict is being read; exists when it is here and nothing automates it; new otherwise", () => {
    expect(knownState({ hits: [{ name: "Ember Lash" }] }).state).toBe("checking");
    expect(knownState({ hits: [{ name: "Ember Lash" }], coreRules: { identifier: "ember-lash", keys: ["triggers"] } }).state).toBe("checking");
    expect(knownState({ hits: [{ name: "Ember Lash", status: "data" }, { name: "Ember Lash", status: null }] }).state).toBe("exists");
    expect(knownState({ hits: [], coreRules: null }).state).toBe("new");
    expect(knownState().state).toBe("new");
    expect(knownState({ coreRules: { identifier: "x", keys: [] } }).state).toBe("new");
  });

  it("its states are the ones the lang files name", () => {
    expect(KNOWN_STATES).toEqual(["automated", "ruleOnly", "checking", "exists", "new"]);
  });
});

describe("the name index also finds an item by its dnd5e identifier", () => {
  it("whatever its name, best source first, of the asked type", () => {
    const index = buildNameIndex([
      { documentName: "Item", rank: "module", packId: "m.spells", packLabel: "Spells", packageTitle: "A Module",
        entries: [{ uuid: "Compendium.m.spells.Item.a", name: "Lash of Embers", type: "spell", system: { identifier: "ember-lash" } }] },
      { documentName: "Item", rank: "world", packId: null, packLabel: "Items", packageTitle: "World",
        entries: [{ uuid: "Item.b", name: "Ember Whip", type: "spell", identifier: "ember-lash" }, { uuid: "Item.c", name: "Ember Lash", type: "feat", identifier: "ember-lash" }] }
    ]);
    expect(findByIdentifier(index, { identifier: "ember-lash", types: ["spell"] }).map(h => h.uuid)).toEqual(["Item.b", "Compendium.m.spells.Item.a"]);
    expect(findByIdentifier(index, { identifier: "ember-lash" })).toHaveLength(3);
    expect(findByIdentifier(index, { identifier: "frost-darts" })).toEqual([]);
  });
});

/**
 * What an existing rule needs from the item it automates. The rules are registered through DAS · Core's own `content.register`
 * (runtime/content/content.mjs `registerExternal`, validated like any module's table) under an INVENTED identifier, then read back from
 * the merged content (`api.content.shipped`).
 */
describe("what an existing rule works on, and what the created item lacks", () => {
  const SOURCE = "homebrew-test-rule-needs";
  let content;
  let runtime;
  beforeAll(async () => {
    const url = p => pathToFileURL(resolve(CORE, p)).href;
    content = await import(url("module/scripts/content/index.mjs"));
    runtime = await import(url("module/scripts/runtime/content/content.mjs"));
  });
  afterAll(() => content?.unregisterTable(SOURCE));

  it("a hit on the item, a melee test on the activity, a weapon of the caster: a melee attack (or an enchanted weapon)", () => {
    const table = {
      "invented-thunder-step": {
        enchantTarget: "ownWeapon", oneAttack: true,
        effectEnds: { "mark:invented-thunder-step": "casterTurnStart" },
        triggers: [
          { on: "hit", do: [{ type: "mark", mark: "invented-thunder-step", label: "Marque.DegatsAuDeplacement", seconds: 6, ofItem: true }] },
          { on: "movesWillingly", via: "effect", fromMark: "invented-thunder-step", distance: { value: 5, units: "ft" },
            do: [{ type: "damage", to: "bearer", formula: "1d8", damageType: "thunder" }, { type: "remove" }] },
          { on: "preDamageRoll", if: { "activity.isMelee": true }, do: [{ type: "damage", formula: "1d8", damageType: "thunder" }] }
        ]
      },
      "invented-frost-snare": { triggers: [{ on: "failedSave", do: [{ type: "status", status: "restrained" }] }] }
    };
    const result = runtime.registerExternal(SOURCE, table);
    expect(Object.keys(result.rejected ?? {})).toEqual([]);
    expect(content.registeredTables()[SOURCE]).toEqual(["invented-thunder-step", "invented-frost-snare"]);

    const step = ruleNeeds(content.CONTENT["invented-thunder-step"]);
    expect(step).toEqual(["meleeAttack"]);
    expect(missingForRule(step, { kinds: ["attack"], melee: true })).toEqual([]);
    expect(missingForRule(step, { kinds: ["enchant"] })).toEqual([]);
    expect(missingForRule(step, { kinds: ["attack"], melee: false })).toEqual(["meleeAttack"]);
    expect(missingForRule(step, { kinds: ["save"] })).toEqual(["meleeAttack"]);
    expect(missingForRule(step, { kinds: [] })).toEqual(["meleeAttack"]);

    const snare = ruleNeeds(content.CONTENT["invented-frost-snare"]);
    expect(snare).toEqual(["save"]);
    expect(missingForRule(snare, { kinds: ["save"] })).toEqual([]);
    expect(missingForRule(snare, { kinds: ["attack"] })).toEqual(["save"]);
  });

  it("nothing sure to check: no need; every need has a label", () => {
    expect(ruleNeeds(null)).toEqual([]);
    expect(ruleNeeds({ triggers: [{ on: "turnStart", do: [] }] })).toEqual([]);
    expect(ruleNeeds({ enchantTarget: "weapon" })).toEqual(["enchant"]);
    expect(ruleNeeds({ summon: {} })).toEqual(["summon"]);
    expect(ruleNeeds({ triggers: [{ on: ["hit", "failedSave"], do: [] }] }).sort()).toEqual(["attack", "save"]);
    expect([...RULE_NEEDS].sort()).toEqual(["attack", "enchant", "meleeAttack", "save", "summon"]);
  });
});
