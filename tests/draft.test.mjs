import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { CORE } from "./das-core.mjs";
import { draftFrom, recipesOf, sourceOf, requestOf, PROPOSAL_STATES, COVER_REASONS, GAP_KINDS } from "../module/scripts/core/draft.mjs";
import { normalizeStore, withCreation, normalizeSource, sourceChanged, compileTable } from "../module/scripts/core/creations.mjs";
import { fieldsFrom, itemDataFrom, descriptionOf, markedText, parseDice, PASTE_NATURES, levelFormula, scalingLine, SCALING_LINES } from "../module/scripts/core/import.mjs";

/**
 * Drafts and pasted texts (Homebrew ++ lot 4). The reader, the recipes and the SRD 5.2 spell texts are the engine's
 * (DAS_CORE: `core/spell-text.mjs`, `core/recipes.mjs`, `tests/fixtures/srd-spells.json` — CC-BY-4.0, attribution in that
 * folder's README). Every other text here is invented.
 */
const core = file => import(pathToFileURL(resolve(CORE, "module/scripts/core", file)).href);
const { readText } = await core("text/spell-text.mjs");
const { RECIPES, buildEntry } = await core("content/recipes.mjs");
const { validateEntry } = await core("content/content.mjs");
const SRD = JSON.parse(readFileSync(resolve(CORE, "tests/fixtures/srd-spells.json"), "utf8"));
const read = (id, extra={}) => readText({ html: SRD[id].html, activities: SRD[id].activities, effects: SRD[id].effects, ...extra });
const draft = (id, extra) => draftFrom(read(id, extra), { catalogue: RECIPES });

