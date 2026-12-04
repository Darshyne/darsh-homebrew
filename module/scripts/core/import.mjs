/**
 * From a pasted text to a dnd5e item: the fields the engine's reader recognized (`api.content.readText`), laid flat so the GM
 * can correct them on the review screen, then the item data built from those fields.
 *
 * Only what converts safely is converted: name, level, school, casting time, range, components, duration and concentration,
 * ritual, one save or attack (or healing) activity with its ability, area and damage, the simple form of scaling; rarity,
 * attunement and charges for a magic item. Everything else stays in the description, which always holds the whole text.
 *
 * dnd5e 6 data paths, checked in the system's source (dnd5e 6.0.3, `module/data/`):
 *  - spell: `system.level`, `school`, `properties` (vocal, somatic, material, concentration, ritual), `materials.value`,
 *    `activation`, `range`, `duration`, `target` — item/spell.mjs:42-60;
 *  - `activation { type, value, condition }` — shared/activation-field.mjs:16-18; `duration { value, units }` —
 *    shared/duration-field.mjs:17-20; `range { value, units, special }` — shared/range-field.mjs:17-19;
 *    `target.template { type, size, width, height, units }`, `target.affects { type }` — shared/target-field.mjs:17-31;
 *  - activity: `_id` (16 characters), `type`, `effects [{ _id }]` — activity/base-activity.mjs:52-79;
 *    save: `save.ability` (a set), `save.dc { calculation, formula }`, `damage { onSave, parts }` — activity/save-data.mjs:23-38;
 *    attack: `attack.type { value, classification }`, `damage.parts` — activity/attack-data.mjs:24-42;
 *    heal: `healing` (one damage part) — activity/heal-data.mjs:19;
 *    damage part `{ number, denomination, bonus, types, scaling { mode, number, formula } }` — shared/damage-field.mjs:33-45,
 *    scaled by `scaledFormula` (:109-135): "whole" adds `scaling.number` dice per step, `scaling.formula` when the die differs;
 *  - magic item: `system.rarities` (a set; `rarity` is migrated to it) — item/templates/physical-item.mjs:42, 208-220;
 *    `attunement` ("required") — item/templates/equippable-item.mjs:19; `uses { max, recovery [{ period, type, formula }] }` —
 *    shared/uses-field.mjs:20-27; `properties` holds "mgc".
 *
 * Pure: no Foundry. Ids come from the `randomId` handed in.
 */

/** The natures a pasted text can become, and the dnd5e item behind each. */
export const PASTE_NATURES = Object.freeze({
  spell: { type: "spell" },
  feat: { type: "feat", subtype: "feat" },
  classFeature: { type: "feat", subtype: "class" },
  monsterFeature: { type: "feat", subtype: "monster" },
  equipment: { type: "equipment" },
  weapon: { type: "weapon" },
  consumable: { type: "consumable" }
});

export const PASTE_NATURE_KEYS = Object.freeze(Object.keys(PASTE_NATURES));

/** The notes `fieldsFrom` can give the review screen. */
export const NOTE_CODES = Object.freeze(["natureUnsure", "metres", "upcastKept", "upcastPartial", "statusGuessed", "creature", "weaponAttack"]);

/** The lines `scalingLine` can give the review screen (keys under `DHB.Coller.Montee.`). */
export const SCALING_LINES = Object.freeze(["cantrip", "cantripDie", "slot", "slotEvery", "slotTargets", "slotTargetsEvery", "slotProjectiles", "slotProjectilesEvery",
  "slotArea", "slotAreaEvery", "slotDuration", "slotDurationEvery"]);

/**
 * A formula of the slot level: `start` at level `above`, plus `step` every `every` level(s) above it — the way dnd5e writes its own
 * ("2 + @item.level" for three darts at level 1, "@item.level - 1" for one target at level 2).
 */
export function levelFormula(start, step, above, every=1) {
  if ( every > 1 ) return `${start} + ${step} * floor((@item.level - ${above}) / ${every})`;
  const k = start - (step * above);
  const lead = (step === 1) ? "@item.level" : `${step} * @item.level`;
  return (k === 0) ? lead : `${lead} ${(k > 0) ? "+" : "-"} ${Math.abs(k)}`;
}

/**
 * The line the review screen shows for a scaling: `[i18n key, data]` (keys under `DHB.Coller.Montee.`).
 * @param {object} scaling   `fields.scaling`
 */
