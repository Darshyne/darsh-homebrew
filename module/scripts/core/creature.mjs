/**
 * From a stat block read by DAS · Core (`api.content.readStatBlock`) to a dnd5e 6 NPC: the fields the GM checks on the review
 * screen, the actor data, one item per "Name. Text" entry, and the identifiers of those items.
 *
 * Only what converts safely is converted; the full text of each entry stays in its item's description, which is what DAS · Core
 * reads in play (its NPC text layer). What does not add up is never silently fixed: a to-hit bonus the abilities do not give
 * goes into the attack's flat bonus and the card says so.
 *
 * dnd5e 6 data paths, checked in the system's source (dnd5e 6.0.3, `module/data/`) and in the data of its own SRD 5.2 monsters
 * (dnd5e 6.1.2, pack `actors24`):
 *  - NPC: `system.attributes.hp { value, max, formula }`, `resources.legact.max`, `resources.legres.max`, `resources.lair.value`,
 *    `details.type` (CreatureTypeField: `value`, `subtype`, `swarm`, `custom`), `details.cr` — actor/npc.mjs:56-131;
 *    `system.identifier` (present on every SRD actor of `actors24`);
 *  - `abilities.<key> { value, proficient }` — actor/templates/common.mjs:33-70; `skills.<key> { value (0/1/2), bonuses.check }`
 *    — actor/templates/creature.mjs:79-97;
 *  - `attributes.ac { calc, flat }` — actor/templates/attributes.mjs:39-47; `attributes.movement { walk…, units, hover }` (values are
 *    strings in the SRD data) and `attributes.senses { ranges { darkvision… }, special, units }` — attributes.mjs:537-628;
 *    `attributes.init.bonus` (the SRD dragon: "@prof * 2");
 *  - `traits.size`, `di` / `dr` / `dv { value, custom, bypasses }`, `ci { value, custom }` — actor/templates/traits.mjs:22-40;
 *    `traits.languages { value, custom, communication { <type>: { value, units } } }` — traits.mjs:50-57;
 *  - natural weapon: `system.type { value: "natural" }`, `damage.base`, `range { value, long, reach, units }` — the SRD's own natural
 *    weapons; a natural weapon takes the better of Strength and Dexterity (item/weapon.mjs:229-235) and an NPC is proficient with
 *    every weapon of its stat block (weapon.mjs:363-375); `@mod` is added to the base damage (activity/attack-data.mjs:407-428);
 *  - attack activity `attack { ability, bonus, flat, type { value, classification } }`, `damage { includeBase, parts }` —
 *    activity/attack-data.mjs:24-42; save activity `save { ability, dc { calculation, formula } }`, `damage { onSave, parts }` —
 *    activity/save-data.mjs:23-38; activity `activation { type, value, condition }`, `consumption.targets [{ type, value, target }]`;
 *    `uses { max, recovery [{ period: "recharge"|"day"|"sr"|"lr", formula, type }] }` — shared/uses-field.mjs:20-27, config.mjs:1472
 *    (`limitedUsePeriods`, "recharge" among the recovery options); activation types (`legendary`, `reaction`, `bonus`, `special`) —
 *    config.mjs:998.
 *
 * Pure: no Foundry. Ids come from the `randomId` handed in.
 */

import { parseDice, descriptionOf } from "./import.mjs";
import { suggestIdentifier, isIdentifier } from "./creations.mjs";

/** How an entry becomes an item. */
export const FEATURE_KINDS = Object.freeze(["weapon", "spellAttack", "save", "spellcasting", "utility", "passive"]);

/** Notes the review screen shows on a feature card. */
export const FEATURE_NOTES = Object.freeze(["toHitGap", "damageGap", "conditional", "identifierRenamed", "notEnglish", "statusFromText"]);

const ABILITIES = ["str", "dex", "con", "int", "wis", "cha"];
const ACTIVATION = { traits: "special", actions: "action", bonus: "bonus", reactions: "reaction", legendary: "legendary", lair: "lair" };
const mod = score => Math.floor((Number(score) - 10) / 2);
const CR_PB = cr => (cr >= 29 ? 9 : cr >= 25 ? 8 : cr >= 21 ? 7 : cr >= 17 ? 6 : cr >= 13 ? 5 : cr >= 9 ? 4 : cr >= 5 ? 3 : 2);
const markOf = f => (!f ? "default" : (f.confidence === "exact" ? "read" : "guess"));

/** An entry's name with what its parentheses say beyond usage ("Bite (Bear or Hybrid Form Only)"); a recharge or a count is data. */
const fullName = entry => (entry.usage?.note ? `${entry.name} (${entry.usage.note})` : entry.name);

