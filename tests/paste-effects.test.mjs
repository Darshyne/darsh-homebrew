import { describe, it, expect } from "vitest";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { CORE } from "./das-core.mjs";
import { draftFrom } from "../module/scripts/core/draft.mjs";
import { fieldsFrom, itemDataFrom, changesOf, descriptionOf } from "../module/scripts/core/import.mjs";
import { summaryOf } from "../module/scripts/core/summary.mjs";

/**
 * Buffs read in a pasted text built as dnd5e effects (Resistance, AC, Speed, Fly Speed, Temporary Hit Points, Advantage on saves).
 * The reader is DAS · Core's (DAS_CORE); every text here is INVENTED, imitating a printed spell's wording.
 */
const core = file => import(pathToFileURL(resolve(CORE, "module/scripts/core", file)).href);
const { readText } = await core("text/spell-text.mjs");
const { RECIPES } = await core("content/recipes.mjs");

const spell = (body, { range="Self", duration="Concentration, up to 10 minutes" }={}) => ["Ember Mantle", "Level 3 Abjuration", "Casting Time: Action",
  `Range: ${range}`, "Components: V, S", `Duration: ${duration}`, body].join("\n");
let n = 0;
const randomId = () => `id${String(++n).padStart(14, "0")}`;
const pasted = text => {
  const reading = readText({ text, language: "en" });
  const { fields, marks } = fieldsFrom(reading, {});
  return { reading, fields, marks, item: itemDataFrom(fields, { description: descriptionOf(reading.text), randomId }) };
};

describe("family 2: buffs built as dnd5e effects", () => {
  it("builds Resistance on oneself, ticked, applied by a utility activity for the spell's duration", () => {
    const { fields, item } = pasted(spell("Embers swirl around you. Until the spell ends, you have Resistance to Fire and Cold damage."));
    expect(fields.buffs).toEqual([expect.objectContaining({ what: "resistance", values: { types: ["fire", "cold"] }, apply: true })]);
    const [activity] = Object.values(item.system.activities);
    expect(activity.type).toBe("utility");
    expect(activity.target.affects.type).toBe("self");
    expect(item.effects).toHaveLength(1);
    expect(activity.effects).toEqual([{ _id: item.effects[0]._id }]);
    expect(item.effects[0].system.changes).toEqual([
      { key: "system.traits.dr.value", value: "fire", type: "add" }, { key: "system.traits.dr.value", value: "cold", type: "add" }]);
    expect(item.effects[0].duration).toEqual({ value: 600, units: "seconds" });
  });
  it("builds an AC bonus and a Speed increase on a touched creature", () => {
    const { item } = pasted(spell("You touch a willing creature. It gains a +2 bonus to AC, and its Speed increases by 10 feet for the duration.", { range: "Touch", duration: "1 hour" }));
    const [activity] = Object.values(item.system.activities);
    expect(activity.target.affects).toEqual(expect.objectContaining({ type: "creature", count: "1" }));
    expect(item.effects[0].system.changes).toEqual([
      { key: "system.attributes.ac.bonus", value: "2", type: "add" },
      { key: "system.attributes.movement.speeds.walk", value: "10", type: "add" }]);
    expect(item.effects[0].duration).toEqual({ value: 3600, units: "seconds" });
  });
  it("builds a Fly Speed, a minimum AC and Advantage on listed saves", () => {
    expect(changesOf({ what: "speed", values: { movement: "fly", op: "upgrade", value: 40 } })).toEqual([{ key: "system.attributes.movement.speeds.fly", value: "40", type: "upgrade" }]);
    expect(changesOf({ what: "speed", values: { movement: "walk", op: "multiply", value: 2 } })).toEqual([{ key: "system.attributes.movement.multiplier", value: "2", type: "multiply" }]);
    expect(changesOf({ what: "acMin", values: { value: 15 } })).toEqual([{ key: "system.attributes.ac.min", value: "15", type: "upgrade" }]);
    const { fields } = pasted(spell("For the duration, you have Advantage on Wisdom and Charisma saving throws, and you gain a flying speed of 40 feet."));
    expect(fields.buffs.map(b => [b.what, b.values])).toEqual([["saveMode", { abilities: ["wis", "cha"], mode: 1 }], ["speed", { movement: "fly", op: "upgrade", value: 40 }]]);
  });
  it("grants Temporary Hit Points by a healing activity of type temphp", () => {
    const { item } = pasted(spell("A mantle of ash hardens on you. You gain 8 Temporary Hit Points.", { duration: "1 hour" }));
    const [activity] = Object.values(item.system.activities);
    expect(activity.type).toBe("heal");
    expect(activity.healing).toEqual(expect.objectContaining({ bonus: "8", types: ["temphp"] }));
  });
  it("proposes options and conditional statements unticked, and builds nothing for them", () => {
    const choice = pasted(spell("The mantle is of embers or of frost, as you choose. The ember mantle grants you Resistance to Cold damage, and the frost mantle grants you Resistance to Fire damage."));
    expect(choice.fields.buffs.map(b => b.apply)).toEqual([false, false]);
    expect(choice.item.system.activities ?? {}).toEqual({});
    const cond = pasted(spell("While you stand in bright light, you have Resistance to Radiant damage."));
    expect(cond.fields.buffs.map(b => b.apply)).toEqual([false]);
  });
  it("does not read Advantage on saves against a condition as Advantage on every save", () => {
    const { fields } = pasted(spell("You have Advantage on saving throws to avoid or end the Charmed condition."));
    expect(fields.buffs).toEqual([]);
  });
  it("builds no buff beside a save of the text: whom it falls on would be a guess", () => {
    const { fields } = pasted(spell("Each creature in a 15-foot Emanation makes a Dexterity saving throw, taking 3d6 Fire damage on a failed save. You have Resistance to Fire damage for the duration."));
    expect(fields.activity.kind).toBe("save");
    expect(fields.buffs).toEqual([]);
  });
  it("puts a kept buff « on the sheet » in the summary, an unticked one « by hand »", () => {
    const text = spell("Embers swirl around you. You have Resistance to Fire damage for the duration.");
    const reading = readText({ text, language: "en" });
    const { fields } = fieldsFrom(reading, {});
    const draft = draftFrom(reading, { catalogue: RECIPES });
    expect(summaryOf(reading, draft, fields, { catalogue: RECIPES }).sheet.map(l => l.kind)).toContain("activeEffect");
    fields.buffs[0].apply = false;
    expect(summaryOf(reading, draft, fields, { catalogue: RECIPES }).manual.map(l => [l.kind, l.reason])).toContainEqual(["activeEffect", "notOnSheet"]);
  });
});