export function scalingLine(scaling) {
  const s = scaling ?? {};
  if ( (s.mode === "cantrip") && s.dice ) return ["cantripDie", {}];
  if ( (s.mode === "cantrip") && s.formulas?.length ) return ["cantrip", { formula: s.formulas.join(" / ") }];
  if ( s.mode === "cantrip" ) return ["cantrip", { formula: s.formula }];
  const every = (s.every > 1) ? { every: s.every } : {};
  const key = suffix => `${suffix}${(s.every > 1) ? "Every" : ""}`;
  if ( s.what === "count" ) return [key((s.noun === "projectile") ? "slotProjectiles" : "slotTargets"), { step: s.step, base: s.base ?? 1, above: s.above, ...every }];
  if ( s.what === "area" ) return [key("slotArea"), { size: s.size, above: s.above, ...every }];
  if ( s.what === "duration" ) return [key("slotDuration"), { value: s.value, units: s.units, above: s.above, ...every }];
  return [key("slot"), { formula: s.formula, above: s.above, ...every }];
}

/** What kind of activity a text gives. */
export const ACTIVITY_KINDS = Object.freeze(["none", "save", "attack", "heal", "enchant"]);

/** How a field got its value: read word for word, guessed, or left at its default. */
export const MARKS = Object.freeze(["read", "guess", "default"]);

const DURATION_UNITS = { inst: "inst", round: "round", minute: "minute", hour: "hour", day: "day", year: "year", perm: "perm", spec: "spec", disp: "disp" };
const ITEM_CATEGORY = { wondrous: ["equipment", "wondrous"], ring: ["equipment", "ring"], rod: ["equipment", "rod"], wand: ["equipment", "wand"],
  staff: ["equipment", "wondrous"], armor: ["equipment", ""], weapon: ["weapon", ""], potion: ["consumable", "potion"], scroll: ["consumable", "scroll"] };

/** "2d8 + 3" → `{ number: 2, denomination: 8, bonus: "3" }`; a flat "5" → `{ bonus: "5" }`. */
export function parseDice(formula) {
  const m = /^\s*(\d+)d(\d+)\s*(?:([+-])\s*(\d+))?\s*$/.exec(String(formula ?? ""));
  if ( m ) return { number: Number(m[1]), denomination: Number(m[2]), bonus: m[4] ? `${m[3] === "-" ? "-" : ""}${m[4]}` : "" };
  return { number: null, denomination: null, bonus: String(formula ?? "").trim() };
}

/**
 * The editable fields of a reading, and how each was obtained.
 * @param {object} reading          what `api.content.readText({ text })` returned
 * @param {{nature?: string|null}} [options]   the nature the GM chose, when the text does not say
 * @returns {{fields: object, marks: Record<string, string>, notes: string[]}}
 *   `notes`: codes for the review screen — `natureUnsure`, `metres` (distances converted to feet), `upcastKept` (a scaling
 *   sentence that is not the simple form, kept as text), `statusGuessed`, `creature`.
 */