/** The identifier of each entry: `<creature>-<entry>`, a second "Bite" of the same creature becoming `…-bite-2`. */
export function featureIdentifiers(creature, names) {
  const seen = new Map();
  return names.map(name => {
    const base = `${creature}-${suggestIdentifier(name) || "feature"}`;
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    return { identifier: (n > 1) ? `${base}-${n}` : base, renamed: n > 1 };
  });
}

/** Damage parts that only count under a condition ("plus 2 (1d4) Slashing damage if the attack roll had Advantage"). */
function isConditional(text, part) {
  const after = text.slice(part.end, part.end + 80);
  // The clause of this part only: it ends at the next part ("plus", "and", a comma) or the sentence.
  return /\b(?:if|when|while|against|si|lorsque|quand|contre)\b/i.test(after.split(/[.;,]|\bplus\b|\band\b|\bet\b/)[0] ?? "");
}

/** The condition a "Failure:" clause, a failed save ("or have the X condition") or a hit gives, from the entry's own words. */
function statusOf(text) {
  const CONDITIONS = "blinded|charmed|deafened|frightened|grappled|incapacitated|invisible|paralyzed|petrified|poisoned|prone|restrained|stunned|unconscious";
  const FR = { aveuglé: "blinded", charmé: "charmed", assourdi: "deafened", effrayé: "frightened", agrippé: "grappled", neutralisé: "incapacitated",
    paralysé: "paralyzed", pétrifié: "petrified", empoisonné: "poisoned", "à terre": "prone", entravé: "restrained", étourdi: "stunned", inconscient: "unconscious" };
  let m = new RegExp(String.raw`\b(?:Failure|Échec)\s*:[^.]*?\b(?:has|have|gains?|a|subit) (?:the |l'état )?(${CONDITIONS}|${Object.keys(FR).join("|")})\b`, "i").exec(text);
  if ( m ) return { status: FR[m[1].toLowerCase()] ?? m[1].toLowerCase(), on: "failedSave", sure: true, fragment: m[0] };
  m = new RegExp(String.raw`\bor (?:be(?:come)?|have the|be knocked) (${CONDITIONS})\b`, "i").exec(text);
  if ( m ) return { status: m[1].toLowerCase(), on: "failedSave", sure: true, fragment: m[0] };
  m = new RegExp(String.raw`\b(?:it|the target) (?:has|is) (?:the )?(${CONDITIONS})(?: condition)?\b`, "i").exec(text);
  if ( m ) return { status: m[1].toLowerCase(), on: "hit", sure: false, fragment: m[0] };
  return null;
}

/** "one creature … within 60 feet" → 60 (feet). */
function withinOf(text) {
  const m = /\bwithin (\d+) (?:feet|ft\.?)\b|\bà (\d+(?:,\d+)?) m(?:ètres?)? ou moins\b/i.exec(text);
  if ( !m ) return null;
  return m[1] ? Number(m[1]) : Math.round(Number(m[2].replace(",", ".")) * 10 / 3);
}

/**
 * The feature spec of one entry: what kind of item, its activity, its usage — the editable part of a feature card.
 * @param {object} entry     an entry of `readStatBlock`
 * @param {object} context   `{ scores, pb, identifier }`
 */
