import { describe, it, expect } from "vitest";
import {
  normalizeState, normalizeTable, normalizeStatesStore, withState, combineStates, blocksReactions, targetRules, attackModes, saveVerdict, immuneTo
} from "../module/scripts/core/states.mjs";

const exposed = { name: "Exposed", img: "x.svg", rules: { attackedWith: "advantage" } };
const helpless = { name: "Helpless", rules: { criticalOnHit: true, acBonus: -2, saveAutoFail: ["str", "dex"] } };
const distracted = { name: "Distracted", rules: { noReactions: true } };
const dazed = { name: "Dazed", rules: { inheritImmunity: ["stunned", "paralyzed"], attacksWith: "disadvantage" } };
const table = normalizeTable({ exposed, helpless, distracted, dazed }).table;

describe("homebrew conditions: validation", () => {
  it("refuses a bad id, a reserved id or a missing name", () => {
    expect(normalizeState("Bad Id", exposed).state).toBeNull();
    expect(normalizeState("prone", exposed, { reserved: ["prone"] }).errors[0].code).toBe("Reserved");
    expect(normalizeState("nameless", { rules: {} }).errors[0].code).toBe("Name");
  });
  it("keeps the valid rules, drops and reports the others", () => {
    const { state, errors } = normalizeState("odd", { name: "Odd", rules: { acBonus: 2, attackedWith: "sometimes", fly: true, saveAutoFail: ["luck"] } });
    expect(state.rules).toEqual({ acBonus: 2 });
    expect(errors.map(e => e.code)).toEqual(["BadRule", "UnknownRule", "BadRule"]);
    expect(state.img).toBe("icons/svg/aura.svg");
  });
  it("drops neutral values (false, 0, empty lists)", () => {
    expect(normalizeState("x1", { name: "X", rules: { noReactions: false, acBonus: 0, saveAutoFail: [], attacksWith: "" } }).state.rules).toEqual({});
  });
  it("writes and removes a state in the store", () => {
    const store = withState(normalizeStatesStore({}), "exposed", table.exposed);
    expect(Object.keys(store.entries)).toEqual(["exposed"]);
    expect(withState(store, "exposed", null).entries).toEqual({});
  });
  it("a later source replaces an earlier state of the same id", () => {
    const merged = combineStates([["campagne", { exposed: table.exposed }], ["world", { exposed: { ...table.exposed, name: "Open" } }]]);
    expect(merged.exposed).toMatchObject({ name: "Open", source: "world" });
  });
});

describe("homebrew conditions: rules", () => {
  it("Reactions blocked only by a state that says so", () => {
    expect(blocksReactions(new Set(["distracted"]), table)).toBe(true);
    expect(blocksReactions(new Set(["exposed", "prone"]), table)).toBe(false);
  });
  it("target rules add up the AC modifiers and turn hits into Critical Hits", () => {
    expect(targetRules(["helpless", "exposed"], table)).toEqual({ acBonus: -2, criticalOnHit: true });
    expect(targetRules([], table)).toEqual({ acBonus: 0, criticalOnHit: false });
  });
  it("attack modes come from the attacker's and the target's states, by name", () => {
    expect(attackModes(new Set(["dazed"]), new Set(["exposed"]), table)).toEqual({ advantage: ["Exposed"], disadvantage: ["Dazed"] });
  });
  it("a save of a listed ability fails outright, others are left to the roll", () => {
    expect(saveVerdict(new Set(["helpless"]), "dex", table)).toBe(false);
    expect(saveVerdict(new Set(["helpless"]), "wis", table)).toBeNull();
    expect(saveVerdict(new Set(["helpless"]), null, table)).toBeNull();
  });
  it("immunity: its own id, or an inherited condition", () => {
    expect(immuneTo("dazed", new Set(["paralyzed"]), table)).toBe(true);
    expect(immuneTo("dazed", new Set(["charmed"]), table)).toBe(false);
    expect(immuneTo("exposed", ["exposed"], table)).toBe(true);
  });
});