export function fieldsFrom(reading, { nature=null }={}) {
  const header = reading?.header ?? {};
  const statements = reading?.statements ?? {};
  const marks = {};
  const notes = [];
  const mark = (key, field) => { marks[key] = (field?.confidence === "exact") ? "read" : "guess"; };

  let chosen = nature;
  if ( !chosen ) {
    if ( reading?.nature === "spell" ) chosen = "spell";
    else if ( reading?.nature === "equipment" ) chosen = ITEM_CATEGORY[header.category?.value]?.[0] ?? "equipment";
    else chosen = "feat";
    if ( !reading?.natureSure ) notes.push("natureUnsure");
  }
  if ( reading?.nature === "creature" ) notes.push("creature");
  marks.nature = (nature || reading?.natureSure) ? "read" : "guess";

  const fields = { nature: chosen, name: reading?.name?.value ?? "" };
  marks.name = reading?.name ? ((reading.name.confidence === "exact") ? "read" : "guess") : "default";

  if ( chosen === "spell" ) {
    fields.level = header.level?.value ?? 1;
    fields.school = header.school?.value ?? "";
    fields.ritual = !!header.ritual?.value;
    fields.concentration = !!header.concentration?.value;
    fields.activation = { type: header.activation?.type ?? "action", value: header.activation?.value ?? null, condition: header.activation?.condition ?? "" };
    fields.range = { units: header.range?.units ?? "self", value: header.range?.value ?? null };
    fields.components = { vocal: !!header.components?.vocal, somatic: !!header.components?.somatic, material: !!header.components?.material,
      materials: header.components?.materials ?? "" };
    fields.duration = { units: DURATION_UNITS[header.duration?.units] ?? "inst", value: header.duration?.value ?? null };
    for ( const key of ["level", "school", "activation", "range", "components", "duration"] ) marks[key] = header[key] ? ((header[key].confidence === "exact") ? "read" : "guess") : "default";
    marks.ritual = header.ritual ? "read" : "default";
    marks.concentration = header.concentration ? "read" : "default";
    if ( header.range?.converted ) notes.push("metres");
  }
  if ( ["equipment", "weapon", "consumable"].includes(chosen) ) {
    fields.category = header.category?.value ?? "wondrous";
    fields.rarity = header.rarity?.value ?? "";
    fields.attunement = !!header.attunement?.value;
    fields.charges = header.charges?.value ?? null;
    fields.recharge = header.recharge ? { formula: header.recharge.formula ?? "", period: header.recharge.period } : null;
    for ( const key of ["category", "rarity", "attunement", "charges", "recharge"] ) if ( header[key] ) mark(key, header[key]); else marks[key] = "default";
  }

  // One activity: a save, an attack or healing — whichever the text states first; the damage that goes with it.
  // "You have Advantage on Wisdom saving throws" names a save the text grants Advantage on, not a save it calls for.
  const granted = (reading?.mechanics ?? []).filter(m => (m.kind === "activeEffect") && (m.values?.what === "saveMode"));
  const save = (statements.saves ?? []).find(x => !granted.some(m => (x.start < m.end) && (x.end > m.start))) ?? null;
  const attack = statements.attacks?.[0] ?? null;
  const healing = statements.healing ?? null;
  const first = [save && ["save", save.start], attack && ["attack", attack.start], healing && ["heal", healing.start]].filter(Boolean).sort((a, b) => a[1] - b[1])[0];
  let kind = first?.[0] ?? "none";
  // "make a melee attack with it" (the weapon used in the casting): built the way dnd5e builds True Strike (SRD 5.2) — one
  // `enchant` activity on the caster's own weapon with one enchantment effect — not as a spell attack, which would be wrong. DAS · Core
  // rules under the spell's identifier then offer the weapon attack at once (`enchantTarget: "ownWeapon"`); the GM is told.
  if ( (kind === "attack") && attack.weapon ) {
    kind = "enchant";
    notes.push("weaponAttack");
  }
  fields.activity = { kind };
  marks.activity = (first && (kind !== "none")) ? "read" : "default";
  if ( kind === "save" ) Object.assign(fields.activity, { ability: save.ability, dc: save.dc ?? null, onSave: statements.half ? "half" : "none" });
  if ( kind === "attack" ) Object.assign(fields.activity, { range: attack.range, spell: !!attack.spell || (chosen === "spell") });
  // DAS · Core §620: the attack's critical threshold ("a critical hit on 18 or higher") and its critical damage ("On a critical hit,
  // … an extra 8d12 force damage") are dnd5e's own (attack-data.mjs:28-40: `attack.critical.threshold`, `damage.critical.bonus`).
  if ( kind === "attack" ) {
    const threshold = (reading?.mechanics ?? []).find(m => m.kind === "critThreshold")?.values?.threshold ?? null;
    const extra = (reading?.mechanics ?? []).find(m => m.kind === "critExtra")?.values ?? null;
    if ( threshold || extra ) fields.activity.critical = { threshold: threshold ?? null, bonus: extra?.formula ?? "" };
  }
  if ( kind === "heal" ) Object.assign(fields.activity, { healing: healing.formula, modifier: !!healing.modifier });
  if ( ["save", "attack"].includes(kind) ) {
    // Not the damage of a sentence the reader read as another rule ("if the target willingly moves …, it takes 1d8 thunder
    // damage", damage at the start of each turn…): that damage is the rule's, not the hit's or the save's.
    // Only a rule that carries damage of its own: a condition on a failed save ("…takes 4d8 damage and is knocked prone") does not
    // take the save's damage away.
    const ruled = (reading?.mechanics ?? []).filter(m => (m.support !== "native") && m.values?.formula && Number.isInteger(m.start) && Number.isInteger(m.end));
    const inRule = d => ruled.some(m => (d.start >= m.start) && (d.end <= m.end));
    fields.activity.damage = (statements.damage ?? []).filter(d => !inRule(d)).slice(0, 3).map(d => ({ formula: d.formula, type: d.type }));
    if ( fields.activity.damage.length ) marks.damage = "read";
  }
  // DAS · Core §620: "Self (15-foot radius)" with "one creature of your choice … within 15 feet of you": a range of 15 feet, not an
  // area; the creatures the spell picks are dnd5e's target count.
  const target = statements.target ?? null;
  if ( target?.fromRange && (chosen === "spell") ) {
    fields.range = { units: target.units ?? "ft", value: target.range };
    marks.range = "read";
  }
  if ( target && (chosen === "spell") && (target.count > 1) ) fields.targetCount = target.count;
  const area = statements.areas?.[0] ?? null;
  fields.area = area ? { shape: area.shape, size: area.size, width: area.width ?? null, height: area.height ?? null } : null;
  // An area read as the nearest dnd5e shape ("up to 30 feet long, 10 feet wide and 10 feet tall" → a Line): guessed.
  marks.area = area ? (area.fit ? "guess" : "read") : "default";
  if ( area?.converted && !notes.includes("metres") ) notes.push("metres");

  // Scaling: what dnd5e's data can hold — dice of damage or healing, more targets or projectiles (the target count), a bigger area
  // (its size), a longer duration (its value), each a formula of the slot level. Anything else stays in the description.
  const upcast = statements.upcast ?? null;
  const holds = up => {
    if ( !up || (up.what === "other") ) return false;
    if ( up.what === "area" ) return !!fields.area && (up.units === "ft");
    if ( up.what === "duration" ) return fields.duration?.units === up.units;
    return true;
  };
  if ( statements.cantripScaling ) {
    const { dice, formulas, all } = statements.cantripScaling;
    // Two tracks (DAS · Core §614): one die of its own per part, or one formula per part.
    fields.scaling = { mode: "cantrip", formula: statements.cantripScaling.formula, ...(dice ? { dice } : {}), ...(formulas ? { formulas } : {}), ...(all ? { all } : {}) };
    marks.scaling = "read";
  }
  else if ( holds(upcast) ) {
    const { what, formula, above, every=1, all=false, noun, step, base, size, value, units } = upcast;
    const kept = { damage: { formula, all }, healing: { formula }, count: { noun, step, base: base ?? null }, area: { size }, duration: { value, units } }[what];
    fields.scaling = { mode: "slot", what, above, every, ...kept };
    marks.scaling = (upcast.partial || ((what === "count") && !base)) ? "guess" : "read";
    if ( upcast.partial || (upcast.also ?? []).some(a => a.what !== what) ) notes.push("upcastPartial");
  }
  else {
    fields.scaling = { mode: "none" };
    marks.scaling = "default";
    if ( upcast ) notes.push("upcastKept");
  }

  // A condition on a failed save or on a hit: proposed as a native effect, unticked — the GM confirms.
  const status = (reading?.mechanics ?? []).find(m => (m.kind === "outcomeStatus") && (m.values?.on === ((kind === "attack") ? "hit" : "failedSave")));
  fields.status = (status && ["save", "attack"].includes(kind)) ? { status: status.values.status, apply: false } : null;
  if ( fields.status ) { marks.status = "guess"; notes.push("statusGuessed"); }

  // Buffs and penalties dnd5e holds in an effect (Resistance, AC, Speed, Fly Speed, Temporary Hit Points, Advantage on saves): built
  // as an effect a utility activity applies (`itemDataFrom`), only for a text with no save, attack or healing of its own — there,
  // whom the effect falls on would be a guess. Ticked when read word for word; the GM can untick each one.
  fields.buffs = (kind === "none") ? buffsOf(reading) : [];
  if ( fields.buffs.length ) marks.buffs = fields.buffs.every(b => b.apply) ? "read" : "guess";
  // §612 of DAS · Core: a summoning spell printed with its creature's stat block. Kept, the creature is created from the block in the
  // creature compendium (runtime/reader.mjs) and the spell gets a summon activity for it (`summon.uuid`, set at creation).
  const block = reading?.statBlock;
  const scaling = (reading?.mechanics ?? []).find(m => m.kind === "summonScaling")?.values ?? {};
  fields.summon = block ? { apply: true, name: block.name, text: block.text, scaling: { ...scaling }, uuid: null } : null;
  if ( block ) marks.summon = "read";
  // A proposed rule that rides on an effect of the item (`via: "effect"`: a repeated save, Advantage against the bearer, damage at
  // its turn…) needs the activity to apply one: `itemDataFrom` adds a plain effect when no condition or buff gives one.
  fields.carrier = (reading?.mechanics ?? []).some(m => (m.support === "recipe") && !m.covered && CARRIED.has(m.recipe)
    && ((m.recipe !== "attackModifier") || (m.recipeValues?.carrier === "effect"))
    && ((m.recipe !== "light") || (m.recipeValues?.on === "effect")));
  return { fields, marks, notes };
}