export function featureFrom(entry, { scores={}, pb=2, identifier, renamed=false, language="en" }) {
  const notes = [];
  if ( renamed ) notes.push("identifierRenamed");
  if ( language === "fr" ) notes.push("notEnglish");
  const text = entry.text ?? "";
  const damage = (entry.damage ?? []).map(d => ({ formula: d.formula, type: d.type, conditional: isConditional(text, { end: d.end - (entry.bodyStart ?? 0) }) }));
  if ( damage.some(d => d.conditional) ) notes.push("conditional");
  const parts = damage.filter(d => !d.conditional);
  const activation = { type: ACTIVATION[entry.section] ?? "action", value: (entry.section === "legendary") ? (entry.usage?.cost ?? 1) : null,
    condition: entry.trigger ?? "" };
  const usage = entry.usage ?? {};
  const base = { name: fullName(entry), identifier, section: entry.section, text, include: true, activation, usage, notes, damage: parts };
  const status = statusOf(text);
  const save = entry.save ? { ability: entry.save.ability, dc: entry.save.dc ?? null } : null;

  // Spellcasting: its spell lists, found by name in the installed compendiums when the creature is built (runtime).
  const spellcasting = /^(?:Innate )?Spellcasting\b|^Incantation\b/i.test(entry.name) ? spellcastingOf(text) : null;
  if ( spellcasting ) return { ...base, kind: "spellcasting", spellcasting };
  if ( entry.attack && !entry.attack.spell ) {
    const strMod = scores.str ? mod(scores.str) : 0;
    const dexMod = scores.dex ? mod(scores.dex) : 0;
    // The ability the to-hit fits; dnd5e takes the better of the two for a natural weapon.
    let ability = "";
    if ( (entry.attack.bonus === dexMod + pb) && (dexMod > strMod) ) ability = "dex";
    else if ( entry.attack.bonus === strMod + pb ) ability = (strMod >= dexMod) ? "" : "str";
    else if ( entry.attack.bonus === dexMod + pb ) ability = "dex";
    const used = ability === "str" ? strMod : (ability === "dex" ? dexMod : Math.max(strMod, dexMod));
    const toHitGap = entry.attack.bonus - (used + pb);
    if ( toHitGap ) notes.push("toHitGap");
    const first = parts[0] ? parseDice(parts[0].formula) : null;
    const damageGap = first?.number ? (Number(first.bonus || 0) - used) : 0;
    if ( damageGap ) notes.push("damageGap");
    return { ...base, kind: "weapon", attack: { kind: entry.attack.kind, thrown: !!entry.attack.thrown, bonus: entry.attack.bonus, ability, toHitGap,
      reach: entry.attack.reach, range: entry.attack.range, long: entry.attack.long }, damageGap, save,
      status: (save && status) ? { ...status, apply: status.sure } : (status && !save ? { ...status, apply: false } : null) };
  }
  if ( entry.attack?.spell ) return { ...base, kind: "spellAttack", attack: { kind: entry.attack.kind, bonus: entry.attack.bonus, reach: entry.attack.reach,
    range: entry.attack.range, long: entry.attack.long }, status: status ? { ...status, apply: false } : null };
  if ( save ) {
    const dcAbility = ABILITIES.find(a => scores[a] && (8 + mod(scores[a]) + pb === save.dc)) ?? "";
    return { ...base, kind: "save", save: { ...save, dcAbility }, half: !!entry.half,
      area: entry.area ? { shape: entry.area.shape, size: entry.area.size, width: entry.area.width ?? null, height: entry.area.height ?? null } : null,
      range: withinOf(text), status: status ? { ...status, apply: status.sure } : null };
  }
  if ( ["traits"].includes(entry.section) && !usage.recharge && !usage.perDay && !usage.rest ) return { ...base, kind: "passive" };
  return { ...base, kind: "utility" };
}

/**
 * The editable fields of a creature read by DAS · Core, and how each was obtained (`read`, `guess`, `default`).
 * @param {object} reading   what `api.content.readStatBlock(text)` returned
 * @returns {{fields: object, marks: Record<string, string>, notes: string[]}}
 */
export function creatureFieldsFrom(reading) {
  const h = reading?.header ?? {};
  const marks = {};
  const notes = [];
  const name = h.name?.value ?? "";
  const identifier = suggestIdentifier(name);
  const scores = Object.fromEntries(ABILITIES.map(k => [k, h.abilities?.value?.[k]?.value ?? 10]));
  const cr = h.cr?.value ?? null;
  const pb = h.pb?.value ?? CR_PB(cr ?? 0);
  // Saving throw proficiencies: 2014 line, or 2024 SAVE column different from MOD.
  const saves = ABILITY_SAVES(h, pb);
  // Skills: proficiency or expertise from the bonus; the rest kept as a check bonus.
  const SKILL_ABILITY = { acr: "dex", ani: "wis", arc: "int", ath: "str", dec: "cha", his: "int", ins: "wis", itm: "cha", inv: "int", med: "wis",
    nat: "int", prc: "wis", prf: "cha", per: "cha", rel: "int", slt: "dex", ste: "dex", sur: "wis" };
  const skills = {};
  for ( const [k, bonus] of Object.entries(h.skills?.value ?? {}) ) {
    const extra = bonus - mod(scores[SKILL_ABILITY[k]]);
    const value = (extra >= 2 * pb) ? 2 : 1;
    skills[k] = { value, bonus: extra - value * pb };
  }
  const dexMod = mod(scores.dex);
  const init = h.initiative ? h.initiative.value - dexMod : 0;
  const fields = {
    name, identifier,
    size: h.size?.value ?? "med",
    type: { value: h.type?.value ?? "", subtype: h.type?.subtype ?? "", swarm: h.type?.swarm ?? "" },
    alignment: h.alignment?.value ?? "",
    ac: { value: h.ac?.value ?? 10, note: h.ac?.note ?? "" },
    hp: { value: h.hp?.value ?? 1, formula: h.hp?.formula ?? "" },
    initiative: (init === 0) ? "" : ((init === pb) ? "@prof" : ((init === 2 * pb) ? "@prof * 2" : String(init))),
    speed: { ...(h.speed?.value ?? { walk: 30 }) }, hover: !!h.speed?.hover,
    abilities: scores, saves, skills,
    senses: { ...(h.senses?.value ?? {}) }, sensesSpecial: h.senses?.special ?? "",
    languages: { value: [...(h.languages?.value ?? [])], custom: h.languages?.custom ?? "", telepathy: h.languages?.telepathy ?? null },
    cr, pb,
    resistances: defence(h.resistances), immunities: defence(h.immunities), vulnerabilities: defence(h.vulnerabilities),
    conditionImmunities: { value: [...(h.conditionImmunities?.value ?? [])], custom: h.conditionImmunities?.custom ?? "" },
    legendaryActions: h.legendaryActions?.value ?? 0, legendaryResistances: h.legendaryResistances?.value ?? 0,
    lair: /\bin (?:its )?lair\b|\bdans (?:son|le) repaire\b/i.test(reading?.text ?? ""),
    layout: reading?.layout ?? "unknown", language: reading?.language?.language ?? "en",
    gear: [...(h.gear?.value ?? [])]
  };
  for ( const key of ["name", "size", "type", "alignment", "ac", "hp", "initiative", "speed", "abilities", "skills", "senses", "languages", "cr", "pb",
    "resistances", "immunities", "vulnerabilities", "conditionImmunities", "legendaryActions", "legendaryResistances"] ) marks[key] = markOf(h[key]);
  marks.saves = (h.saves || h.abilities?.value?.str?.save !== undefined) ? "read" : "default";
  const ids = featureIdentifiers(identifier, (reading?.entries ?? []).map(fullName));
  fields.features = (reading?.entries ?? []).map((entry, i) => featureFrom(entry, { scores, pb, identifier: ids[i].identifier, renamed: ids[i].renamed,
    language: fields.language }));
  if ( reading?.warnings?.some(w => w.code === "metresConverted") ) notes.push("metres");
  if ( fields.language === "fr" ) notes.push("notEnglish");
  return { fields, marks, notes };
}