describe("a draft: what the reader proposed, as recipes the GM ticks", () => {
  it("read word for word: ticked, with the fragment it came from", () => {
    const d = draft("hold-person");
    const repeat = d.proposals.find(p => p.type === "repeatSave");
    expect(repeat).toMatchObject({ state: "read", checked: true, reason: null, values: { moments: ["endOfTurn"] } });
    expect(repeat.fragments).toEqual(["At the end of each of its turns, the target repeats the save, ending the spell on itself on a success."]);
    expect(d.language).toEqual({ read: "en", sure: true, rules: "en", rulesRead: true });
    expect(d.markup).toEqual(["html", "enrichers"]);
    expect(d.fingerprint).toMatch(/^t1:[0-9a-f]{16}$/);
  });

  it("the false-positive guard: what the item's own dnd5e data already does is proposed unticked, with the reason", () => {
    // Hold Person's save activity carries the Paralyzed effect: dnd5e applies it. A rule for it would pass its test and change nothing.
    const d = draft("hold-person");
    const status = d.proposals.find(p => p.type === "outcomeStatus");
    expect(status).toMatchObject({ state: "covered", checked: false, reason: "data", values: { on: "failedSave", status: "paralyzed" } });
    expect(recipesOf(d).map(r => r.type)).not.toContain("outcomeStatus");
    // The same text on an item whose data does not apply the condition: there the rule changes something, and is ticked.
    const bare = draftFrom(readText({ html: SRD["hold-person"].html, activities: SRD["hold-person"].activities.map(a => ({ ...a, effects: [] })), effects: [] }), { catalogue: RECIPES });
    expect(bare.proposals.find(p => p.type === "outcomeStatus")).toMatchObject({ state: "read", checked: true, reason: null });
  });

  it("the same guard for a rule the engine already reads", () => {
    const d = draft("hold-person", { entry: { triggers: [{ on: "endOfTurn", via: "effect", do: [{ type: "resave" }] }] } });
    expect(d.proposals.find(p => p.type === "repeatSave")).toMatchObject({ state: "covered", checked: false, reason: "rules" });
    // With a catalogue that has `targetTypes` (2026-11-30), "Choose a Humanoid" is a proposal of its own, until a rule declares it too.
    expect(recipesOf(d).map(r => r.type)).toEqual(RECIPES.targetTypes ? ["targetTypes"] : []);
    const both = draft("hold-person", { entry: { triggers: [{ on: "endOfTurn", via: "effect", do: [{ type: "resave" }] }], targets: { types: ["humanoid"] } } });
    expect(recipesOf(both)).toEqual([]);
  });

  it("guessed: unticked, to check", () => {
    const d = draft("gust-of-wind");
    expect(d.proposals.find(p => p.type === "lastingZone")).toMatchObject({ state: "toCheck", checked: false });
    expect(d.proposals.find(p => p.type === "forcedMove")).toMatchObject({ state: "read", checked: true, values: { on: "failedSave", mode: "push", distance: 15, units: "ft" } });
  });

  it("two readings of one rule that differ by their moment are one recipe", () => {
    const d = draft("hideous-laughter");
    const repeats = d.proposals.filter(p => p.type === "repeatSave");
    expect(repeats).toHaveLength(1);
    expect(repeats[0].values.moments).toEqual(["endOfTurn", "isDamaged"]);
    expect(repeats[0].kinds).toEqual(["repeatSave", "repeatSave"]);
  });

  it("what no recipe writes is listed, not hidden: engine-only, no brick, sentences not understood", () => {
    const moon = draft("moonbeam");
    expect(moon.gaps).toContainEqual({ gap: "engineOnly", kind: "movableZone", key: "movable", fragment: "move the Cylinder up to 60 feet" });
    const gust = draft("gust-of-wind");
    expect(gust.gaps.filter(g => g.gap === "noBrick")).toContainEqual(expect.objectContaining({ kind: "laterTurnsAction", key: null }));
    // Since DAS · Core reads light changes: the flames it puts out are said, not silent.
    expect(gust.gaps.filter(g => g.gap === "noBrick").map(g => g.kind)).toContain("lightChange");
    const odd = draftFrom(readText({ html: "<p>The target takes 2d6 Fire damage if it willingly moves. Its shadow turns blue while it can't sing.</p>" }), { catalogue: RECIPES });
    // DAS · Core §594: the willing move has its recipe now — a proposal, no longer a gap.
    expect(odd.gaps.map(g => g.kind)).toEqual([]);
    expect(odd.proposals.map(p => p.type)).toContain("moveDamage");
    expect(odd.unread).toEqual(["Its shadow turns blue while it can't sing."]);
    expect(odd.native.map(n => n.kind)).toEqual(["damage"]);
    for ( const g of [...moon.gaps, ...gust.gaps] ) expect(GAP_KINDS).toContain(g.gap);
  });

  it("with a catalogue that lacks a recipe, the mechanic is a gap; with it, a proposal — nothing here lists the catalogue", () => {
    const without = Object.fromEntries(Object.entries(RECIPES).filter(([id]) => id !== "teleport"));
    expect(draftFrom(readText({ html: SRD["misty-step"].html, recipes: without }), { catalogue: without }).gaps).toEqual([{ gap: "engineOnly", kind: "teleport", key: "teleport",
      fragment: "you teleport up to 30 feet to an unoccupied space you can see" }]);
    expect(draft("misty-step").proposals).toMatchObject([{ type: "teleport", checked: true, values: { distance: 30, units: "ft" } }]);
  });

  it("the ticked recipes build an entry the engine accepts", () => {
    for ( const id of Object.keys(SRD) ) {
      const recipes = recipesOf(draft(id));
      const { entry, errors } = buildEntry(recipes, { identifier: `copy-of-${id}` });
      expect(errors, id).toEqual([]);
      if ( Object.keys(entry).length ) expect(validateEntry(entry), id).toEqual([]);
    }
    for ( const p of Object.keys(SRD).flatMap(id => draft(id).proposals) ) {
      expect(PROPOSAL_STATES).toContain(p.state);
      if ( p.reason ) expect(COVER_REASONS).toContain(p.reason);
      expect(p.checked).toBe(p.state === "read");
    }
  });

  it("French: nothing is proposed, and the draft says rules were read in English only", () => {
    const d = draftFrom(readText({ text: "La cible doit réussir un jet de sauvegarde de Sagesse ou subir 2d6 dégâts de feu. Elle est repoussée de 3 m en cas d'échec de la sauvegarde." }), { catalogue: RECIPES });
    expect(d.language).toMatchObject({ read: "fr", rules: "en", rulesRead: false });
    expect(d.proposals).toEqual([]);
    expect(d.warnings.map(w => w.code)).toContain("rulesEnglishOnly");
    expect(d.native.map(n => n.kind)).toEqual(["save", "damage"]);
  });

  it("the shape a request for automation would take: mechanic codes and a count — never a word of the text", () => {
    const d = draft("gust-of-wind");
    const request = requestOf(d, { identifier: "gale-line", name: "Gale Line" });
    expect(request).toMatchObject({ identifier: "gale-line", name: "Gale Line", fingerprint: d.fingerprint, language: "en" });
    expect(request.missing.map(m => m.kind)).toContain("laterTurnsAction");
    expect(Object.keys(request).sort()).toEqual(["fingerprint", "identifier", "language", "missing", "name", "unread"]);
    expect(request.missing.every(m => Object.keys(m).sort().join() === "gap,key,kind")).toBe(true);
    const secret = draftFrom(readText({ html: "<p>Zorblax the target if it willingly moves. Its quizzle turns blue while it can't sing.</p>" }), { catalogue: RECIPES });
    expect(secret.unread).toHaveLength(1);
    expect(JSON.stringify(requestOf(secret, { identifier: "x", name: "X" }))).not.toMatch(/Zorblax|quizzle|willingly moves/);
    expect(requestOf(secret).unread).toBe(1);
    expect(requestOf(null)).toEqual({ identifier: null, name: null, fingerprint: "", language: "unknown", missing: [], unread: 0 });
  });

  it("an empty reading gives an empty draft", () => {
    expect(draftFrom(null)).toMatchObject({ fingerprint: "", proposals: [], gaps: [], native: [], unread: [] });
    expect(sourceOf(draftFrom(null))).toBe(null);
  });
});