/** DAS · Core recipes whose rule is declared `via: "effect"` (core/recipes.mjs): they act only on a creature bearing an effect of the
 * item. Not `moveDamage`: with no effect of the item, it marks the creature hit itself (`markOnHit`). */
const CARRIED = new Set(["attackModifier", "bearerAttackModifier", "repeatSave", "endsOnDamage", "turnDamage", "light"]);

/** The effect statements of a reading that `itemDataFrom` can build. */
export const BUFF_KINDS = Object.freeze(["resistance", "immunity", "vulnerability", "ac", "acMin", "speed", "saveMode", "tempHp"]);

function buffsOf(reading) {
  const out = [];
  for ( const m of reading?.mechanics ?? [] ) {
    if ( (m.kind !== "activeEffect") || !BUFF_KINDS.includes(m.values?.what) ) continue;
    const { what, ...values } = m.values;
    // Twice the same statement (a heading and its sentence): once.
    if ( out.some(b => (b.what === what) && (JSON.stringify(b.values) === JSON.stringify(values))) ) continue;
    out.push({ what, values, apply: m.confidence === "exact", fragment: m.fragment ?? "", start: m.start ?? null, end: m.end ?? null });
  }
  return out;
}

/** One second, one minute… in seconds: an effect's duration (V14 ActiveEffect `duration { value, units: "seconds" }`). */
const SECONDS = { round: 6, minute: 60, hour: 3600, day: 86400 };