function ABILITY_SAVES(h, pb) {
  const out = [];
  for ( const k of ABILITIES ) {
    const a = h.abilities?.value?.[k];
    if ( h.saves?.value?.[k] !== undefined ) out.push(k);
    else if ( a && Number.isFinite(a.save) && (a.save !== a.mod) ) out.push(k);
  }
  return out;
}

const defence = f => ({ value: [...(f?.value ?? [])], custom: f?.custom ?? "", bypasses: [...(f?.bypasses ?? [])] });

/** When the feature identifiers follow the creature identifier: a new creature identifier renames them all. */
export function withCreatureIdentifier(fields, identifier) {
  const old = fields.identifier;
  const ids = featureIdentifiers(identifier, fields.features.map(f => f.name));
  return { ...fields, identifier, features: fields.features.map((f, i) => (f.identifier.startsWith(`${old}-`) || !isIdentifier(f.identifier))
    ? { ...f, identifier: ids[i].identifier } : f) };
}

function damagePart({ formula, type }) {
  const dice = parseDice(formula);
  return { number: dice.number, denomination: dice.denomination, bonus: dice.bonus, types: type ? [type] : [],
    custom: { enabled: false, formula: "" }, scaling: { mode: "", number: null, formula: "" } };
}

/** Uses and the consumption of an activity that spends them. */
function usesOf(usage) {
  if ( usage.recharge ) return { max: "1", spent: 0, recovery: [{ period: "recharge", formula: String(usage.recharge), type: "recoverAll" }] };
  if ( usage.perDay && !usage.each ) return { max: String(usage.perDay), spent: 0, recovery: [{ period: "day", type: "recoverAll" }] };
  if ( usage.rest ) return { max: "1", spent: 0, recovery: [{ period: usage.rest, type: "recoverAll" }] };
  return null;
}

/**
 * The item data of a feature.
 * @param {object} feature            a feature of `creatureFieldsFrom(…).fields.features`, as the GM left it
 * @param {object} context
 * @param {() => string} context.randomId
 * @param {(status: string) => string} [context.statusName]
 * @param {string} [context.img]
 * @param {Record<string, string>} [context.flags]   flags to set on the item (the workshop's own)
 * @returns {object}
 */