describe("the fingerprint a creation keeps", () => {
  const old = { v: 1, entries: { "frost-bolt": { uuid: "Compendium.world.x.Item.abc", name: "Frost Bolt", recipes: [{ type: "endsOnDamage", values: {} }], base: null, keepBase: true, recipesVersion: 1 } } };

  it("a creation stored before this field existed stays exactly as it was, and still compiles", () => {
    const store = normalizeStore(old);
    expect(store).toEqual(old);
    expect("source" in store.entries["frost-bolt"]).toBe(false);
    const { table, errors } = compileTable(store, buildEntry, validateEntry);
    expect(errors).toEqual({});
    expect(Object.keys(table)).toEqual(["frost-bolt"]);
    expect(sourceChanged(store.entries["frost-bolt"], "t1:0123456789abcdef")).toBe(false);
  });

  it("the field is kept when well formed, dropped otherwise, and changes nothing of what the engine receives", () => {
    const source = sourceOf(draft("hold-person"));
    expect(source).toEqual({ fingerprint: draft("hold-person").fingerprint, language: "en" });
    const store = withCreation(normalizeStore(old), "frost-bolt", { ...old.entries["frost-bolt"], source });
    expect(store.entries["frost-bolt"].source).toEqual(source);
    expect(compileTable(store, buildEntry, validateEntry)).toEqual(compileTable(normalizeStore(old), buildEntry, validateEntry));
    expect(normalizeSource({ fingerprint: "not a fingerprint" })).toBe(null);
    expect(normalizeSource("t1:0123456789abcdef")).toBe(null);
    expect(normalizeStore({ v: 1, entries: { a: { source: { fingerprint: 12 } } } }).entries.a).not.toHaveProperty("source");
  });

  it("a changed text is flagged; the same text under another formatting is not", () => {
    const creation = { source: sourceOf(draft("hold-person")) };
    expect(sourceChanged(creation, read("hold-person").fingerprint)).toBe(false);
    expect(sourceChanged(creation, readText({ html: SRD["hold-person"].html.replace(/<\/?strong>/g, "").replace(/<p>/g, "<p> ") }).fingerprint)).toBe(false);
    expect(sourceChanged(creation, readText({ html: SRD["hold-person"].html.replace("Wisdom", "Charisma") }).fingerprint)).toBe(true);
    expect(sourceChanged(creation, "")).toBe(false);
    expect(sourceChanged(creation, null)).toBe(false);
  });
});