/** An effect's duration in seconds, from the spell's (`{}` when it has none in rounds, minutes, hours or days). */
function durationOf(fields) {
  const d = fields.duration ?? {};
  const seconds = (SECONDS[d.units] && Number(d.value)) ? SECONDS[d.units] * Number(d.value) : null;
  return seconds ? { duration: { value: seconds, units: "seconds" } } : {};
}

/**
 * The changes of one buff, as dnd5e 6 writes them in its own spells (SRD 5.2 sources, `packs/_source/spells24`): Protection from Energy
 * `system.traits.dr.value` add; Shield of Faith `system.attributes.ac.bonus` add; Barkskin `system.attributes.ac.min` upgrade;
 * Longstrider movement add, Fly movement upgrade — under `system.attributes.movement.speeds.<type>` since dnd5e 6.1 (the old keys
 * are shimmed: dnd5e 6.1.2 `dnd5e.mjs:7615-7627` ActiveEffect5e SHIM_FIELDS, MovementField `speeds` :5630); Enlarge/Reduce
 * `system.abilities.str.save.roll.mode` add ±1 (data/fields/advantage-mode-field.mjs:31-48 counts advantages and disadvantages).
 * Change shape `{ key, value, type }` (V14: `system.changes`, the numeric `mode` became the string `type`, common/documents/active-effect.mjs:169-190).
 */
export function changesOf({ what, values={} }) {
  const v = values;
  switch ( what ) {
    case "resistance": case "immunity": case "vulnerability": {
      const trait = { resistance: "dr", immunity: "di", vulnerability: "dv" }[what];
      return (v.types ?? []).map(t => ({ key: `system.traits.${trait}.value`, value: t, type: "add" }));
    }
    case "ac": return [{ key: "system.attributes.ac.bonus", value: String(v.bonus), type: "add" }];
    case "acMin": return [{ key: "system.attributes.ac.min", value: String(v.value), type: "upgrade" }];
    case "speed": {
      const type = { add: "add", multiply: "multiply", override: "override", upgrade: "upgrade" }[v.op] ?? "add";
      // A doubled or halved Speed is every speed: the movement multiplier (dnd5e 6.1.2 MovementField `multiplier` :5626, applied to
      // each speed at :10371), as the book's Haste does.
      if ( (type === "multiply") && ((v.movement ?? "walk") === "walk") ) return [{ key: "system.attributes.movement.multiplier", value: String(v.value), type }];
      return [{ key: `system.attributes.movement.speeds.${v.movement ?? "walk"}`, value: String(v.value), type }];
    }
    case "saveMode": return (v.abilities ?? []).map(a => ({ key: `system.abilities.${a}.save.roll.mode`, value: String(v.mode ?? 1), type: "add" }));
    default: return [];
  }
}

/**
 * Metadata a page prints after a description — the classes or lists that have the spell, its source, its tags: not part of the
 * item's description. Dropped from its end (DAS · Core's reader already sets them apart since `reading.trailer`).
 */
const TRAILING_METADATA = /^(?:Classes?|Subclasses?|Spell Lists?|Available For|Sources?|Tags?)\s*:/i;

/** The description of the created item: the pasted body, one paragraph per line of the cleaned text, escaped. */
export function descriptionOf(text) {
  const esc = s => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const paragraphs = String(text ?? "").split("\n").map(p => p.trim()).filter(Boolean);
  while ( (paragraphs.length > 1) && TRAILING_METADATA.test(paragraphs.at(-1)) ) paragraphs.pop();
  return paragraphs.map(p => `<p>${esc(p)}</p>`).join("");
}