export function featureItemFrom(feature, { randomId, statusName=s => s, img="", flags={}, spells={} }) {
  const description = descriptionOf(feature.text);
  const system = { description: { value: description, chat: "" }, identifier: feature.identifier };
  const effects = [];
  const activities = {};
  // Legendary Resistance counts on the actor's own resource (`resources.legres`), as the SRD creatures do: no uses on the item.
  const legendaryResistance = /^(?:Legendary Resistance|Résistance légendaire)/i.test(feature.name);
  const uses = legendaryResistance ? null : usesOf(feature.usage ?? {});
  const consumption = { targets: [], scaling: { allowed: false, max: "" }, spellSlot: true };
  if ( uses ) { system.uses = uses; consumption.targets.push({ type: "itemUses", value: "1", target: "", scaling: {} }); }
  if ( feature.activation.type === "legendary" ) consumption.targets.push({ type: "attribute", value: String(feature.activation.value ?? 1), target: "resources.legact.value", scaling: {} });
  if ( legendaryResistance ) consumption.targets.push({ type: "attribute", value: "1", target: "resources.legres.value", scaling: {} });
  const activation = { type: feature.activation.type, value: feature.activation.value ?? null, condition: feature.activation.condition ?? "", override: false };
  const activity = (type, extra) => {
    const id = randomId();
    activities[id] = { _id: id, type, sort: Object.keys(activities).length * 100000, activation, consumption, ...extra };
    return activities[id];
  };
  const effectFor = (act, status, onSave) => {
    const effectId = randomId();
    effects.push({ _id: effectId, name: statusName(status), img: "", statuses: [status], transfer: false, disabled: false });
    act.effects = [{ _id: effectId, ...(onSave === undefined ? {} : { onSave }) }];
  };
  let type = "feat";
  if ( feature.kind === "weapon" ) {
    type = "weapon";
    const [first, ...rest] = feature.damage ?? [];
    const a = feature.attack;
    const base = first ? damagePart(first) : { number: null, denomination: null, bonus: "", types: [], custom: { enabled: false, formula: "" }, scaling: { mode: "", number: null, formula: "" } };
    // dnd5e adds the ability modifier to the base damage itself: only the gap stays in the formula.
    base.bonus = feature.damageGap ? String(feature.damageGap) : "";
    Object.assign(system, {
      type: { value: "natural", baseItem: "" }, equipped: true, proficient: null, properties: a.thrown ? ["thr"] : [],
      range: { value: a.range ?? null, long: a.long ?? null, reach: (a.kind === "melee") ? (a.reach ?? 5) : null, units: "ft" },
      damage: { base, versatile: { number: null, denomination: null, bonus: "", types: [], custom: { enabled: false, formula: "" }, scaling: { mode: "", number: null, formula: "" } } }
    });
    const act = activity("attack", {
      attack: { ability: a.ability ?? "", bonus: a.toHitGap ? String(a.toHitGap) : "", flat: false, critical: { threshold: null },
        type: { value: a.kind, classification: "weapon" } },
      damage: { critical: { bonus: "" }, includeBase: true, parts: rest.map(damagePart) },
      range: { override: false, units: "ft" }
    });
    if ( feature.status?.apply && !feature.save ) effectFor(act, feature.status.status);
    // An attack with a save rider (the 2024 ghoul's Claw): a second activity for the save.
    if ( feature.save ) {
      const sact = activity("save", { save: { ability: [feature.save.ability], dc: { calculation: "", formula: String(feature.save.dc ?? "") } },
        damage: { onSave: "none", parts: [] } });
      if ( feature.status?.apply ) effectFor(sact, feature.status.status, false);
    }
  }
  else {
    system.type = { value: "monster", subtype: "" };
    if ( feature.kind === "spellcasting" ) {
      const { activities: casts } = castActivitiesOf(feature.spellcasting, spells, { randomId, activation });
      casts.forEach((a, i) => { activities[a._id] = { ...a, sort: i * 100000 }; });
    }
    else if ( feature.kind === "spellAttack" ) {
      const a = feature.attack;
      const act = activity("attack", { attack: { ability: "", bonus: "", flat: false, critical: { threshold: null }, type: { value: a.kind, classification: "spell" } },
        damage: { critical: { bonus: "" }, includeBase: false, parts: (feature.damage ?? []).map(damagePart) },
        range: { value: a.range ? String(a.range) : (a.reach ? String(a.reach) : ""), long: a.long ? String(a.long) : "", units: "ft", override: true } });
      if ( feature.status?.apply ) effectFor(act, feature.status.status);
    }
    else if ( feature.kind === "save" ) {
      const s = feature.save;
      const template = feature.area ? { type: feature.area.shape, size: String(feature.area.size ?? ""), width: feature.area.width ? String(feature.area.width) : "",
        height: feature.area.height ? String(feature.area.height) : "", units: "ft", count: "", contiguous: false } : null;
      const act = activity("save", {
        save: { ability: [s.ability], dc: s.dcAbility ? { calculation: s.dcAbility, formula: "" } : { calculation: "", formula: String(s.dc ?? "") } },
        damage: { onSave: feature.damage?.length ? (feature.half ? "half" : "none") : "none", parts: (feature.damage ?? []).map(damagePart) },
        ...(template ? { target: { template, affects: { type: "creature", count: "", choice: false, special: "" }, override: false, prompt: true } }
          : { target: { template: { type: "", units: "ft", count: "", contiguous: false }, affects: { type: "creature", count: "1", choice: false, special: "" }, override: false, prompt: true } }),
        range: feature.range ? { value: String(feature.range), units: "ft", special: "", override: true } : { units: template ? "self" : "ft", override: !!template }
      });
      if ( feature.status?.apply ) effectFor(act, feature.status.status, false);
    }
    else if ( feature.kind === "utility" || uses || (feature.activation.type !== "special") ) {
      if ( feature.kind !== "passive" ) activity("utility", { roll: { formula: "", name: "", prompt: false, visible: false } });
    }
  }
  system.activities = activities;
  return { type, name: feature.name, img, system, effects, flags };
}