describe("a pasted text becomes dnd5e item data", () => {
  let n = 0;
  const randomId = () => `testid${String(++n).padStart(10, "0")}`;
  const EMBER = "Ember Lash\nLevel 2 Evocation (Wizard)\nCasting Time: Action\nRange: 60 feet\nComponents: V, S, M (a pinch of ash)\nDuration: Concentration, up to 1 minute\n"
    + "A lash of embers strikes each creature in a 10-foot-radius Sphere centered on a point within range. Each creature in the Sphere makes a Dexterity saving throw, taking 3d6 Fire damage on a failed save or half as much damage on a successful one. "
    + "On a failed save, a creature is also pushed 10 feet away from the point and has the Prone condition. A creature that willingly moves through the embers before the spell ends takes the damage again.\n"
    + "Using a Higher-Level Spell Slot. The damage increases by 1d6 for each spell slot level above 2.";

  it("an invented spell: header, save activity, area, damage and scaling — and the whole text kept", () => {
    const reading = readText({ text: EMBER });
    const { fields, marks, notes } = fieldsFrom(reading);
    expect(fields).toMatchObject({ nature: "spell", name: "Ember Lash", level: 2, school: "evo", ritual: false, concentration: true,
      activation: { type: "action" }, range: { units: "ft", value: 60 }, components: { vocal: true, somatic: true, material: true, materials: "a pinch of ash" },
      duration: { units: "minute", value: 1 }, activity: { kind: "save", ability: "dex", onSave: "half", damage: [{ formula: "3d6", type: "fire" }] },
      area: { shape: "sphere", size: 10 }, scaling: { mode: "slot", what: "damage", formula: "1d6", above: 2 }, status: { status: "prone", apply: false } });
    expect(marks).toMatchObject({ nature: "read", name: "read", level: "read", range: "read", activity: "read", area: "read", scaling: "read", status: "guess" });
    expect(notes).toEqual(["statusGuessed"]);

    const body = reading.text.slice(reading.body.start);
    const data = itemDataFrom(fields, { description: descriptionOf(body), randomId });
    expect(data.type).toBe("spell");
    expect(data.name).toBe("Ember Lash");
    expect(data.system).toMatchObject({ level: 2, school: "evo", properties: ["vocal", "somatic", "material", "concentration"],
      materials: { value: "a pinch of ash" }, activation: { type: "action" }, range: { value: "60", units: "ft" }, duration: { value: "1", units: "minute" },
      target: { template: { type: "sphere", size: "10", units: "ft" } } });
    const [activity] = Object.values(data.system.activities);
    expect(activity._id).toMatch(/^[A-Za-z0-9]{16}$/);
    expect(Object.keys(data.system.activities)).toEqual([activity._id]);
    expect(activity).toMatchObject({ type: "save", save: { ability: ["dex"], dc: { calculation: "spellcasting", formula: "" } },
      damage: { onSave: "half", parts: [{ number: 3, denomination: 6, bonus: "", types: ["fire"], scaling: { mode: "whole", number: 1, formula: "" } }] } });
    expect(data.effects).toEqual([]);
    expect(data.system.description.value).toContain("<p>A lash of embers strikes each creature");
    expect(data.system.description.value).toContain("willingly moves through the embers");
    expect(data.system.description.value).not.toContain("Casting Time");
    // The item's text and the pasted text have the same fingerprint: the draft of one is the draft of the other.
    expect(readText({ html: data.system.description.value }).fingerprint).toBe(reading.fingerprint);
  });

  it("the condition the GM confirms becomes a native effect the save applies", () => {
    const { fields } = fieldsFrom(readText({ text: EMBER }));
    fields.status.apply = true;
    const data = itemDataFrom(fields, { description: "", randomId, statusName: s => `Status ${s}` });
    expect(data.effects).toMatchObject([{ name: "Status prone", statuses: ["prone"], transfer: false }]);
    expect(data.effects[0]._id).toMatch(/^[A-Za-z0-9]{16}$/);
    expect(Object.values(data.system.activities)[0].effects).toEqual([{ _id: data.effects[0]._id, onSave: false }]);
  });

  it("an SRD cantrip with an attack roll, and an SRD healing spell", () => {
    const bolt = fieldsFrom(readText({ text: `Fire Bolt\nEvocation Cantrip (Sorcerer, Wizard)\nCasting Time: Action\nRange: 120 feet\nComponents: V, S\nDuration: Instantaneous\n${readText({ html: SRD["fire-bolt"].html }).text}` })).fields;
    expect(bolt).toMatchObject({ level: 0, activity: { kind: "attack", range: "ranged", spell: true, damage: [{ formula: "1d10", type: "fire" }] }, scaling: { mode: "cantrip", formula: "1d10" } });
    const data = itemDataFrom(bolt, { randomId });
    expect(Object.values(data.system.activities)[0]).toMatchObject({ type: "attack", attack: { type: { value: "ranged", classification: "spell" } },
      damage: { parts: [{ number: 1, denomination: 10, types: ["fire"], scaling: { mode: "whole", number: 1 } }] } });
    const cure = fieldsFrom(readText({ text: `Cure Wounds\nLevel 1 Abjuration\nCasting Time: Action\nRange: Touch\nComponents: V, S\nDuration: Instantaneous\n${readText({ html: SRD["cure-wounds"].html }).text}` })).fields;
    expect(cure).toMatchObject({ range: { units: "touch" }, activity: { kind: "heal", healing: "2d8", modifier: true }, scaling: { mode: "slot", what: "healing", formula: "2d8" } });
    expect(Object.values(itemDataFrom(cure, { randomId }).system.activities)[0]).toMatchObject({ type: "heal", healing: { number: 2, denomination: 8, bonus: "@mod", types: ["healing"], scaling: { mode: "whole", number: 2 } } });
  });

  it("French in metres, in a world in feet: converted, and said", () => {
    const reading = readText({ text: "Fouet de braise\nÉvocation de niveau 2\nTemps d'incantation : action\nPortée : 18 m\nComposantes : V, S\nDurée : instantanée\n"
      + "Chaque créature dans une sphère de 6 m de rayon doit réussir un jet de sauvegarde de Dextérité. Elle subit 3d6 dégâts de feu en cas d'échec, ou la moitié de ces dégâts en cas de réussite." });
    const { fields, notes } = fieldsFrom(reading);
    expect(fields).toMatchObject({ name: "Fouet de braise", level: 2, school: "evo", range: { units: "ft", value: 60 }, area: { shape: "sphere", size: 20 },
      activity: { kind: "save", ability: "dex", onSave: "half", damage: [{ formula: "3d6", type: "fire" }] } });
    expect(notes).toContain("metres");
    expect(itemDataFrom(fields, { randomId }).system).toMatchObject({ range: { value: "60", units: "ft" }, target: { template: { type: "sphere", size: "20", units: "ft" } } });
  });

  it("an invented magic item: rarity, attunement, charges and how they come back", () => {
    const reading = readText({ text: "Cinder Ring\nRing, Rare (Requires Attunement)\nThis ring has 6 charges. It regains 1d4 + 1 expended charges daily at dawn. As a Magic action, you can expend 1 charge to force a creature within 30 feet to make a Dexterity saving throw (DC 15) or take 4d6 Fire damage." });
    const { fields } = fieldsFrom(reading);
    expect(fields).toMatchObject({ nature: "equipment", name: "Cinder Ring", category: "ring", rarity: "rare", attunement: true, charges: 6, recharge: { formula: "1d4+1", period: "dawn" } });
    const data = itemDataFrom(fields, { randomId });
    expect(data.type).toBe("equipment");
    expect(data.system).toMatchObject({ type: { value: "ring" }, rarities: ["rare"], attunement: "required", properties: ["mgc"],
      uses: { max: "6", recovery: [{ period: "dawn", type: "formula", formula: "1d4+1" }] } });
    expect(Object.values(data.system.activities)[0]).toMatchObject({ type: "save", save: { ability: ["dex"] }, damage: { onSave: "none", parts: [{ number: 4, denomination: 6, types: ["fire"] }] } });
  });

  it("a text with no header is a feature, the reader is not sure, and the GM's choice wins", () => {
    const reading = readText({ text: "Ember Step. As a Bonus Action, you teleport up to 30 feet to an unoccupied space you can see." });
    const guessed = fieldsFrom(reading);
    expect(guessed.fields).toMatchObject({ nature: "feat", name: "Ember Step", activity: { kind: "none" } });
    expect(guessed.notes).toContain("natureUnsure");
    expect(guessed.marks.nature).toBe("guess");
    const chosen = fieldsFrom(reading, { nature: "classFeature" });
    expect(chosen.marks.nature).toBe("read");
    expect(itemDataFrom(chosen.fields, { randomId })).toMatchObject({ type: "feat", system: { type: { value: "class" } } });
    expect(draftFrom(reading, { catalogue: RECIPES }).proposals).toMatchObject([{ type: "teleport", checked: true }]);
    expect(Object.keys(PASTE_NATURES)).toContain(guessed.fields.nature);
  });

  it("the review screen's marking covers the whole text, in order", () => {
    const reading = readText({ text: EMBER });
    const pieces = markedText(reading);
    expect(pieces.map(p => p.text).join("")).toBe(reading.text);
    expect(pieces.find(p => p.text === "Ember Lash").mark).toBe("read");
    expect(pieces.some(p => (p.mark === "guess") && p.text.includes("willingly moves"))).toBe(true);
    expect(pieces.some(p => p.mark === null)).toBe(true);
  });

  it("dice", () => {
    expect(parseDice("2d8 + 3")).toEqual({ number: 2, denomination: 8, bonus: "3" });
    expect(parseDice("8d6")).toEqual({ number: 8, denomination: 6, bonus: "" });
    expect(parseDice("5")).toEqual({ number: null, denomination: null, bonus: "5" });
    expect(descriptionOf("a < b\n\nc & d")).toBe("<p>a &lt; b</p><p>c &amp; d</p>");
  });
});