describe("family 3: rules riding on an effect get one to ride on", () => {
  it("a save with no condition gets a plain effect named after the spell when a rule rides on it", () => {
    const { fields, item } = pasted(spell("The target makes a Wisdom saving throw. On a failed save, the target is outlined in light. Attack rolls against the target have Advantage if the attacker can see it.",
      { range: "60 feet", duration: "Concentration, up to 1 minute" }));
    expect(fields.carrier).toBe(true);
    const [activity] = Object.values(item.system.activities);
    expect(activity.type).toBe("save");
    expect(item.effects).toEqual([expect.objectContaining({ name: "Ember Mantle", statuses: [], duration: { value: 60, units: "seconds" } })]);
    expect(activity.effects).toEqual([{ _id: item.effects[0]._id, onSave: false }]);
  });
  it("a condition the GM keeps carries the rules itself: no second effect", () => {
    const { fields, item } = pasted(spell("The target makes a Wisdom saving throw. On a failed save, it has the Stunned condition. A stunned target can make a Wisdom saving throw at the end of each of its turns, ending the effect on itself on a success.",
      { range: "60 feet", duration: "1 minute" }));
    fields.status.apply = true;
    const data = itemDataFrom(fields, { description: "", randomId });
    expect(data.effects.map(e => e.statuses)).toEqual([["stunned"]]);
  });
  it("a Self spell whose rule rides on the caster's effect gets a utility activity on oneself", () => {
    const { item } = pasted(spell("For the duration, any creature has Disadvantage on attack rolls against you."));
    const [activity] = Object.values(item.system.activities);
    expect(activity).toMatchObject({ type: "utility", target: { affects: { type: "self" } } });
    expect(item.effects).toHaveLength(1);
    expect(item.effects[0].system).toBeUndefined();
  });
});

describe("family 5: a light shed by the bearer of the item's effect", () => {
  it("gets a plain effect to shine from; light filling the area needs none", () => {
    const lit = pasted(spell("The target makes a Dexterity saving throw. On a failed save, the smouldering target sheds Dim Light in a 10-foot radius.",
      { range: "60 feet", duration: "1 minute" }));
    expect(lit.fields.carrier).toBe(true);
    expect(lit.item.effects).toEqual([expect.objectContaining({ name: "Ember Mantle", statuses: [] })]);
    const dark = pasted(spell("A 10-foot-radius Sphere of magical Darkness spreads from a point within range.", { range: "60 feet", duration: "10 minutes" }));
    expect(dark.fields.carrier).toBe(false);
  });
});