/**
 * The actor data of a creature (without its items: `featureItemFrom` gives each).
 * @param {object} fields   `creatureFieldsFrom(…).fields`, corrected by the GM
 * @param {object} context
 * @param {string} [context.biography]  the description of the creature (HTML)
 * @param {string} [context.img]
 * @param {object} [context.flags]
 */
export function actorDataFrom(fields, { biography="", img="", flags={} }={}) {
  const abilities = Object.fromEntries(ABILITIES.map(k => [k, { value: Number(fields.abilities?.[k]) || 10, proficient: fields.saves?.includes(k) ? 1 : 0 }]));
  const skills = Object.fromEntries(Object.entries(fields.skills ?? {}).map(([k, s]) => [k, { value: s.value, ...(s.bonus ? { bonuses: { check: String(s.bonus), passive: "" } } : {}) }]));
  const natural = /\bnatural|naturelle\b/i.test(fields.ac?.note ?? "");
  const movement = { units: "ft", hover: !!fields.hover };
  for ( const [k, v] of Object.entries(fields.speed ?? {}) ) movement[k] = String(v);
  const senses = { units: "ft", special: fields.sensesSpecial ?? "", ranges: {} };
  for ( const k of ["darkvision", "blindsight", "tremorsense", "truesight"] ) senses.ranges[k] = Number(fields.senses?.[k]) || null;
  const languages = { value: [...(fields.languages?.value ?? [])], custom: fields.languages?.custom ?? "", communication: {} };
  if ( fields.languages?.telepathy ) languages.communication.telepathy = { value: Number(fields.languages.telepathy), units: "ft" };
  const trait = d => ({ value: [...(d?.value ?? [])], custom: d?.custom ?? "", bypasses: [...(d?.bypasses ?? [])] });
  const hp = Math.max(1, Number(fields.hp?.value) || 1);
  const caster = (fields.features ?? []).find(f => f.include && (f.kind === "spellcasting") && f.spellcasting?.ability);
  return {
    name: String(fields.name ?? "").trim(), type: "npc", img,
    system: {
      identifier: fields.identifier,
      abilities, skills,
      attributes: {
        ac: natural ? { calc: "natural", flat: Number(fields.ac?.value) || 10 } : { calc: "flat", flat: Number(fields.ac?.value) || 10 },
        hp: { value: hp, max: hp, formula: fields.hp?.formula ?? "" },
        init: { bonus: fields.initiative ?? "" },
        ...(caster ? { spellcasting: caster.spellcasting.ability } : {}),
        movement, senses
      },
      details: {
        type: { value: fields.type?.value ?? "", subtype: fields.type?.subtype ?? "", swarm: fields.type?.swarm ?? "", custom: "" },
        alignment: fields.alignment ?? "", cr: (fields.cr === null || fields.cr === undefined) ? null : Number(fields.cr),
        biography: { value: biography, public: "" }
      },
      traits: {
        size: fields.size ?? "med", di: trait(fields.immunities), dr: trait(fields.resistances), dv: trait(fields.vulnerabilities),
        ci: { value: [...(fields.conditionImmunities?.value ?? [])], custom: fields.conditionImmunities?.custom ?? "" }, languages
      },
      resources: {
        legact: { max: Number(fields.legendaryActions) || 0, spent: 0 },
        legres: { max: Number(fields.legendaryResistances) || 0, spent: 0 },
        lair: { value: !!fields.lair, initiative: null, inside: false }
      },
      source: { custom: "Homebrew", rules: (fields.layout === "2014") ? "2014" : "2024" }
    },
    prototypeToken: { name: String(fields.name ?? "").trim(), actorLink: false },
    flags
  };
}

/** The biography of a created creature: the whole pasted stat block, one paragraph per line — kept in the GM's world only. */
export const biographyOf = text => descriptionOf(text);