describe("a pasted spell that attacks with the caster's weapon (invented text, the shape web pages print)", () => {
  const TEXT = ["Ember Rebuke", "level 0 - evocation", "Casting Time: 1 action", "Range: Self (5-foot radius)",
    "Components: V, M (a melee weapon worth at least 1 sp)", "Duration: 1 round",
    "You brandish the weapon used in the spell's casting and make a melee attack with it against one creature within 5 feet of you. On a hit, the target suffers the weapon attack's normal effects and then glows with cinders until the start of your next turn. If the target willingly moves 5 feet or more before then, the target takes 1d8 fire damage, and the spell ends.",
    "This spell's damage increases when you reach certain levels. At 5th level, the melee attack deals an extra 1d8 fire damage to the target on a hit, and the damage the target takes for moving increases to 2d8."
  ].join("\n");

  it("is a cantrip of evocation named right, built as True Strike is (an enchantment of the caster's weapon), with the reason said", () => {
    const reading = readText({ text: TEXT });
    if ( !reading.statements.attacks[0]?.weapon ) return;   // an engine whose reader does not mark weapon attacks yet
    const { fields, notes } = fieldsFrom(reading);
    expect(fields).toMatchObject({ name: "Ember Rebuke", level: 0, school: "evo", activity: { kind: "enchant" } });
    expect(notes).toContain("weaponAttack");
    let n = 0;
    const data = itemDataFrom(fields, { description: "", randomId: () => `enchantid${String(++n).padStart(7, "0")}` });
    const [activity] = Object.values(data.system.activities);
    expect(Object.keys(data.system.activities)).toHaveLength(1);
    expect(activity).toMatchObject({ type: "enchant", restrictions: { type: "weapon", allowMagical: true }, enchant: {} });
    expect(activity._id).toMatch(/^[A-Za-z0-9]{16}$/);
    expect(activity.attack).toBeUndefined();
    expect(data.effects).toEqual([{ _id: activity.effects[0]._id, type: "enchantment", name: "Ember Rebuke", transfer: false, disabled: false }]);
    expect(data.system.level).toBe(0);
  });

  it("the damage of a sentence read as another rule is not put on the save", () => {
    const reading = readText({ text: "Cinder Snare\nLevel 1 Evocation\nCasting Time: Action\nRange: 60 feet\nComponents: V, S\nDuration: 1 minute\n"
      + "One creature within range makes a Dexterity saving throw, taking 2d6 Fire damage on a failed save. If the target willingly moves 5 feet or more before the start of your next turn, the target takes 1d8 fire damage." });
    const { fields } = fieldsFrom(reading);
    expect(fields.activity).toMatchObject({ kind: "save", ability: "dex", damage: [{ formula: "2d6", type: "fire" }] });
  });
});