function damagePart({ formula, type }, scaling=null) {
  const dice = parseDice(formula);
  const part = { number: dice.number, denomination: dice.denomination, bonus: dice.bonus, types: type ? [type] : [],
    custom: { enabled: false, formula: "" }, scaling: { mode: "", number: null, formula: "" } };
  if ( scaling?.dice ) part.scaling = { mode: "whole", number: scaling.dice, formula: "" };
  else if ( scaling ) {
    const step = parseDice(scaling.formula);
    // "half": every other step (shared/damage-field.mjs:111-114), for "every two slot levels".
    const mode = (scaling.every === 2) ? "half" : "whole";
    // Same die: more dice per step. Another die (or a flat amount): a formula added per step.
    if ( step.number && (step.denomination === dice.denomination) && !step.bonus ) part.scaling = { mode, number: step.number, formula: "" };
    else part.scaling = { mode, number: null, formula: String(scaling.formula) };
  }
  return part;
}

/**
 * The dnd5e item data of a pasted text.
 * @param {object} fields                  the (corrected) fields of `fieldsFrom`
 * @param {object} context
 * @param {string} context.description     the item's description, as HTML (`descriptionOf`)
 * @param {() => string} context.randomId  gives a 16-character document id
 * @param {(status: string) => string} [context.statusName]   the name of a condition, for its effect
 * @returns {{type: string, name: string, system: object, effects: object[]}}  without identifier or flags: the workshop adds them
 */