/**
 * What the review screen says of a feature: the answer to "what will DAS do with it?".
 * @param {object} feature   a feature spec
 * @param {object|null} reads    `api.content.readsText` for its text (null: DAS · Core cannot say)
 * @param {object|null} draft    the draft of lot 4's reader for its text (`draftFrom`), with `entry` = the text layer
 * @returns {{status: "engine"|"dnd5e"|"proposed"|"nothing"|"notRead", engine: string[], proposals: object[], gaps: object[]}}
 *   `engine`: mechanic codes DAS · Core reads in play (`DND5ECOMBAT.Lecture.Mecanique.*`) or handles in its code (`Verdict.Gere.*`).
 */
export function featureVerdict(feature, reads, draft) {
  const engine = [...(reads?.handled ?? [])];
  const covered = (draft?.proposals ?? []).filter(p => (p.state === "covered") && (p.reason === "rules")).map(p => p.type);
  engine.push(...covered);
  const proposals = (draft?.proposals ?? []).filter(p => p.state !== "covered");
  const gaps = [...(draft?.gaps ?? [])].filter(g => g.gap === "noBrick");
  const layer = !!reads?.entry;
  let status;
  // Not English: DAS · Core reads no rule in it. A plain attack or save says nothing more than its data ("Touché : … dégâts",
  // "Échec : …", "Réussite : …"): dnd5e's data is enough. Anything longer is left to the GM.
  const plain = ["weapon", "save", "spellAttack"].includes(feature.kind)
    && (String(feature.text ?? "").split(/(?<=[.!?])\s+/).filter(s => !/^(?:Touché|Hit|Échec|Failure|Réussite|Success)\s*:/i.test(s)).length <= 1);
  if ( reads && !reads.english ) status = plain ? "dnd5e" : "notRead";
  else if ( proposals.length ) status = "proposed";
  else if ( engine.length || layer ) status = "engine";
  else if ( gaps.length ) status = "nothing";
  else status = "dnd5e";
  return { status, engine: [...new Set(engine)], layer, proposals, gaps };
}

/** The plain activity data `api.content.readsText` and `readText` take, from built item data. */
export function plainActivities(itemData) {
  return Object.values(itemData?.system?.activities ?? {}).map(a => ({
    id: a._id, name: a.name ?? "", type: a.type, activation: { type: a.activation?.type, condition: a.activation?.condition ?? "" },
    effects: (a.effects ?? []).map(e => e._id), onSave: a.damage?.onSave ?? null,
    range: { value: a.range?.value ?? null, units: a.range?.units ?? "", special: a.range?.special ?? "" },
    template: a.target?.template?.type ? { type: a.target.template.type, size: a.target.template.size ?? "", units: a.target.template.units ?? "", count: "" } : false,
    target: { type: a.target?.affects?.type ?? "", count: a.target?.affects?.count ?? "", special: a.target?.affects?.special ?? "" }
  }));
}

/** The plain effect data `api.content.readsText` and `readText` take. */
export const plainEffects = itemData => (itemData?.effects ?? []).map(e => ({ id: e._id, statuses: [...(e.statuses ?? [])], changes: e.changes ?? [] }));

/**
 * The pasted stat block, cut into pieces for the review screen: what was read (`read`), what was guessed (`guess`), the rest kept
 * as text only.
 * @param {object} reading   `readStatBlock`'s result
 * @returns {Array<{text: string, mark: "read"|"guess"|null}>}
 */
export function markedStatBlock(reading) {
  const text = String(reading?.text ?? "");
  const marks = new Array(text.length).fill(null);
  const put = (x, mark) => {
    if ( !Number.isInteger(x?.start) || !Number.isInteger(x?.end) || (x.end <= x.start) ) return;
    if ( (mark === "read") && marks.slice(x.start, x.end).includes("guess") ) return;
    marks.fill(mark, x.start, Math.min(x.end, text.length));
  };
  for ( const f of Object.values(reading?.header ?? {}) ) put(f, (f.confidence === "exact") ? "read" : "guess");
  for ( const s of reading?.sections ?? [] ) if ( s.heading ) put({ start: s.start, end: s.start + s.heading.length }, "read");
  for ( const e of reading?.entries ?? [] ) {
    put({ start: e.start, end: e.nameEnd }, "read");
    for ( const x of [e.attack, e.save, e.area, ...(e.damage ?? [])] ) put(x, "read");
    if ( e.warnings?.length ) put({ start: e.bodyStart, end: e.end }, "guess");
  }
  const out = [];
  for ( let i = 0; i < text.length; i++ ) {
    const last = out.at(-1);
    if ( last && (last.mark === marks[i]) ) last.text += text[i];
    else out.push({ text: text[i], mark: marks[i] });
  }
  return out;
}