describe("the higher-level paragraph, 2014 and 2024 wordings (the shape web pages print)", () => {
  let n = 0;
  const randomId = () => `hlid${String(++n).padStart(12, "0")}`;
  const page = (name, head, body, higher) => `${name}
${head}
Casting Time: 1 action
Range: 120 feet
Components: V, S
Duration: Instantaneous
${body}
At Higher Levels. ${higher}`;
  const pasted = text => { const { fields, marks, notes } = fieldsFrom(readText({ text })); return { fields, marks, notes, data: itemDataFrom(fields, { randomId }) }; };

  it("dnd5e's own formulas of the slot level", () => {
    expect(levelFormula(3, 1, 1)).toBe("@item.level + 2");
    expect(levelFormula(1, 1, 2)).toBe("@item.level - 1");
    expect(levelFormula(2, 1, 2)).toBe("@item.level");
    expect(levelFormula(10, 5, 2)).toBe("5 * @item.level");
    expect(levelFormula(1, 2, 3)).toBe("2 * @item.level - 5");
    expect(levelFormula(20, 5, 3, 2)).toBe("20 + 5 * floor((@item.level - 3) / 2)");
  });

  it("Magic Missile (SRD 5.1, CC-BY-4.0): one more dart per level becomes the target count, as dnd5e writes it", () => {
    const { fields, marks, notes, data } = pasted(page("Magic Missile", "level 1 - evocation",
      "You create three glowing darts of magical force. Each dart hits a creature of your choice that you can see within range. A dart deals 1d4 + 1 force damage to its target. The darts all strike simultaneously, and you can direct them to hit one creature or several.",
      "When you cast this spell using a spell slot of 2nd level or higher, the spell creates one more dart for each slot level above 1st."));
    expect(fields.scaling).toEqual({ mode: "slot", what: "count", above: 1, every: 1, noun: "projectile", step: 1, base: 3 });
    expect(marks.scaling).toBe("read");
    expect(notes).not.toContain("upcastKept");
    expect(data.system.target.affects.count).toBe("@item.level + 2");
    expect(scalingLine(fields.scaling)).toEqual(["slotProjectiles", { step: 1, base: 3, above: 1 }]);
  });

  it("one more target (invented, 2014 wording); the count from one when the text does not say", () => {
    const blessed = pasted(page("Starlit Ward", "level 1 - abjuration", "Up to three creatures of your choice within range shine with starlight.",
      "When you cast this spell using a spell slot of 2nd level or higher, you can target one additional creature for each slot level above 1st."));
    expect(blessed.data.system.target.affects.count).toBe("@item.level + 2");
    const held = pasted(page("Stone Grip", "level 2 - transmutation", "Choose a humanoid that you can see within range. It must succeed on a Strength saving throw or be unable to move.",
      "When you cast this spell using a spell slot of 3rd level or higher, you can target one additional humanoid for each slot level above 2nd."));
    expect(held.fields.scaling).toMatchObject({ what: "count", noun: "target", base: 1, above: 2 });
    expect(held.data.system.target.affects.count).toBe("@item.level - 1");
  });

  it("dice every two levels, a bigger area, a longer duration", () => {
    const blade = pasted(page("Cinder Edge", "level 2 - evocation", "Make a melee spell attack against a creature within your reach. On a hit, the target takes 3d6 fire damage.",
      "When you cast this spell using a spell slot of 4th level or higher, the damage increases by 1d6 for every two slot levels above 2nd."));
    expect(blade.fields.scaling).toMatchObject({ what: "damage", formula: "1d6", every: 2, above: 2 });
    expect(Object.values(blade.data.system.activities)[0].damage.parts[0].scaling).toEqual({ mode: "half", number: 1, formula: "" });
    expect(scalingLine(blade.fields.scaling)[0]).toBe("slotEvery");

    const fog = pasted(page("Ash Veil", "level 1 - conjuration", "You create a 20-foot-radius sphere of ash centered on a point within range. The sphere spreads around corners.",
      "When you cast this spell using a spell slot of 2nd level or higher, the radius of the ash increases by 20 feet for each slot level above 1st."));
    expect(fog.fields.scaling).toMatchObject({ what: "area", size: 20, above: 1 });
    expect(fog.data.system.target.template.size).toBe("20 * @item.level");

    const circle = pasted(page("Salt Ring", "level 3 - abjuration", "A ring of salt wards a 10-foot-radius cylinder for the duration.",
      "When you cast this spell using a spell slot of 4th level or higher, the duration increases by 1 hour for each slot level above 3rd.").replace("Duration: Instantaneous", "Duration: 1 hour"));
    expect(circle.fields.scaling).toMatchObject({ what: "duration", value: 1, units: "hour", above: 3 });
    expect(circle.data.system.duration).toEqual({ value: "@item.level - 2", units: "hour" });
  });

  it("what dnd5e cannot hold stays text, and the GM is told; a paragraph read in part is said too", () => {
    const tiers = pasted(page("Iron Oath", "level 5 - enchantment", "A creature within range must succeed on a Wisdom saving throw or be charmed.",
      "When you cast this spell with a 6th-level spell slot, the duration is concentration, up to 10 minutes."));
    expect(tiers.fields.scaling).toEqual({ mode: "none" });
    expect(tiers.notes).toContain("upcastKept");
    const both = pasted(page("Tide Lash", "level 3 - evocation", "Each creature in a 15-foot cone must make a Strength saving throw, taking 4d8 cold damage on a failed save, or half as much damage on a successful one.",
      "When you cast this spell using a spell slot of 4th level or higher, the damage increases by 1d8 and the distance moved increases by 5 feet for each slot level above 3rd."));
    expect(both.fields.scaling).toMatchObject({ what: "damage", formula: "1d8" });
    expect(both.marks.scaling).toBe("guess");
    expect(both.notes).toContain("upcastPartial");
  });

  it("every review line has its text", () => {
    const en = JSON.parse(readFileSync(new URL("../module/lang/en.json", import.meta.url), "utf8"));
    for ( const key of SCALING_LINES ) expect(en[`DHB.Coller.Montee.${key}`], key).toBeTruthy();
  });
});