export function itemDataFrom(fields, { description="", randomId, statusName=s => s }) {
  const nature = PASTE_NATURES[fields.nature] ?? PASTE_NATURES.feat;
  const isSpell = nature.type === "spell";
  const system = { description: { value: description } };
  const effects = [];
  let type = nature.type;
  if ( nature.subtype ) system.type = { value: nature.subtype };

  if ( isSpell ) {
    system.level = Math.min(9, Math.max(0, Number(fields.level) || 0));
    system.school = fields.school ?? "";
    const c = fields.components ?? {};
    system.properties = [c.vocal && "vocal", c.somatic && "somatic", c.material && "material", fields.concentration && "concentration", fields.ritual && "ritual"].filter(Boolean);
    system.materials = { value: c.material ? (c.materials ?? "") : "", consumed: false, cost: 0, supply: 0 };
    system.activation = { type: fields.activation?.type ?? "action", value: fields.activation?.value ?? null, condition: fields.activation?.condition ?? "" };
    const range = fields.range ?? {};
    system.range = { value: ["ft", "mi"].includes(range.units) ? String(range.value ?? "") : "", units: range.units ?? "self", special: "" };
    const duration = fields.duration ?? {};
    system.duration = { value: (duration.value === null || duration.value === undefined) ? "" : String(duration.value), units: duration.units ?? "inst" };
  }
  else if ( ["equipment", "weapon", "consumable"].includes(nature.type) ) {
    const [itemType, subtype] = ITEM_CATEGORY[fields.category] ?? [nature.type, ""];
    type = (fields.nature === "equipment") ? itemType : nature.type;
    if ( subtype && (type === itemType) ) system.type = { value: subtype };
    system.properties = ["mgc"];
    if ( fields.rarity ) system.rarities = [fields.rarity];
    system.attunement = fields.attunement ? "required" : "";
    if ( Number(fields.charges) > 0 ) {
      const recovery = fields.recharge ? [{ period: fields.recharge.period ?? "dawn", ...(fields.recharge.formula ? { type: "formula", formula: fields.recharge.formula } : { type: "recoverAll" }) }] : [];
      system.uses = { max: String(fields.charges), spent: 0, recovery };
    }
  }

  // The area is the spell's own target (an activity inherits it); a feature or an item has none, so its activity carries it.
  const area = fields.area;
  const template = area ? { type: area.shape, size: String(area.size ?? ""), width: area.width ? String(area.width) : "", height: area.height ? String(area.height) : "",
    units: "ft", count: "", contiguous: false } : null;
  if ( isSpell ) system.target = { template: template ?? { type: "", units: "", count: "", contiguous: false }, affects: { type: "creature", count: template ? "" : String(fields.targetCount ?? 1), choice: false, special: "" } };

  // Slot scaling of what is not dice, written as dnd5e writes its own spells (formulas of `@item.level`; target-field.mjs:17-31,
  // duration-field.mjs:17-20 hold formulas): Magic Missile's three darts at level 1 are "2 + @item.level" targets.
  const up = (isSpell && (fields.scaling?.mode === "slot")) ? fields.scaling : null;
  const every = Number(up?.every) || 1;
  if ( up?.what === "count" ) system.target.affects.count = levelFormula(Number(up.base) || 1, Number(up.step) || 1, Number(up.above) || 0, every);
  if ( (up?.what === "area") && template && Number(template.size) ) system.target.template.size = levelFormula(Number(template.size), Number(up.size), Number(up.above) || 0, every);
  if ( (up?.what === "duration") && (system.duration.units === up.units) && Number(system.duration.value) ) {
    system.duration.value = levelFormula(Number(system.duration.value), Number(up.value), Number(up.above) || 0, every);
  }

  const a = fields.activity ?? { kind: "none" };
  if ( a.kind !== "none" ) {
    const id = randomId();
    const dice = ["slot", "cantrip"].includes(fields.scaling?.mode) && ((fields.scaling.mode === "cantrip") || (fields.scaling.what === "damage"));
    const scaling = dice ? fields.scaling : null;
    // "Both types of damage increase": every part scales; otherwise the first.
    const parts = (a.damage ?? []).map((d, i) => damagePart(d, ((i === 0) || scaling?.all)
      ? (scaling?.formulas ? { ...scaling, formula: scaling.formulas[i] ?? scaling.formula } : scaling) : null));
    const activity = { _id: id, type: a.kind, sort: 0, activation: { type: isSpell ? system.activation.type : "action", value: null, override: false } };
    if ( !isSpell && template ) activity.target = { template, affects: { type: "creature", count: "", choice: false, special: "" }, override: false, prompt: true };
    if ( a.kind === "save" ) {
      activity.save = { ability: a.ability ? [a.ability] : [], dc: (!isSpell && a.dc) ? { calculation: "", formula: String(a.dc) } : { calculation: isSpell ? "spellcasting" : "", formula: "" } };
      activity.damage = { onSave: parts.length ? (a.onSave ?? "half") : "none", parts };
    }
    if ( a.kind === "attack" ) {
      activity.attack = { ability: "", bonus: "", flat: false, critical: { threshold: a.critical?.threshold ?? null }, type: { value: a.range ?? "ranged", classification: a.spell ? "spell" : "weapon" } };
      activity.damage = { critical: { bonus: a.critical?.bonus ?? "" }, includeBase: false, parts };
    }
    // True Strike's shape (dnd5e 6 source: packs/_source/spells24/cantrips/true-strike.yml; activity/enchant-data.mjs:22-36):
    // the caster's own weapon is enchanted by one effect of type "enchantment" that changes nothing by itself.
    if ( a.kind === "enchant" ) {
      const effectId = randomId();
      effects.push({ _id: effectId, type: "enchantment", name: String(fields.name ?? "").trim(), transfer: false, disabled: false });
      activity.restrictions = { allowMagical: true, categories: [], properties: [], type: "weapon" };
      activity.enchant = {};
      activity.effects = [{ _id: effectId, riders: { activity: [], effect: [], item: [] } }];
    }
    if ( a.kind === "heal" ) {
      const healScaling = ((fields.scaling?.mode === "slot") && (fields.scaling.what === "healing")) ? fields.scaling : null;
      activity.healing = { ...damagePart({ formula: a.healing, type: "healing" }, healScaling) };
      if ( a.modifier ) activity.healing.bonus = activity.healing.bonus ? `${activity.healing.bonus} + @mod` : "@mod";
    }
    // A condition the GM confirmed: a native effect the activity applies (on a failed save, or on a hit).
    if ( fields.status?.apply && fields.status.status && ["save", "attack"].includes(a.kind) ) {
      const effectId = randomId();
      effects.push({ _id: effectId, name: statusName(fields.status.status), statuses: [fields.status.status], transfer: false, disabled: false });
      activity.effects = [{ _id: effectId, ...((a.kind === "save") ? { onSave: false } : {}) }];
    }
    // No condition to carry the rules that ride on an effect (Faerie Fire's shape: an effect named after the spell, applied on a
    // failed save or a hit, for the spell's duration): the effect alone, changing nothing by itself.
    else if ( fields.carrier && ["save", "attack"].includes(a.kind) ) {
      const effectId = randomId();
      effects.push({ _id: effectId, name: String(fields.name ?? "").trim(), statuses: [], transfer: false, disabled: false, ...durationOf(fields) });
      activity.effects = [{ _id: effectId, ...((a.kind === "save") ? { onSave: false } : {}) }];
    }
    system.activities = { [id]: activity };
  }
  // Buffs the GM kept, for a text with no activity of its own: one effect, applied by a utility activity (Shield of Faith's shape,
  // SRD 5.2 `spells24/1st-level/shield-of-faith.yml`) — or by a healing activity of Temporary Hit Points (False Life's shape,
  // `healing.types: ["temphp"]`, activity/heal-data.mjs:19) when the text grants some. On oneself for a "Self" range (target
  // `affects.type: "self"`), else on one creature. DAS · Core applies the activity's effects (adapter/usage.mjs, utility and heal plans).
  const buffs = (a.kind === "none") ? (fields.buffs ?? []).filter(b => b.apply) : [];
  if ( buffs.length || ((a.kind === "none") && fields.carrier) ) {
    const id = randomId();
    const temp = buffs.find(b => b.what === "tempHp");
    const changes = buffs.flatMap(b => changesOf(b));
    const self = isSpell && (system.range?.units === "self");
    const activity = { _id: id, type: temp ? "heal" : "utility", sort: 0, activation: { type: isSpell ? system.activation.type : "action", value: null, override: false },
      target: { template: template ?? { type: "", units: "", count: "", contiguous: false }, affects: { type: self ? "self" : "creature", count: self ? "" : "1", choice: false, special: "" },
        override: true, prompt: !self }, effects: [] };
    if ( temp ) activity.healing = { ...damagePart({ formula: temp.values.formula, type: "temphp" }) };
    if ( changes.length || fields.carrier ) {
      const effectId = randomId();
      effects.push({ _id: effectId, name: String(fields.name ?? "").trim(), transfer: false, disabled: false, statuses: [],
        ...durationOf(fields), ...(changes.length ? { system: { changes } } : {}) });
      activity.effects = [{ _id: effectId }];
    }
    system.activities = { ...(system.activities ?? {}), [id]: activity };
  }
  // The summoned creature (dnd5e's summon activity, data/activity/summon-data.mjs): one profile, the actor created from the block;
  // what grows with the spell's level as bonuses of `@item.level`, the caster's attack bonus and save DC when the block says so.
  if ( fields.summon?.apply && fields.summon.uuid ) {
    const id = randomId();
    const sc = fields.summon.scaling ?? {};
    system.activities = { ...(system.activities ?? {}), [id]: { _id: id, type: "summon", sort: 0,
      activation: { type: isSpell ? system.activation.type : "action", value: null, override: false },
      bonuses: { ac: sc.ac ?? "", hd: "", hp: sc.hp ?? "", attackDamage: sc.attackDamage ?? "", saveDamage: sc.saveDamage ?? "", healing: "" },
      creatureSizes: [], creatureTypes: [],
      match: { ability: "", attacks: !!sc.matchAttacks, disposition: true, proficiency: false, saves: !!sc.matchSaves },
      profiles: [{ _id: randomId(), count: "1", cr: "", level: { min: null, max: null }, name: "", types: [], uuid: fields.summon.uuid }],
      summon: { mode: "", prompt: true } } };
  }
  return { type, name: String(fields.name ?? "").trim(), system, effects };
}