/**
 * A Spellcasting entry, read: the ability, the DC, whether Material components are required, and the spell lists with how often
 * each spell is cast. 2024 ("At Will: Command (level 2 version), Detect Magic" / "1/Day each: …") and 2014 ("Cantrips (at will):
 * fire bolt, light" / "1st level (4 slots): magic missile"; "3/day each: …").
 * @returns {{ability: string|null, dc: number|null, noMaterial: boolean, lists: Array<{kind: "atWill"|"perDay"|"slots", count: number|null,
 *   level: number|null, spells: Array<{name: string, level: number|null}>}>}|null}  null when the text holds no spell list.
 */
export function spellcastingOf(text) {
  const s = String(text ?? "");
  const ABILITY = { strength: "str", dexterity: "dex", constitution: "con", intelligence: "int", wisdom: "wis", charisma: "cha",
    force: "str", dextérité: "dex", sagesse: "wis", charisme: "cha" };
  const ability = ABILITY[(/\busing (\w+) as the spellcasting ability|\bspellcasting ability is (\w+)|\bcaractéristique d'incantation (?:est (?:la |le )?)?(\w+)/i.exec(s) ?? [])
    .slice(1).find(Boolean)?.toLowerCase()] ?? null;
  const dc = Number(/\bspell save DC (\d+)|\bDD (?:de sauvegarde (?:des|contre ses) sorts )?(\d+)/i.exec(s)?.slice(1).find(Boolean)) || null;
  const noMaterial = /\b(?:requiring|requires) no Material components\b|\bsans composantes? matérielles?\b/i.test(s);
  const lists = [];
  const HEAD = String.raw`(At will|À volonté|Cantrips \(at will\)|Sorts mineurs \(à volonté\)|(\d+)\s*\/\s*(?:Day|jour)(?:\s+(?:each|chacun|chacune))?|(\d)(?:st|nd|rd|th|er|e) level \((\d+) slots?\)|Niveau (\d) \((\d+) emplacements?\))\s*:\s*`;
  const re = new RegExp(HEAD, "gi");
  const marks = [...s.matchAll(re)];
  marks.forEach((m, i) => {
    const end = marks[i + 1]?.index ?? s.length;
    const body = s.slice(m.index + m[0].length, end).replace(/\.\s.*$/s, "");
    const kind = m[2] ? "perDay" : ((m[3] || m[5]) ? "slots" : "atWill");
    const spells = body.split(/,(?![^(]*\))/).map(x => x.trim()).filter(Boolean).map(x => {
      const level = Number(/\(level (\d) version\)|\(version de niveau (\d)\)/i.exec(x)?.slice(1).find(Boolean)) || null;
      const name = x.replace(/\([^)]*\)/g, "").replace(/[*.;]+$/, "").trim();
      return { name, level };
    }).filter(x => x.name && (x.name.length < 40));
    if ( spells.length ) lists.push({ kind, count: m[2] ? Number(m[2]) : (m[4] ? Number(m[4]) : (m[6] ? Number(m[7]) : null)),
      level: Number(m[3] ?? m[5]) || null, spells });
  });
  return lists.length ? { ability, dc, noMaterial, lists } : null;
}

/** Normalized key of a spell name, to find it in a compendium index ("Fire Bolt", "fire bolt", "Fire-Bolt" are one). */
export const spellKey = name => String(name ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/**
 * The cast activities of a Spellcasting feature, for the spells found (`found`: spell key → uuid), as dnd5e's own SRD creatures
 * have them: one `cast` activity per spell, its version level, per-day uses on the activity; `spell.properties` lists the
 * components REMOVED from the cast spell (dnd5e 6.0.3 documents/activity/cast.mjs:171-174, data/activity/cast-data.mjs:31). Slot lists are not cast activities:
 * their spells go on the creature as spells (`spellItems`).
 * @returns {{activities: object[], missing: string[]}}
 */
export function castActivitiesOf(spellcasting, found, { randomId, activation }) {
  const activities = [];
  const missing = [];
  for ( const list of spellcasting?.lists ?? [] ) {
    if ( list.kind === "slots" ) continue;
    for ( const spell of list.spells ) {
      const uuid = found[spellKey(spell.name)];
      if ( !uuid ) { missing.push(spell.name); continue; }
      const id = randomId();
      const perDay = list.kind === "perDay";
      activities.push({ _id: id, type: "cast", name: "", activation: { ...activation, override: false },
        consumption: { targets: perDay ? [{ type: "activityUses", value: "1", scaling: {} }] : [], scaling: { allowed: false, max: "" }, spellSlot: true },
        uses: perDay ? { spent: 0, max: String(list.count ?? 1), recovery: [{ period: "day", type: "recoverAll" }] } : { spent: 0, max: "", recovery: [] },
        spell: { uuid, level: spell.level, properties: spellcasting.noMaterial ? ["material"] : [], spellbook: true, ability: "",
          challenge: { attack: null, save: null, override: false } } });
    }
  }
  return { activities, missing };
}
