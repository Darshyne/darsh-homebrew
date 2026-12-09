import { describe, it, expect } from "vitest";
import { existsSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { CORE } from "./das-core.mjs";
import { creatureFieldsFrom, featureItemFrom, actorDataFrom, featureIdentifiers, featureVerdict, plainActivities, plainEffects,
  withCreatureIdentifier, spellcastingOf, spellKey, castActivitiesOf } from "../module/scripts/core/creature.mjs";
import { normalizeCreatures, withCreature, withoutCreature, creatureOfFeature, featureUuid } from "../module/scripts/core/creatures.mjs";
import { normalizeStore, withCreation, compileTable } from "../module/scripts/core/creations.mjs";
import { draftFrom } from "../module/scripts/core/draft.mjs";

/**
 * Creatures from a pasted stat block. The reader and the stat blocks are the engine's (DAS_CORE: `core/text/statblock.mjs`,
 * `tests/fixtures/srd-statblocks.mjs` — SRD 5.2 / 5.1, CC-BY-4.0, attribution in that folder's README, and invented creatures).
 * Skipped with an engine that has no stat-block reader yet.
 */
const hasReader = existsSync(resolve(CORE, "module/scripts/core/text/statblock.mjs"));
const core = file => import(pathToFileURL(resolve(CORE, file)).href);
const { readStatBlock } = hasReader ? await core("module/scripts/core/text/statblock.mjs") : {};
const { readsText } = hasReader ? await core("module/scripts/core/text/npc-feature.mjs") : {};
const { STATBLOCKS } = hasReader ? await core("tests/fixtures/srd-statblocks.mjs") : { STATBLOCKS: [] };
const { readText } = await core("module/scripts/core/text/spell-text.mjs");
const { RECIPES, buildEntry } = await core("module/scripts/core/content/recipes.mjs");
const { validateEntry } = await core("module/scripts/core/content/content.mjs");

let n = 0;
const randomId = () => `id${String(++n).padStart(14, "0")}`;
const fields = id => creatureFieldsFrom(readStatBlock(STATBLOCKS.find(f => f.id === id).text)).fields;
const item = (f, name) => featureItemFrom(f.features.find(x => x.name === name), { randomId });

describe.skipIf(!hasReader)("a stat block becomes dnd5e 6 NPC data", () => {
  it("the header: abilities, saves, skills, defences, senses, languages, CR", () => {
    const f = fields("adult-red-dragon-2024");
    const a = actorDataFrom(f, {});
    expect(a.type).toBe("npc");
    expect(a.system.identifier).toBe("adult-red-dragon");
    expect(a.system.abilities.dex).toEqual({ value: 10, proficient: 1 });
    expect(a.system.abilities.str).toEqual({ value: 27, proficient: 0 });
    expect(a.system.skills.prc).toEqual({ value: 2 });
    expect(a.system.skills.ste).toEqual({ value: 1 });
    expect(a.system.attributes.init.bonus).toBe("@prof * 2");
    expect(a.system.attributes.hp).toEqual({ value: 256, max: 256, formula: "19d12 + 133" });
    expect(a.system.attributes.movement).toMatchObject({ walk: "40", climb: "40", fly: "80", units: "ft", hover: false });
    expect(a.system.attributes.senses.ranges).toMatchObject({ darkvision: 120, blindsight: 60 });
    expect(a.system.traits.di.value).toEqual(["fire"]);
    expect(a.system.traits.size).toBe("huge");
    expect(a.system.details.type).toMatchObject({ value: "dragon", subtype: "Chromatic" });
    expect(a.system.details.cr).toBe(17);
    expect(a.system.resources.legact.max).toBe(3);
    expect(a.system.resources.legres.max).toBe(3);
    expect(a.system.resources.lair.value).toBe(true);
  });

  it("2014: AC note, saving throw line, natural armour", () => {
    const a = actorDataFrom(fields("young-red-dragon-2014"), {});
    expect(a.system.attributes.ac).toEqual({ calc: "natural", flat: 18 });
    expect(Object.entries(a.system.abilities).filter(([, v]) => v.proficient).map(([k]) => k)).toEqual(["dex", "con", "wis", "cha"]);
    expect(a.system.source.rules).toBe("2014");
    expect(actorDataFrom(fields("goblin-2014"), {}).system.attributes.ac).toEqual({ calc: "flat", flat: 15 });
  });

  it("an attack: a natural weapon, its reach, its damage, the ability the to-hit fits", () => {
    const f = fields("goblin-warrior-2024");
    const scimitar = item(f, "Scimitar");
    expect(scimitar.type).toBe("weapon");
    expect(scimitar.system.identifier).toBe("goblin-warrior-scimitar");
    expect(scimitar.system.type.value).toBe("natural");
    expect(scimitar.system.range).toMatchObject({ reach: 5, units: "ft" });
    expect(scimitar.system.damage.base).toMatchObject({ number: 1, denomination: 6, bonus: "", types: ["slashing"] });
    const [attack] = Object.values(scimitar.system.activities);
    expect(attack.attack).toMatchObject({ ability: "dex", bonus: "", type: { value: "melee", classification: "weapon" } });
    // "plus 2 (1d4) Slashing damage if the attack roll had Advantage" is conditional: kept in the text, not a damage part.
    expect(attack.damage.parts).toEqual([]);
    expect(f.features.find(x => x.name === "Scimitar").notes).toContain("conditional");
    const bow = item(f, "Shortbow");
    expect(bow.system.range).toMatchObject({ value: 80, long: 320 });
    expect(Object.values(bow.system.activities)[0].attack.type.value).toBe("ranged");
  });

  it("an extra damage part and a thrown weapon", () => {
    const rend = item(fields("adult-red-dragon-2024"), "Rend");
    expect(rend.system.range.reach).toBe(10);
    expect(Object.values(rend.system.activities)[0].damage.parts).toMatchObject([{ number: 2, denomination: 4, types: ["fire"] }]);
    const javelin = item(fields("ogre-2024"), "Javelin");
    expect(javelin.system.properties).toEqual(["thr"]);
    expect(javelin.system.range).toMatchObject({ value: 30, long: 120, reach: 5 });
  });

  it("a to-hit the abilities do not give: the gap as a flat bonus, and said", () => {
    const f = fields("ghoul-2014");
    const bite = f.features.find(x => x.name === "Bite");
    expect(bite.notes).toEqual(expect.arrayContaining(["toHitGap"]));
    expect(Object.values(featureItemFrom(bite, { randomId }).system.activities)[0].attack.bonus).toBe("-2");
  });

  it("a save: ability, DC from the abilities when it fits, area, half damage, recharge", () => {
    const breath = item(fields("adult-red-dragon-2024"), "Fire Breath");
    expect(breath.type).toBe("feat");
    expect(breath.system.type.value).toBe("monster");
    expect(breath.system.uses).toEqual({ max: "1", spent: 0, recovery: [{ period: "recharge", formula: "5", type: "recoverAll" }] });
    const [save] = Object.values(breath.system.activities);
    expect(save.save).toEqual({ ability: ["dex"], dc: { calculation: "con", formula: "" } });
    expect(save.damage).toMatchObject({ onSave: "half", parts: [{ number: 17, denomination: 6, types: ["fire"] }] });
    expect(save.target.template).toMatchObject({ type: "cone", size: "60" });
    expect(save.consumption.targets).toEqual([{ type: "itemUses", value: "1", target: "", scaling: {} }]);
  });

  it("a condition on a failed save: a native effect the activity applies", () => {
    const web = item(fields("giant-spider-2024"), "Web");
    const [save] = Object.values(web.system.activities);
    expect(web.effects).toMatchObject([{ statuses: ["restrained"], transfer: false }]);
    expect(save.effects).toEqual([{ _id: web.effects[0]._id, onSave: false }]);
    expect(save.range).toMatchObject({ value: "60", units: "ft" });
    // The 2024 ghoul's claw: an attack, then a save that paralyses.
    const claw = item(fields("ghoul-2024"), "Claw");
    const acts = Object.values(claw.system.activities);
    expect(acts.map(a => a.type)).toEqual(["attack", "save"]);
    expect(acts[1].save).toEqual({ ability: ["con"], dc: { calculation: "", formula: "10" } });
    expect(claw.effects[0].statuses).toEqual(["paralyzed"]);
  });

  it("legendary actions, legendary resistance, reactions, bonus actions, uses per day", () => {
    const f = fields("adult-red-dragon-2024");
    const pounce = item(f, "Pounce");
    const [act] = Object.values(pounce.system.activities);
    expect(act.activation).toMatchObject({ type: "legendary", value: 1 });
    expect(act.consumption.targets).toEqual([{ type: "attribute", value: "1", target: "resources.legact.value", scaling: {} }]);
    const lr = item(f, "Legendary Resistance");
    expect(Object.values(lr.system.activities)[0].consumption.targets).toEqual([{ type: "attribute", value: "1", target: "resources.legres.value", scaling: {} }]);
    const parry = item(fields("bandit-captain-2024"), "Parry");
    expect(Object.values(parry.system.activities)[0].activation).toMatchObject({ type: "reaction", condition: "The bandit is hit by a melee attack roll while holding a weapon." });
    const flicker = item(fields("cinder-hound-invented"), "Flicker");
    expect(flicker.system.uses).toMatchObject({ max: "2", recovery: [{ period: "day", type: "recoverAll" }] });
    expect(Object.values(flicker.system.activities)[0].activation.type).toBe("bonus");
    // A plain trait: no activity.
    expect(item(fields("wolf-2024"), "Pack Tactics").system.activities).toEqual({});
  });

  it("the whole text of each entry stays in its description", () => {
    const f = fields("mummy-2024");
    const fist = item(f, "Rotting Fist");
    expect(fist.system.description.value).toContain("A creature dies and turns to dust if reduced to 0 Hit Points by this attack.");
  });

  it("French in metres: converted to feet", () => {
    const f = fields("loup-de-braise-fr");
    const a = actorDataFrom(f, {});
    expect(a.system.attributes.movement.walk).toBe("40");
    expect(a.system.attributes.senses.ranges.darkvision).toBe(60);
    expect(item(f, "Morsure").system.range.reach).toBe(5);
    expect(creatureFieldsFrom(readStatBlock(STATBLOCKS.find(x => x.id === "loup-de-braise-fr").text)).notes).toEqual(expect.arrayContaining(["metres", "notEnglish"]));
  });
});

describe("feature identifiers: <creature>-<feature>", () => {
  it("kebab-case ASCII, collisions inside one creature numbered", () => {
    expect(featureIdentifiers("loup-de-braise", ["Morsure", "Souffle de cendres", "Morsure"])).toEqual([
      { identifier: "loup-de-braise-morsure", renamed: false }, { identifier: "loup-de-braise-souffle-de-cendres", renamed: false },
      { identifier: "loup-de-braise-morsure-2", renamed: true }]);
  });
  it.skipIf(!hasReader)("a new creature identifier renames the features that followed it, not the ones the GM changed", () => {
    const f = fields("owlbear-2024");
    f.features[1].identifier = "my-rend";
    const g = withCreatureIdentifier(f, "cave-owlbear");
    expect(g.features.map(x => x.identifier)).toEqual(["cave-owlbear-multiattack", "my-rend"]);
  });
});

describe.skipIf(!hasReader)("what DAS will do with each feature", () => {
  const verdictOf = (id, name) => {
    const f = fields(id);
    const feature = f.features.find(x => x.name === name);
    const data = featureItemFrom(feature, { randomId });
    const activities = plainActivities(data);
    const effects = plainEffects(data);
    const reads = readsText({ html: data.system.description.value, identifier: feature.identifier, name, activities, effects });
    const reading = readText({ html: data.system.description.value, activities, effects, entry: reads.entry });
    return featureVerdict(feature, reads, draftFrom(reading, { catalogue: RECIPES }));
  };
  it("a Multiattack: played by DAS · Core in its code", () => {
    expect(verdictOf("owlbear-2024", "Multiattack")).toMatchObject({ status: "engine", engine: ["multiattack"] });
  });
  it("a plain attack: dnd5e's own data is enough", () => {
    expect(verdictOf("ogre-2024", "Greatclub").status).toBe("dnd5e");
  });
  it("a repeated save read by the text layer is never proposed again", () => {
    const v = verdictOf("ghoul-2014", "Claws");
    expect(v.status).toBe("engine");
    expect(v.proposals.map(p => p.type)).not.toContain("repeatSave");
  });
  it("damage to a creature that touches it: an automation to check", () => {
    const v = verdictOf("cinder-hound-invented", "Smoldering Hide");
    expect(v.status).toBe("proposed");
    expect(v.proposals.map(p => p.type)).toContain("retaliation");
  });
  it("a French text: not read in play", () => {
    expect(verdictOf("loup-de-braise-fr", "Corps ardent").status).toBe("notRead");
  });
});

describe("the creatures store, beside the creations", () => {
  const creation = { uuid: "Compendium.world.darsh-homebrew.Item.AAAAAAAAAAAAAAAA", name: "Ember Lash", recipes: [{ type: "usageLimit", values: { per: "turn" } }],
    base: null, keepBase: true, recipesVersion: 1 };
  it("existing creations stay exactly as they were", () => {
    const before = { v: 1, entries: { "ember-lash": creation, "frost-ring": { ...creation, name: "Frost Ring", source: { fingerprint: "t1:0123456789abcdef", language: "en" } } } };
    const after = normalizeStore(before);
    expect(after).toEqual(normalizeStore(JSON.parse(JSON.stringify(before))));
    expect(after.entries["ember-lash"]).toEqual(creation);
    expect(after.entries["frost-ring"].creature).toBeUndefined();
    const table = compileTable(after, (recipes, o) => buildEntry(recipes, o), entry => validateEntry(entry, {}));
    expect(Object.keys(table)).toEqual(expect.arrayContaining(Object.keys(compileTable(before, (recipes, o) => buildEntry(recipes, o), entry => validateEntry(entry, {})))));
  });
  it("a feature's creation keeps the creature it belongs to", () => {
    const store = withCreation({}, "cinder-hound-smoldering-hide", { ...creation, uuid: featureUuid("Compendium.world.darsh-homebrew-creatures.Actor.BBBBBBBBBBBBBBBB", "CCCCCCCCCCCCCCCC"),
      creature: "cinder-hound" });
    expect(store.entries["cinder-hound-smoldering-hide"]).toMatchObject({ creature: "cinder-hound",
      uuid: "Compendium.world.darsh-homebrew-creatures.Actor.BBBBBBBBBBBBBBBB.Item.CCCCCCCCCCCCCCCC" });
    expect(withCreation({}, "x", { ...creation, creature: "Not An Id" }).entries.x.creature).toBeUndefined();
  });
  it("a creature record: listed, found by feature, removed with its features' creations", () => {
    let creatures = withCreature({}, "cinder-hound", { uuid: "Compendium.world.darsh-homebrew-creatures.Actor.BBBBBBBBBBBBBBBB", name: "Cinder Hound",
      features: { "cinder-hound-bite": { id: "CCCCCCCCCCCCCCCC", name: "Bite" }, "cinder-hound-smoldering-hide": { id: "DDDDDDDDDDDDDDDD", name: "Smoldering Hide" },
        "bad id": { id: "x" } }, source: { fingerprint: "t1:0123456789abcdef", language: "en", layout: "2024" } });
    expect(Object.keys(creatures.entries["cinder-hound"].features)).toEqual(["cinder-hound-bite", "cinder-hound-smoldering-hide"]);
    expect(creatureOfFeature(creatures, "cinder-hound-bite")).toBe("cinder-hound");
    let creations = withCreation({}, "ember-lash", creation);
    creations = withCreation(creations, "cinder-hound-smoldering-hide", { ...creation, creature: "cinder-hound" });
    const out = withoutCreature(creatures, creations, "cinder-hound");
    expect(out.removed).toEqual(["cinder-hound-smoldering-hide"]);
    expect(Object.keys(out.creations.entries)).toEqual(["ember-lash"]);
    expect(out.creatures.entries).toEqual({});
    expect(normalizeCreatures({ v: 2 })).toEqual({ v: 1, entries: {} });
  });
});

describe.skipIf(!hasReader)("a French creature", () => {
  it("a plain attack in French: dnd5e's data is enough; a French trait: not read", () => {
    const f = fields("loup-de-braise-fr");
    const v = name => featureVerdict(f.features.find(x => x.name === name), { english: false, entry: null, handled: [] }, null).status;
    expect(v("Morsure")).toBe("dnd5e");
    expect(v("Souffle de cendres")).toBe("dnd5e");
    expect(v("Corps ardent")).toBe("notRead");
  });
});

describe("spellcasting: the spell lists, cast as dnd5e's SRD creatures do", () => {
  const MAGE_2014 = "The mage is a 9th-level spellcaster. Its spellcasting ability is Intelligence (spell save DC 14, +6 to hit with spell attacks). "
    + "The mage has the following wizard spells prepared:\nCantrips (at will): fire bolt, light, mage hand\n1st level (4 slots): detect magic, magic missile, shield\n"
    + "2nd level (3 slots): misty step, suggestion";
  it("2024: at will and per day, with the version level, no Material components", () => {
    const text = "The dragon casts one of the following spells, requiring no Material components and using Charisma as the spellcasting ability "
      + "(spell save DC 20, +12 to hit with spell attacks): At Will: Command (level 2 version), Detect Magic, Scorching Ray 1/Day: Fireball (level 6 version)";
    const s = spellcastingOf(text);
    expect(s).toMatchObject({ ability: "cha", dc: 20, noMaterial: true });
    expect(s.lists).toEqual([
      { kind: "atWill", count: null, level: null, spells: [{ name: "Command", level: 2 }, { name: "Detect Magic", level: null }, { name: "Scorching Ray", level: null }] },
      { kind: "perDay", count: 1, level: null, spells: [{ name: "Fireball", level: 6 }] }]);
    const found = { [spellKey("Command")]: "Compendium.x.spells.Item.AAAAAAAAAAAAAAAA", [spellKey("fireball")]: "Compendium.x.spells.Item.BBBBBBBBBBBBBBBB" };
    let n = 0;
    const { activities, missing } = castActivitiesOf(s, found, { randomId: () => `c${String(++n).padStart(15, "0")}`, activation: { type: "action", value: null, condition: "" } });
    expect(missing).toEqual(["Detect Magic", "Scorching Ray"]);
    expect(activities.map(a => [a.type, a.spell.uuid.slice(-16), a.spell.level, a.uses.max])).toEqual([["cast", "AAAAAAAAAAAAAAAA", 2, ""], ["cast", "BBBBBBBBBBBBBBBB", 6, "1"]]);
    expect(activities[0].spell.properties).toEqual(["material"]);
    expect(activities[1].consumption.targets).toEqual([{ type: "activityUses", value: "1", scaling: {} }]);
  });
  it("2014: cantrips and slots", () => {
    const s = spellcastingOf(MAGE_2014);
    expect(s).toMatchObject({ ability: "int", dc: 14, noMaterial: false });
    expect(s.lists.map(l => [l.kind, l.level, l.count, l.spells.length])).toEqual([["atWill", null, null, 3], ["slots", 1, 4, 3], ["slots", 2, 3, 2]]);
  });
  it.skipIf(!hasReader)("the dragon's Spellcasting feature gets cast activities, the actor its spellcasting ability", () => {
    const f = fields("adult-red-dragon-2024");
    const sc = f.features.find(x => x.name === "Spellcasting");
    expect(sc.kind).toBe("spellcasting");
    const item = featureItemFrom(sc, { randomId, spells: { [spellKey("Fireball")]: "Compendium.x.spells.Item.BBBBBBBBBBBBBBBB" } });
    expect(Object.values(item.system.activities).map(a => a.type)).toEqual(["cast"]);
    expect(actorDataFrom(f, {}).system.attributes.spellcasting).toBe("cha");
    expect(spellcastingOf("No list here.")).toBeNull();
  });
});