/**
 * The pasted text, cut into pieces for the review screen: what was read (`read`), what was guessed (`guess`), the rest (kept
 * as description only).
 * @param {object} reading
 * @returns {Array<{text: string, mark: "read"|"guess"|null}>}
 */
export function markedText(reading) {
  const text = String(reading?.text ?? "");
  const spans = [];
  const add = (x, mark) => { if ( Number.isInteger(x?.start) && Number.isInteger(x?.end) && (x.end > x.start) ) spans.push({ start: x.start, end: x.end, mark }); };
  if ( reading?.name ) add(reading.name, (reading.name.confidence === "exact") ? "read" : "guess");
  for ( const f of Object.values(reading?.header ?? {}) ) add(f, (f.confidence === "exact") ? "read" : "guess");
  for ( const m of reading?.mechanics ?? [] ) add(m, ((m.confidence === "exact") && (m.support !== "none")) ? "read" : "guess");
  // Where two readings overlap, a guess wins over a sure reading: the GM looks twice.
  const marks = new Array(text.length).fill(null);
  for ( const s of spans.filter(s => s.mark === "read") ) marks.fill("read", s.start, Math.min(s.end, text.length));
  for ( const s of spans.filter(s => s.mark === "guess") ) marks.fill("guess", s.start, Math.min(s.end, text.length));
  const out = [];
  for ( let i = 0; i < text.length; i++ ) {
    const last = out.at(-1);
    if ( last && (last.mark === marks[i]) ) last.text += text[i];
    else out.push({ text: text[i], mark: marks[i] });
  }
  return out;
}
