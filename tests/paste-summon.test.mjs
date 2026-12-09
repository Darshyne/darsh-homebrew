import { describe, it, expect } from "vitest";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { CORE } from "./das-core.mjs";
import { draftFrom } from "../module/scripts/core/draft.mjs";
import { fieldsFrom, itemDataFrom, descriptionOf } from "../module/scripts/core/import.mjs";
import { summaryOf } from "../module/scripts/core/summary.mjs";

/**
 * A summoning spell pasted with its creature's stat block (DAS · Core §612): the block is cut from the rules, the creature is created
 * from it (runtime, not tested here) and the spell gets a summon activity for it. The reader is DAS · Core's (DAS_CORE); the text is
 * INVENTED.
 */
const core = file => import(pathToFileURL(resolve(CORE, "module/scripts/core", file)).href);
const { readText } = await core("text/spell-text.mjs");
const { RECIPES } = await core("content/recipes.mjs");

const TEXT = ["Call Lantern Wisp", "Level 3 Conjuration", "Casting Time: Action", "Range: 60 feet", "Components: V, S", "Duration: Concentration, up to 1 hour", "",
  "You call a lantern wisp in an unoccupied space you can see within range. It uses the Lantern Wisp stat block. In combat, the wisp shares your Initiative count, but it takes its turn immediately after yours.",
  "", "Lantern Wisp", "Small Elemental, Neutral", "AC 12 + the spell's level", "HP 20 + 10 for each spell level above 3", "Speed 0 ft., Fly 40 ft. (hover)",
  "STR 4 DEX 16 CON 12 INT 6 WIS 12 CHA 8", "Senses Darkvision 60 ft., Passive Perception 11", "Languages understands the languages you know",
  "CR None (XP 0; PB equals your Proficiency Bonus)", "Actions",
  "Flicker. Ranged Attack Roll: Bonus equals your spell attack modifier, range 60 ft. Hit: 1d8 + 3 + the spell's level Fire damage."].join("\n");
let n = 0;
const randomId = () => `id${String(++n).padStart(14, "0")}`;
const UUID = "Compendium.world.darsh-homebrew-creatures.Actor.abcdefghijklmnop";

describe("family 4: a pasted summoning spell", () => {
  it("keeps the creature's block, ticked, with what grows with the spell's level", () => {
    const reading = readText({ text: TEXT, language: "en" });
    const { fields, marks } = fieldsFrom(reading, {});
    expect(fields.summon).toMatchObject({ apply: true, name: "Lantern Wisp", uuid: null,
      scaling: { ac: "@item.level", hp: "10 * (@item.level - 3)", attackDamage: "@item.level", matchAttacks: true } });
    expect(fields.summon.text.startsWith("Lantern Wisp")).toBe(true);
    expect(marks.summon).toBe("read");
    // No attack of the creature's block becomes an attack of the spell.
    expect(fields.activity.kind).not.toBe("attack");
  });
  it("builds a summon activity for the created creature: one profile, the bonuses, the caster's attack bonus", () => {
    const reading = readText({ text: TEXT, language: "en" });
    const { fields } = fieldsFrom(reading, {});
    const item = itemDataFrom({ ...fields, summon: { ...fields.summon, uuid: UUID } }, { description: descriptionOf(reading.text), randomId });
    const summon = Object.values(item.system.activities).find(a => a.type === "summon");
    expect(summon.bonuses).toMatchObject({ ac: "@item.level", hp: "10 * (@item.level - 3)", attackDamage: "@item.level" });
    expect(summon.match).toMatchObject({ attacks: true, saves: false, disposition: true });
    expect(summon.profiles).toEqual([expect.objectContaining({ count: "1", uuid: UUID })]);
    expect(summon.summon).toEqual({ mode: "", prompt: true });
  });
  it("builds no summon activity when unticked, or before the creature exists", () => {
    const reading = readText({ text: TEXT, language: "en" });
    const { fields } = fieldsFrom(reading, {});
    const types = data => Object.values(data.system.activities ?? {}).map(a => a.type);
    expect(types(itemDataFrom(fields, { description: "", randomId }))).not.toContain("summon");
    expect(types(itemDataFrom({ ...fields, summon: { ...fields.summon, apply: false, uuid: UUID } }, { description: "", randomId }))).not.toContain("summon");
  });
  it("puts the scaling « on the sheet » while the creature is kept", () => {
    const reading = readText({ text: TEXT, language: "en" });
    const { fields } = fieldsFrom(reading, {});
    const draft = draftFrom(reading, { catalogue: RECIPES });
    expect(summaryOf(reading, draft, fields, { catalogue: RECIPES }).sheet.map(l => l.kind)).toContain("summonScaling");
  });
});
